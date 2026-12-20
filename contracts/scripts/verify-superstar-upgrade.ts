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
  const expected = process.env.EXPECTED_IMPLEMENTATION_ADDRESS;
  if (!expected) throw new Error("Missing EXPECTED_IMPLEMENTATION_ADDRESS");
  const protocol = await ethers.getContractAt("OpenProtocolParticipation", proxy);
  const implementation = await upgrades.erc1967.getImplementationAddress(proxy);
  if (ethers.getAddress(implementation) !== ethers.getAddress(expected)) throw new Error(`Implementation mismatch ${implementation}`);

  const competition = await protocol.weeklyCompetition(2973);
  if (competition.closed || competition.leader !== ethers.ZeroAddress || competition.winningDirects !== 0n) {
    throw new Error(`Unexpected week 2973 seed state: ${competition}`);
  }
  let reseedRejected = false;
  try { await protocol.seedUpgradeState.staticCall(2973, 0); } catch { reseedRejected = true; }
  if (!reseedRejected) throw new Error("One-time Superstar seed is not locked");

  const level1 = await protocol.singleLegQuote(1);
  const level2 = await protocol.singleLegQuote(2);
  if (level1.directs !== 1n || level1.u1 !== level1.u2 || level2.directs !== 2n || level2.u1 !== level2.u2) {
    throw new Error("Single-Leg table changed unexpectedly");
  }

  const artifact = await artifacts.readArtifact("OpenProtocolParticipation");
  const implementationCode = await ethers.provider.getCode(implementation);
  const runtimeCodeMatches = ethers.keccak256(normalizedRuntime(implementationCode, implementation))
    === ethers.keccak256(normalizedRuntime(artifact.deployedBytecode, implementation));
  if (!runtimeCodeMatches) throw new Error("Installed implementation bytecode differs from local artifact");

  console.log(JSON.stringify({
    chainId: (await ethers.provider.getNetwork()).chainId.toString(),
    proxy,
    implementation,
    owner: await protocol.owner(),
    week2973: { leader: competition.leader, eligible: competition.winningDirects.toString(), closed: competition.closed },
    reseedRejected,
    superstarReserve: (await protocol.superstarReserve()).toString(),
    singleLegUnchanged: true,
    runtimeCodeMatches,
  }, null, 2));
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
