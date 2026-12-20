import { ethers, upgrades } from "hardhat";
import { buildSingleLegMigrationState } from "./single-leg-migration-state";

function required(name: string) { const value = process.env[name]?.trim(); if (!value) throw new Error(`Missing ${name}`); return value; }

async function main() {
  const network = await ethers.provider.getNetwork();
  if (network.chainId !== 56n) throw new Error(`Expected BSC mainnet, received ${network.chainId}`);
  if (process.env.MAINNET_UPGRADE_EXECUTE_CONFIRM !== "EXECUTE_SINGLE_LEG_BSC_MAINNET_UPGRADE") throw new Error("Missing execution confirmation");
  if (process.env.MAINNET_AUDIT_WAIVER !== "I_ACCEPT_UNAUDITED_MAINNET_UPGRADE_RISK") throw new Error("Missing audit-risk acceptance");
  const proxy = ethers.getAddress(required("PROTOCOL_PROXY_ADDRESS"));
  if (proxy !== ethers.getAddress(required("EXPECTED_PROXY_ADDRESS"))) throw new Error("Proxy mismatch");
  const nextImplementation = ethers.getAddress(required("PREPARED_IMPLEMENTATION_ADDRESS"));
  const expectedCurrent = ethers.getAddress(required("EXPECTED_CURRENT_IMPLEMENTATION_ADDRESS"));
  const current = await upgrades.erc1967.getImplementationAddress(proxy);
  if (current !== expectedCurrent) throw new Error(`Implementation changed: ${current}`);
  const uups = await ethers.getContractAt(["function proxiableUUID() view returns (bytes32)"], nextImplementation);
  if (await uups.proxiableUUID() !== "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc") throw new Error("Invalid UUPS UUID");
  const [signer] = await ethers.getSigners();
  const protocol = await ethers.getContractAt("OpenProtocolParticipation", proxy, signer);
  if (await protocol.owner() !== signer.address) throw new Error("Signer is not owner");
  const migration = await buildSingleLegMigrationState(proxy);
  const migrationData = protocol.interface.encodeFunctionData("seedSingleLegQualification", [migration.level3Positions]);
  await protocol.upgradeToAndCall.staticCall(nextImplementation, migrationData);
  const transaction = await protocol.upgradeToAndCall(nextImplementation, migrationData);
  const receipt = await transaction.wait();
  const installed = await upgrades.erc1967.getImplementationAddress(proxy);
  if (installed !== nextImplementation) throw new Error(`Installed implementation mismatch: ${installed}`);
  console.log(JSON.stringify({ chainId: "56", proxy, previousImplementation: current, implementation: installed,
    transactionHash: transaction.hash, blockNumber: receipt?.blockNumber ?? null,
    migrationSnapshotBlock: migration.snapshotBlock, seededLevel3Positions: migration.level3Positions.length,
  }, null, 2));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
