import { artifacts, ethers, upgrades } from "hardhat";
import { buildSingleLegMigrationState } from "./single-leg-migration-state";

function required(name: string) { const value = process.env[name]?.trim(); if (!value) throw new Error(`Missing ${name}`); return value; }

async function main() {
  const network = await ethers.provider.getNetwork();
  if (network.chainId !== 56n) throw new Error(`Expected BSC mainnet, received ${network.chainId}`);
  if (process.env.MAINNET_UPGRADE_CONFIRM !== "PREPARE_SINGLE_LEG_BSC_MAINNET_UPGRADE") throw new Error("Missing preparation confirmation");
  if (process.env.MAINNET_AUDIT_WAIVER !== "I_ACCEPT_UNAUDITED_MAINNET_UPGRADE_RISK") throw new Error("Missing audit-risk acceptance");
  const proxy = ethers.getAddress(required("PROTOCOL_PROXY_ADDRESS"));
  if (proxy !== ethers.getAddress(required("EXPECTED_PROXY_ADDRESS"))) throw new Error("Proxy mismatch");
  const [deployer] = await ethers.getSigners();
  const factory = await ethers.getContractFactory("OpenProtocolParticipation", deployer);
  await upgrades.validateUpgrade(proxy, factory, { kind: "uups" });
  const implementation = await upgrades.prepareUpgrade(proxy, factory, { kind: "uups" });
  const migration = await buildSingleLegMigrationState(proxy);
  const protocol = await ethers.getContractAt("OpenProtocolParticipation", proxy);
  const migrationData = protocol.interface.encodeFunctionData("seedSingleLegQualification", [migration.level3Positions]);
  const data = protocol.interface.encodeFunctionData("upgradeToAndCall", [implementation, migrationData]);
  const artifact = await artifacts.readArtifact("OpenProtocolParticipation");
  console.log(JSON.stringify({ chainId: "56", proxy, newImplementation: implementation,
    runtimeBytes: (artifact.deployedBytecode.length - 2) / 2,
    snapshotBlock: migration.snapshotBlock, lineLength: migration.lineLength.toString(),
    seededLevel3Positions: migration.level3Positions.length,
    safeTransaction: { to: proxy, value: "0", data },
  }, null, 2));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
