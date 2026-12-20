import { ethers } from "hardhat";

const WEEK = 7n * 24n * 60n * 60n;
const WEEK_SHIFT = 3n * 24n * 60n * 60n + 17n * 60n * 60n + 31n * 60n;
const SUPERSTAR_MIN_DIRECTS = 5n;
const READ_BATCH = 100;
const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11";

async function readMany(
  target: string,
  iface: InstanceType<typeof ethers.Interface>,
  functionName: string,
  args: readonly unknown[][],
  blockTag: number,
): Promise<unknown[]> {
  const multicall = new ethers.Contract(MULTICALL3, [
    "function aggregate3(tuple(address target,bool allowFailure,bytes callData)[] calls) view returns (tuple(bool success,bytes returnData)[] returnData)",
  ], ethers.provider);
  const output: unknown[] = [];
  for (let first = 0; first < args.length; first += READ_BATCH) {
    const batch = args.slice(first, first + READ_BATCH).map(callArgs => ({
      target,
      allowFailure: false,
      callData: iface.encodeFunctionData(functionName, callArgs),
    }));
    const results = await multicall.aggregate3.staticCall(batch, { blockTag });
    for (const result of results) output.push(iface.decodeFunctionResult(functionName, result.returnData)[0]);
  }
  return output;
}

export type UpgradeMigrationState = {
  snapshotBlock: number;
  week: bigint;
  eligible: bigint;
};

export async function buildUpgradeMigrationState(proxy: string): Promise<UpgradeMigrationState> {
  const snapshotBlock = await ethers.provider.getBlockNumber();
  const block = await ethers.provider.getBlock(snapshotBlock);
  if (!block) throw new Error(`Missing snapshot block ${snapshotBlock}`);

  const protocol = await ethers.getContractAt("OpenProtocolParticipation", proxy);
  const blockTag = snapshotBlock;
  const memberCount = await protocol.memberCount({ blockTag });
  const currentWeek = (BigInt(block.timestamp) + WEEK_SHIFT) / WEEK;
  const previousWeek = currentWeek - 1n;
  const previousCompetition = await protocol.weeklyCompetition(previousWeek, { blockTag });
  const week = previousCompetition.closed ? currentWeek : previousWeek;

  const target = await protocol.getAddress();
  const members = (await readMany(target, protocol.interface, "memberById",
    Array.from({ length: Number(memberCount) }, (_, i) => [i + 1]), blockTag)) as string[];
  let eligible = 0n;
  const weeklyRows = await readMany(target, protocol.interface, "weeklyDirects",
    members.map(account => [week, account]), blockTag) as bigint[];
  for (const directs of weeklyRows) if (directs >= SUPERSTAR_MIN_DIRECTS) eligible++;

  return { snapshotBlock, week, eligible };
}
