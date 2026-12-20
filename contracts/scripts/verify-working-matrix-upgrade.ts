import { artifacts, ethers, upgrades } from "hardhat";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

async function main() {
  const proxy = ethers.getAddress(required("PROTOCOL_PROXY_ADDRESS"));
  const expectedImplementation = ethers.getAddress(required("EXPECTED_IMPLEMENTATION_ADDRESS"));
  const transactionHash = required("UPGRADE_TRANSACTION_HASH");
  const implementation = await upgrades.erc1967.getImplementationAddress(proxy);
  if (implementation !== expectedImplementation) throw new Error(`Implementation mismatch: ${implementation}`);

  const receipt = await ethers.provider.getTransactionReceipt(transactionHash);
  if (!receipt || receipt.status !== 1) throw new Error("Upgrade transaction is missing or failed");
  const transaction = await ethers.provider.getTransaction(transactionHash);
  if (!transaction || ethers.getAddress(transaction.to!) !== proxy) throw new Error("Upgrade target mismatch");

  const protocol = await ethers.getContractAt("OpenProtocolParticipation", proxy);
  const parsed = protocol.interface.parseTransaction({ data: transaction.data, value: transaction.value });
  if (!parsed || parsed.name !== "upgradeToAndCall" || ethers.getAddress(parsed.args[0]) !== implementation
      || parsed.args[1] !== "0x") {
    throw new Error("Unexpected upgrade calldata");
  }

  const artifact = await artifacts.readArtifact("OpenProtocolParticipation");
  const build = await artifacts.getBuildInfo("src/OpenProtocolParticipation.sol:OpenProtocolParticipation");
  if (!build) throw new Error("Missing compiler build information");
  const references = build.output.contracts["src/OpenProtocolParticipation.sol"]
    .OpenProtocolParticipation.evm.deployedBytecode.immutableReferences;
  const maskImmutables = (bytecode: string) => {
    const bytes = bytecode.slice(2).toLowerCase().split("");
    for (const locations of Object.values(references)) {
      for (const { start, length } of locations) bytes.fill("0", start * 2, (start + length) * 2);
    }
    return bytes.join("");
  };
  const code = await ethers.provider.getCode(implementation);
  if (maskImmutables(code) !== maskImmutables(artifact.deployedBytecode)) throw new Error("Runtime mismatch");

  const owner = await protocol.owner();
  const [memberCount, participated, reserve, ownerLevel, ownerLevel2, ownerLevel3] = await Promise.all([
    protocol.memberCount(), protocol.totalParticipated(), protocol.singleLegReserve(),
    protocol.workingLevel(owner), protocol.workingPositionsFilled(owner, 2), protocol.workingPositionsFilled(owner, 3),
  ]);

  console.log(JSON.stringify({
    chainId: (await ethers.provider.getNetwork()).chainId.toString(),
    proxy,
    implementation,
    owner,
    transactionHash,
    blockNumber: receipt.blockNumber,
    runtimeMatchesTestedArtifact: true,
    migrationCall: false,
    memberCount: memberCount.toString(),
    totalParticipated: participated.toString(),
    sharedPoolReserve: reserve.toString(),
    ownerWorkingLevel: ownerLevel.toString(),
    ownerWorkingLevel2Positions: ownerLevel2.toString(),
    ownerWorkingLevel3Positions: ownerLevel3.toString(),
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
