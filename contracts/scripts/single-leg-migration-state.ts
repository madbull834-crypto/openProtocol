import { ethers } from "hardhat";

const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11";
const START_BLOCK = 137_771_188;
const LOG_CHUNK = 50_000;
const wait = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));

async function getLogsWithRetry(filter: Parameters<typeof ethers.provider.getLogs>[0]) {
  for (let attempt = 0; attempt < 8; ++attempt) {
    try { return await ethers.provider.getLogs(filter); }
    catch (error) {
      const message = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
      if (!message.includes("too many requests") || attempt === 7) throw error;
      await wait(5_000);
    }
  }
  throw new Error("Historical log retries exhausted");
}

export type SingleLegMigrationState = {
  snapshotBlock: number;
  reachedLevel3: bigint;
  lineLength: bigint;
  level3Positions: bigint[];
};

async function readLineOwners(protocol: Awaited<ReturnType<typeof ethers.getContractAt>>, lineLength: number, blockTag: number) {
  const target = await protocol.getAddress();
  const multicall = new ethers.Contract(MULTICALL3, [
    "function aggregate3(tuple(address target,bool allowFailure,bytes callData)[] calls) view returns (tuple(bool success,bytes returnData)[] returnData)",
  ], ethers.provider);
  const owners: string[] = [];
  for (let first = 1; first <= lineLength; first += 100) {
    const last = Math.min(lineLength, first + 99);
    const calls = Array.from({ length: last - first + 1 }, (_, index) => ({
      target,
      allowFailure: false,
      callData: protocol.interface.encodeFunctionData("lineOwnerAt", [first + index]),
    }));
    const results = await multicall.aggregate3.staticCall(calls, { blockTag });
    for (const result of results) owners.push(protocol.interface.decodeFunctionResult("lineOwnerAt", result.returnData)[0]);
  }
  return owners;
}

export async function buildSingleLegMigrationState(proxy: string): Promise<SingleLegMigrationState> {
  const snapshotBlock = await ethers.provider.getBlockNumber();
  const protocol = await ethers.getContractAt("OpenProtocolParticipation", proxy);
  const genesis = await protocol.memberById(1, { blockTag: snapshotBlock });
  const [lineInfo, reachedLevel3] = await Promise.all([
    protocol.singleLegInfo(genesis, { blockTag: snapshotBlock }),
    protocol.singleLegReached(3, { blockTag: snapshotBlock }),
  ]);
  const lineLength = lineInfo.line as bigint;
  const owners = await readLineOwners(protocol, Number(lineLength), snapshotBlock);
  const positionsByOwner = new Map<string, bigint[]>();
  owners.forEach((owner, index) => {
    const key = owner.toLowerCase();
    const positions = positionsByOwner.get(key) ?? [];
    positions.push(BigInt(index + 1));
    positionsByOwner.set(key, positions);
  });

  const event = protocol.interface.getEvent("PoolIncomeQueued");
  const poolTopic = ethers.zeroPadValue(ethers.toBeHex(1), 32);
  const logs = [];
  for (let fromBlock = Number(process.env.INDEXER_START_BLOCK ?? START_BLOCK); fromBlock <= snapshotBlock; fromBlock += LOG_CHUNK) {
    await wait(400);
    const toBlock = Math.min(snapshotBlock, fromBlock + LOG_CHUNK - 1);
    logs.push(...await getLogsWithRetry({
      address: proxy,
      topics: [event.topicHash, null, poolTopic],
      fromBlock,
      toBlock,
    }));
  }
  logs.sort((a, b) => a.blockNumber - b.blockNumber || a.index - b.index);
  const level3Accounts = logs.map(log => protocol.interface.parseLog(log))
    .filter(parsed => parsed?.args.level === 3n)
    .map(parsed => String(parsed!.args.account));
  if (BigInt(level3Accounts.length) !== reachedLevel3) {
    throw new Error(`Level-3 event mismatch: ${level3Accounts.length} events != ${reachedLevel3} live counter`);
  }

  const occurrences = new Map<string, number>();
  const level3Positions = level3Accounts.map(account => {
    const key = account.toLowerCase();
    const occurrence = occurrences.get(key) ?? 0;
    const position = positionsByOwner.get(key)?.[occurrence];
    if (position === undefined) throw new Error(`No line position for Level-3 event ${occurrence + 1} of ${account}`);
    occurrences.set(key, occurrence + 1);
    return position;
  });
  if (new Set(level3Positions.map(String)).size !== level3Positions.length) {
    throw new Error("Duplicate Level-3 positions reconstructed");
  }
  return { snapshotBlock, reachedLevel3, lineLength, level3Positions };
}
