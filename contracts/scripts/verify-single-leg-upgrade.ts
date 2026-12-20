import { ethers, upgrades } from "hardhat";

const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11";

async function main() {
  const proxy = process.env.PROTOCOL_PROXY_ADDRESS;
  const expected = process.env.EXPECTED_IMPLEMENTATION_ADDRESS;
  const transactionHash = process.env.UPGRADE_TRANSACTION_HASH;
  if (!proxy || !expected || !transactionHash) throw new Error("Missing verification inputs");
  const protocol = await ethers.getContractAt("OpenProtocolParticipation", proxy);
  const implementation = await upgrades.erc1967.getImplementationAddress(proxy);
  if (ethers.getAddress(implementation) !== ethers.getAddress(expected)) throw new Error(`Implementation mismatch ${implementation}`);

  const transaction = await ethers.provider.getTransaction(transactionHash);
  if (!transaction) throw new Error("Upgrade transaction not found");
  const upgrade = protocol.interface.parseTransaction({ data: transaction.data, value: transaction.value });
  if (!upgrade || upgrade.name !== "upgradeToAndCall") throw new Error("Unexpected upgrade transaction");
  const migration = protocol.interface.parseTransaction({ data: upgrade.args[1] });
  if (!migration || migration.name !== "seedSingleLegQualification") throw new Error("Unexpected migration calldata");
  const positions = [...migration.args[0]] as bigint[];
  if (await protocol.singleLegReached(3) !== BigInt(positions.length)) throw new Error("Level-3 count changed during migration");

  const multicall = new ethers.Contract(MULTICALL3, [
    "function aggregate3(tuple(address target,bool allowFailure,bytes callData)[] calls) view returns (tuple(bool success,bytes returnData)[] returnData)",
  ], ethers.provider);
  const calls = positions.map(position => ({
    target: proxy,
    allowFailure: false,
    callData: protocol.interface.encodeFunctionData("singleLegQualificationIndex", [3, position]),
  }));
  const results = await multicall.aggregate3.staticCall(calls);
  results.forEach((result: { returnData: string }, index: number) => {
    const order = protocol.interface.decodeFunctionResult("singleLegQualificationIndex", result.returnData)[0] as bigint;
    if (order !== BigInt(index + 1)) throw new Error(`Position ${positions[index]} has order ${order}, expected ${index + 1}`);
  });

  const [level1, level2, level3, level4] = await Promise.all([1, 2, 3, 4].map(level => protocol.singleLegQuote(level)));
  if (level1.directs !== 1n || level2.directs !== 3n || level3.directs !== 4n || level4.directs !== 7n) throw new Error("Direct table mismatch");
  if (level1.u1 !== 10n * level1.u2 || level2.u1 !== 10n * level2.u2 || level3.u1 !== level3.u2) throw new Error("Upline table mismatch");
  const superstar = await protocol.weeklyCompetition(2973);

  console.log(JSON.stringify({
    chainId: (await ethers.provider.getNetwork()).chainId.toString(), proxy, implementation,
    owner: await protocol.owner(), transactionHash, verifiedQualificationPositions: positions.length,
    directRequirements: [level1.directs, level2.directs, level3.directs, level4.directs].map(String),
    level1Upline: { u1: level1.u1.toString(), u2: level1.u2.toString() },
    level2Upline: { u1: level2.u1.toString(), u2: level2.u2.toString() },
    superstarWeek2973: { eligible: superstar.winningDirects.toString(), closed: superstar.closed },
  }, null, 2));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
