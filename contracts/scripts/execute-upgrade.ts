import { ethers, upgrades } from "hardhat";
import { buildUpgradeMigrationState } from "./upgrade-migration-state";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

async function main() {
  const network = await ethers.provider.getNetwork();
  if (network.chainId !== 56n) throw new Error(`Mainnet execution requires chain 56, received ${network.chainId}`);
  if (process.env.MAINNET_UPGRADE_EXECUTE_CONFIRM !== "EXECUTE_OPEN_PROTOCOL_BSC_MAINNET_UPGRADE") {
    throw new Error("Set MAINNET_UPGRADE_EXECUTE_CONFIRM=EXECUTE_OPEN_PROTOCOL_BSC_MAINNET_UPGRADE");
  }
  const auditHash = process.env.AUDIT_REPORT_SHA256?.trim() ?? "";
  const auditWaived = process.env.MAINNET_AUDIT_WAIVER === "I_ACCEPT_UNAUDITED_MAINNET_UPGRADE_RISK";
  if (!/^[a-fA-F0-9]{64}$/.test(auditHash) && !auditWaived) {
    throw new Error("An audit hash or explicit MAINNET_AUDIT_WAIVER is required");
  }

  const proxy = ethers.getAddress(required("PROTOCOL_PROXY_ADDRESS"));
  const expectedProxy = ethers.getAddress(required("EXPECTED_PROXY_ADDRESS"));
  if (proxy !== expectedProxy) throw new Error(`Proxy mismatch: ${proxy} != ${expectedProxy}`);
  const nextImplementation = ethers.getAddress(required("PREPARED_IMPLEMENTATION_ADDRESS"));
  const expectedCurrent = ethers.getAddress(required("EXPECTED_CURRENT_IMPLEMENTATION_ADDRESS"));
  const currentImplementation = await upgrades.erc1967.getImplementationAddress(proxy);
  if (currentImplementation !== expectedCurrent) {
    throw new Error(`Current implementation changed: ${currentImplementation} != ${expectedCurrent}`);
  }

  const code = await ethers.provider.getCode(nextImplementation);
  if (code === "0x") throw new Error(`No code at prepared implementation ${nextImplementation}`);
  const uups = await ethers.getContractAt(["function proxiableUUID() view returns (bytes32)"], nextImplementation);
  const uuid = await uups.proxiableUUID();
  const implementationSlot = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";
  if (uuid !== implementationSlot) throw new Error(`Invalid UUPS UUID ${uuid}`);

  const [signer] = await ethers.getSigners();
  if (!signer) throw new Error("Missing mainnet owner signer");
  const protocol = await ethers.getContractAt("OpenProtocolParticipation", proxy, signer);
  const owner = await protocol.owner();
  if (owner !== signer.address) throw new Error(`Signer ${signer.address} is not proxy owner ${owner}`);

  const migration = await buildUpgradeMigrationState(proxy);
  const migrationData = protocol.interface.encodeFunctionData("seedUpgradeState", [migration.week, migration.eligible]);
  await protocol.upgradeToAndCall.staticCall(nextImplementation, migrationData);
  const transaction = await protocol.upgradeToAndCall(nextImplementation, migrationData);
  const receipt = await transaction.wait();
  const installedImplementation = await upgrades.erc1967.getImplementationAddress(proxy);
  if (installedImplementation !== nextImplementation) {
    throw new Error(`Upgrade verification failed: installed ${installedImplementation}`);
  }

  console.log(JSON.stringify({
    chainId: network.chainId.toString(),
    proxy,
    owner,
    previousImplementation: currentImplementation,
    implementation: installedImplementation,
    transactionHash: transaction.hash,
    blockNumber: receipt?.blockNumber ?? null,
    migrationSnapshotBlock: migration.snapshotBlock,
    week: migration.week.toString(),
    seededSuperstarEligible: migration.eligible.toString(),
    auditWaived,
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
