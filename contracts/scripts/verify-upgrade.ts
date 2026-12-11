import { artifacts, ethers, upgrades } from "hardhat";

function withoutMetadata(bytecode: string): string {
  const metadataLength = Number.parseInt(bytecode.slice(-4), 16) * 2;
  return bytecode.slice(0, -(metadataLength + 4));
}

function normalizedRuntime(bytecode: string, implementation: string): string {
  return withoutMetadata(bytecode).toLowerCase().replaceAll(implementation.slice(2).toLowerCase(), "0".repeat(40));
}

async function main() {
  const proxy = process.env.PROTOCOL_PROXY_ADDRESS;
  if (!proxy) throw new Error("Missing PROTOCOL_PROXY_ADDRESS");

  const protocol = await ethers.getContractAt("OpenProtocolParticipation", proxy);
  const implementation = await upgrades.erc1967.getImplementationAddress(proxy);
  const weekSeconds = 7 * 24 * 60 * 60;
  const weekShiftSeconds = 3 * 24 * 60 * 60 + 17 * 60 * 60 + 31 * 60;
  const week = BigInt(Math.floor((Date.now() / 1000 + weekShiftSeconds) / weekSeconds));
  const artifact = await artifacts.readArtifact("OpenProtocolParticipation");
  const implementationCode = await ethers.provider.getCode(implementation);
  const clubCounts = await Promise.all([1, 2, 3, 4].map((rank) => protocol.clubMemberCount(rank)));
  const fiveStarCount = await protocol.fiveStarCount();
  const rankedMembers = clubCounts.reduce((sum, count) => sum + count, fiveStarCount);
  const memberCount = await protocol.memberCount();
  const members = await Promise.all(Array.from({ length: Number(memberCount) }, (_, index) => protocol.memberById(index + 1)));
  const [pendingRows, withdrawableRows] = await Promise.all([
    Promise.all(members.map((member) => protocol.pendingNonWorkingPoolIncome(member))),
    Promise.all(members.map((member) => protocol.pendingNonWorkingWithdrawable(member))),
  ]);
  const pendingNonWorking = pendingRows.reduce((sum, amount) => sum + amount, 0n);
  const withdrawableNonWorking = withdrawableRows.reduce((sum, amount) => sum + amount, 0n);
  console.log(JSON.stringify({
    chainId: (await ethers.provider.getNetwork()).chainId.toString(),
    proxy,
    implementation,
    owner: await protocol.owner(),
    memberCount: memberCount.toString(),
    unrankedCount: (memberCount - rankedMembers).toString(),
    clubCounts: [...clubCounts, fiveStarCount].map(String),
    totalParticipated: (await protocol.totalParticipated()).toString(),
    weeklyClubLiability: (await protocol.weeklyClubLiability()).toString(),
    currentWeekClubOne: (await protocol.weeklyClubRoyalty(week, 1)).toString(),
    ownerNonWorkingWithdrawable: (await protocol.pendingNonWorkingWithdrawable(await protocol.owner())).toString(),
    pendingNonWorking: pendingNonWorking.toString(),
    withdrawableNonWorking: withdrawableNonWorking.toString(),
    runtimeCodeMatches: ethers.keccak256(normalizedRuntime(implementationCode, implementation)) === ethers.keccak256(normalizedRuntime(artifact.deployedBytecode, implementation)),
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
