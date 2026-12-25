import { useQuery } from "@tanstack/react-query";
import { encodeAbiParameters, keccak256, toHex, type Address } from "viem";
import { usePublicClient, useReadContracts } from "wagmi";
import { chainId, protocolAddress } from "./config";
import { protocolAbi } from "./contracts/abi";
import { incomeStreams, type IncomeHistory, type SingleLegTeamMember } from "./income";
import { tokenUnit } from "./utils/format";

/** Default depth for team lists (Single-Leg counts 10 levels); the Working matrix reads 15. */
const MAX_TEAM_DEPTH = 10;
/** Stops the walk on very large teams; the contract's teamCount still reports the true size. */
const MAX_TEAM_MEMBERS = 2_000;
const PAGE = 5_000n;
const SINGLE_LEG_MEMBERS = [0, 10, 40, 35, 60, 250, 600, 1_000, 1_500, 2_500, 3_700] as const;
export const singleLegEntriesPerPlacement = (level: number) => level <= 3 ? 1 : level === 4 ? 2 : 3;
// Main and Re-entry referral credits are packed in the first two bytes of the scheduler word.
const SINGLE_LEG_SCHEDULER_SLOT = 98n;

/**
 * The 10-level sponsor team read straight from the contract: each level's members come from
 * `getDirectReferrals` of the level above, and member details from `getParticipant`.
 */
export function useOnchainTeam(address?: Address, maxDepth = MAX_TEAM_DEPTH) {
  const client = usePublicClient({ chainId });
  return useQuery({
    queryKey: ["onchain-team", address?.toLowerCase(), maxDepth],
    enabled: Boolean(address && client && protocolAddress),
    refetchInterval: 30_000,
    queryFn: async (): Promise<SingleLegTeamMember[]> => {
      if (!address || !client || !protocolAddress) return [];
      const team: SingleLegTeamMember[] = [];
      let frontier: Address[] = [address];
      for (let depth = 1; depth <= maxDepth && frontier.length > 0 && team.length < MAX_TEAM_MEMBERS; depth++) {
        const lists = await client.multicall({
          allowFailure: false,
          contracts: frontier.map(sponsor => ({ address: protocolAddress!, abi: protocolAbi, functionName: "getDirectReferrals" as const, args: [sponsor, 0n, PAGE] as const })),
        });
        const level = lists.flatMap((members, index) => (members as readonly Address[]).map(member => ({ member, sponsor: frontier[index] })));
        if (level.length === 0) break;
        const details = await client.multicall({
          allowFailure: false,
          contracts: level.map(({ member }) => ({ address: protocolAddress!, abi: protocolAbi, functionName: "getParticipant" as const, args: [member] as const })),
        });
        level.forEach(({ member, sponsor }, index) => {
          const participant = details[index] as { id: bigint; directCount: bigint; joinedAt: bigint };
          team.push({
            address: member,
            sponsor,
            depth,
            memberId: participant.id.toString(),
            directCount: Number(participant.directCount),
            joinedAt: new Date(Number(participant.joinedAt) * 1000).toISOString(),
          });
        });
        frontier = level.map(({ member }) => member);
      }
      return team;
    },
  });
}

export type LinePosition = { position: number; address: Address; memberId: string; reentry: boolean };

/**
 * The global Single-Leg line (first come, first served): your positions and the next `limit`
 * positions after your first one, read from `singleLegInfo` and `lineOwnerAt`.
 */
export function useSingleLegLine(address?: Address, limit = 50) {
  const client = usePublicClient({ chainId });
  return useQuery({
    queryKey: ["single-leg-line", address?.toLowerCase(), limit],
    enabled: Boolean(address && client && protocolAddress),
    refetchInterval: 15_000,
    queryFn: async ({ signal }) => {
      if (!address || !client || !protocolAddress) return undefined;
      const contract = { address: protocolAddress, abi: protocolAbi };
      const blockNumber = await client.getBlockNumber();
      const [primary, primaryLevel, reentry, reentryLevel, line, freshDirects] = await client.readContract({ ...contract, blockNumber, functionName: "singleLegInfo", args: [address] });
      // After Re-entry opens, singleLegInfo returns Re-entry credits. Read Main credits separately.
      const mainDirectsRead = reentry ? client.getStorageAt({
        address: protocolAddress, blockNumber,
        slot: keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [address, SINGLE_LEG_SCHEDULER_SLOT])),
      }).then(word => word ? Number(BigInt(word) & 0xffn) : undefined).catch(() => undefined) : Number(freshDirects);
      // Level L's member condition is met once the level's cursor has passed the position (contract _sweepLine).
      const levelReads = await client.multicall({ blockNumber, allowFailure: false, contracts: [
        ...Array.from({ length: 10 }, (_, index) => ({ ...contract, functionName: "lineCursor" as const, args: [index + 1] as const })),
        ...Array.from({ length: 10 }, (_, index) => ({ ...contract, functionName: "singleLegReached" as const, args: [index + 1] as const })),
        ...Array.from({ length: 7 }, (_, index) => ({ ...contract, functionName: "singleLegQualificationIndex" as const, args: [index + 3, primary] as const })),
        ...Array.from({ length: 7 }, (_, index) => ({ ...contract, functionName: "singleLegQualificationIndex" as const, args: [index + 3, reentry] as const })),
      ] }) as bigint[];
      const cursors = levelReads.slice(0, 10).map(value => Number(value) || 1);
      const reachedTotals = levelReads.slice(10, 20).map(Number);
      const primaryOrders = levelReads.slice(20, 27).map(Number);
      const reentryOrders = levelReads.slice(27, 34).map(Number);
      const qualifiedAfterOrder = (orders: number[], reachedLevel: number) => {
        const order = orders[reachedLevel - 3] ?? 0;
        return order ? Math.max(0, reachedTotals[reachedLevel - 1] - order) : 0;
      };
      const membersMet = (position: number, level: number, orders: number[]) => level <= 3
        ? position > 0 && position < cursors[level - 1]
        : qualifiedAfterOrder(orders, level - 1) >= SINGLE_LEG_MEMBERS[level] * singleLegEntriesPerPlacement(level);
      const qualifiedLevel = Math.max(2, primaryLevel);
      const countQualifiedAfter = async (position: number, ownLevel: number, requiredLevel: number) => {
        if (!position || requiredLevel >= 10 || (requiredLevel < 3 && membersMet(position, requiredLevel + 1, []))) return undefined;
        // A position that earned Level 2 before its threshold increased may be beyond
        // the current Level 2 cursor. It still had to pass the Level 1 cursor.
        const lastCandidate = (requiredLevel === 2 ? Math.max(cursors[0], cursors[1]) : cursors[requiredLevel - 1]) - 1;
        if (lastCandidate <= position || reachedTotals[requiredLevel - 1] === 0) return 0;

        // Count the shorter side of your position using the global total to recover the suffix.
        const countBefore = position - 1 < lastCandidate - position;
        const first = countBefore ? 1 : position + 1;
        const last = countBefore ? position - 1 : lastCandidate;
        let count = 0;
        const batchSize = 100;
        for (let start = first; start <= last; start += batchSize) {
          signal.throwIfAborted();
          const positions = Array.from({ length: Math.min(batchSize, last - start + 1) }, (_, index) => BigInt(start + index));
          const owners = await client.multicall({ blockNumber, allowFailure: false, contracts: positions.map(position => ({ ...contract, functionName: "lineOwnerAt" as const, args: [position] as const })) });
          const entries = await client.multicall({ blockNumber, allowFailure: false, contracts: owners.map(owner => ({ ...contract, functionName: "singleLegInfo" as const, args: [owner] as const })) });
          entries.forEach(([primaryPosition, primaryLevel, reentryPosition, reentryLevel], index) => {
            const position = positions[index];
            if ((position === primaryPosition && primaryLevel >= requiredLevel) || (position === reentryPosition && reentryLevel >= requiredLevel)) count++;
          });
        }
        return countBefore ? reachedTotals[requiredLevel - 1] - count - Number(ownLevel >= requiredLevel) : count;
      };
      const first = Number(primary) + 1;
      const last = Math.min(Number(line), Number(primary) + limit);
      const positions = Array.from({ length: Math.max(0, last - first + 1) }, (_, index) => first + index);
      const [legacyQualifiedAfter, legacyReentryQualifiedAfter, owners] = await Promise.all([
        qualifiedLevel < 3 ? countQualifiedAfter(Number(primary), primaryLevel, qualifiedLevel) : undefined,
        reentryLevel >= 2 && reentryLevel < 3 ? countQualifiedAfter(Number(reentry), reentryLevel, reentryLevel) : undefined,
        positions.length ? client.multicall({ blockNumber, allowFailure: false, contracts: positions.map(position => ({ ...contract, functionName: "lineOwnerAt" as const, args: [BigInt(position)] as const })) }) : [],
      ]);
      const qualifiedAfter = qualifiedLevel >= 3 ? qualifiedAfterOrder(primaryOrders, qualifiedLevel) : legacyQualifiedAfter;
      const reentryQualifiedAfter = reentryLevel >= 3 ? qualifiedAfterOrder(reentryOrders, reentryLevel) : legacyReentryQualifiedAfter;
      const primaryQualificationPosition = primaryLevel >= 3 ? primaryOrders[primaryLevel - 3] : Number(primary);
      const reentryQualificationPosition = reentryLevel >= 3 ? reentryOrders[reentryLevel - 3] : Number(reentry);
      const [details, entryDetails, mainDirects] = await Promise.all([
        owners.length ? client.multicall({ blockNumber, allowFailure: false, contracts: owners.map(owner => ({ ...contract, functionName: "getParticipant" as const, args: [owner] as const })) }) : [],
        owners.length ? client.multicall({ blockNumber, allowFailure: false, contracts: owners.map(owner => ({ ...contract, functionName: "singleLegInfo" as const, args: [owner] as const })) }) : [],
        mainDirectsRead,
      ]);
      const after: LinePosition[] = positions.map((position, index) => ({
        position, address: owners[index], memberId: details[index].id.toString(), reentry: entryDetails[index][2] === BigInt(position),
      }));
      return {
        primary: Number(primary), primaryLevel: Number(primaryLevel), reentry: Number(reentry), reentryLevel: Number(reentryLevel),
        primaryQualificationPosition, reentryQualificationPosition,
        line: Number(line), team: Number(line) - Number(primary), reentryTeam: reentry ? Number(line) - Number(reentry) : 0,
        mainDirects, freshDirects: Number(freshDirects), after,
        /** metAt[L]: your first position has enough members after it for Level L (index 1–10). */
        metAt: [false, ...Array.from({ length: 10 }, (_, index) => membersMet(Number(primary), index + 1, primaryOrders))],
        qualifiedLevel, qualifiedAfter,
        reentryMetAt: [false, ...Array.from({ length: 10 }, (_, index) => membersMet(Number(reentry), index + 1, reentryOrders))],
        reentryQualifiedAfter,
      };
    },
  });
}

/** Direct referrals from the contract, in join order. */
export function useOnchainDirects(address?: Address) {
  const team = useOnchainTeam(address);
  return { ...team, data: team.data?.filter(member => member.depth === 1) };
}

const LEDGER_REASONS = incomeStreams.map(stream => stream.reason);

/**
 * Lifetime income per stream from the contract's ledger.
 * Recent activity (with transaction links) still comes from the indexer's event history.
 */
export function useOnchainIncome(address: Address | undefined, rules: ProtocolRules, recent: IncomeHistory["recent"] = []) {
  const contracts = address && protocolAddress ? [
    ...LEDGER_REASONS.map(reason => {
      const hash = keccak256(toHex(reason));
      return { address: protocolAddress, abi: protocolAbi, chainId, functionName: "incomeByReason" as const, args: [address, hash] as const };
    }),
  ] : [];
  const reads = useReadContracts({ allowFailure: true, contracts, query: { enabled: contracts.length > 0, refetchInterval: 12_000 } });
  const results = reads.data;
  const ready = Boolean(results && results.every(result => result.status === "success"));
  let data: (IncomeHistory & { earlier: bigint; withdrawnGross: bigint }) | undefined;
  if (ready && results) {
    const totals: IncomeHistory["totals"] = {};
    let attributed = 0n;
    LEDGER_REASONS.forEach((reason, index) => {
      const amount = results[index].result as bigint;
      const count = recent.filter(item => item.reason === reason).length;
      attributed += amount;
      if (amount > 0n || count > 0) totals[reason] = { amount: amount.toString(), count };
    });
    const lifetime = attributed;
    const withdrawn = attributed;
    const withdrawals = new Set(recent.map(item => item.txHash)).size;
    const royalty = withdrawn * rules.royaltyBps / 10_000n;
    const development = withdrawn * rules.developmentBps / 10_000n;
    data = {
      indexedThrough: null,
      totals,
      lifetimeCredited: lifetime.toString(),
      claims: { count: withdrawals, gross: withdrawn.toString(), net: (withdrawn - royalty - development).toString(), royalty: royalty.toString(), development: development.toString() },
      recent,
      earlier: 0n,
      withdrawnGross: withdrawn,
    };
  }
  return { data, isLoading: reads.isLoading, isError: reads.isError || Boolean(results && !ready), refetch: reads.refetch };
}

export type RankRule = { directs: number; qualifiedLevel: number; qualifiedCount: number };
export type ProtocolRules = {
  loaded: boolean;
  royaltyBps: bigint;
  developmentBps: bigint;
  directShareBps: bigint;
  activationDirects: number;
  /** The direct whose whole Working share is the sponsor's auto-upgrade (the 2nd); every other direct pays 80%. */
  upgradeDirect: number;
  superstarMinDirects: number;
  /** Total directs needed to claim each star club's royalty, indexed by rank (1–5). */
  clubClaimDirects: number[];
  ticketPrice: bigint;
  workingAllocation: bigint;
  uplineBps: bigint[];
  ranks: Record<number, RankRule>;
};

/** Defaults match the deployed contract; they only show until the contract reads arrive. */
const FALLBACK: ProtocolRules = {
  loaded: false,
  royaltyBps: 1_500n,
  developmentBps: 500n,
  directShareBps: 8_000n,
  activationDirects: 2,
  upgradeDirect: 2,
  superstarMinDirects: 5,
  clubClaimDirects: [0, 0, 4, 8, 12, 16],
  ticketPrice: 30n * tokenUnit,
  workingAllocation: 15n * tokenUnit,
  uplineBps: [1_000n, 400n, 200n, 50n, 50n, 50n, 50n, 50n, 50n],
  ranks: {
    1: { directs: 0, qualifiedLevel: 0, qualifiedCount: 0 },
    2: { directs: 4, qualifiedLevel: 0, qualifiedCount: 0 },
    3: { directs: 0, qualifiedLevel: 2, qualifiedCount: 16 },
    4: { directs: 0, qualifiedLevel: 3, qualifiedCount: 64 },
    5: { directs: 0, qualifiedLevel: 4, qualifiedCount: 300 },
  },
};

/** Programme rules read from the contract: fees, shares, Superstar minimum and every Royalty Club rank's requirements. */
export function useProtocolRules(): ProtocolRules {
  const base = protocolAddress ? { address: protocolAddress, abi: protocolAbi, chainId } : undefined;
  const contracts = base ? [
    { ...base, functionName: "ROYALTY_BPS" as const },
    { ...base, functionName: "DEVELOPMENT_BPS" as const },
    { ...base, functionName: "DIRECT_SHARE_BPS" as const },
    { ...base, functionName: "SUPERSTAR_MIN_DIRECTS" as const },
    { ...base, functionName: "ticketPrice" as const },
    { ...base, functionName: "workingAllocation" as const },
  ] : [];
  const reads = useReadContracts({ allowFailure: true, contracts, query: { enabled: contracts.length > 0, staleTime: 300_000 } });
  const r = reads.data;
  if (!r || r.some(result => result.status !== "success")) return FALLBACK;
  const ticketPrice = r[4].result as bigint;
  return {
    loaded: true,
    royaltyBps: r[0].result as bigint,
    developmentBps: r[1].result as bigint,
    directShareBps: r[2].result as bigint,
    activationDirects: FALLBACK.activationDirects,
    upgradeDirect: FALLBACK.upgradeDirect,
    superstarMinDirects: Number(r[3].result as bigint),
    clubClaimDirects: FALLBACK.clubClaimDirects,
    ticketPrice,
    workingAllocation: r[5].result as bigint,
    uplineBps: FALLBACK.uplineBps,
    ranks: FALLBACK.ranks,
  };
}
