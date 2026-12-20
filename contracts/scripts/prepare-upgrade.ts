import { artifacts, ethers, upgrades } from "hardhat";
import { buildUpgradeMigrationState } from "./upgrade-migration-state";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

async function main() {
  const network = await ethers.provider.getNetwork();
  if (network.chainId !== 56n) throw new Error(`This guarded workflow only supports BSC mainnet, received chain ${network.chainId}`);
  if (process.env.MAINNET_UPGRADE_CONFIRM !== "PREPARE_OPEN_PROTOCOL_BSC_MAINNET_UPGRADE") {
    throw new Error("Set MAINNET_UPGRADE_CONFIRM=PREPARE_OPEN_PROTOCOL_BSC_MAINNET_UPGRADE after audit approval");
  }
  const auditReportSha256 = process.env.AUDIT_REPORT_SHA256?.trim() ?? "";
  const auditWaived = process.env.MAINNET_AUDIT_WAIVER === "I_ACCEPT_UNAUDITED_MAINNET_UPGRADE_RISK";
  if (!/^[a-fA-F0-9]{64}$/.test(auditReportSha256) && !auditWaived) {
    throw new Error("Set AUDIT_REPORT_SHA256 to the final audit hash, or explicitly set MAINNET_AUDIT_WAIVER=I_ACCEPT_UNAUDITED_MAINNET_UPGRADE_RISK");
  }
  const proxy = ethers.getAddress(required("PROTOCOL_PROXY_ADDRESS"));
  const expectedProxy = ethers.getAddress(required("EXPECTED_PROXY_ADDRESS"));
  if (proxy !== expectedProxy) throw new Error(`Proxy mismatch: configured ${proxy}, expected ${expectedProxy}`);

  const [deployer] = await ethers.getSigners();
  if (!deployer) throw new Error("Missing MAINNET_DEPLOYER_PRIVATE_KEY");
  const factory = await ethers.getContractFactory("OpenProtocolParticipation", deployer);
  await upgrades.validateUpgrade(proxy, factory, { kind: "uups" });
  const implementation = await upgrades.prepareUpgrade(proxy, factory, { kind: "uups" });
  const protocol = await ethers.getContractAt("OpenProtocolParticipation", proxy);
  const owner = await protocol.owner();
  const migration = await buildUpgradeMigrationState(proxy);
  const migrationData = protocol.interface.encodeFunctionData("seedUpgradeState", [migration.week, migration.eligible]);
  const data = protocol.interface.encodeFunctionData("upgradeToAndCall", [implementation, migrationData]);
  const artifact = await artifacts.readArtifact("OpenProtocolParticipation");

  console.log(JSON.stringify({
    chainId: network.chainId.toString(),
    proxy,
    currentOwner: owner,
    newImplementation: implementation,
    runtimeBytes: (artifact.deployedBytecode.length - 2) / 2,
    migrationSnapshot: {
      block: migration.snapshotBlock,
      week: migration.week.toString(),
      eligible: migration.eligible.toString(),
    },
    audit: auditWaived ? { waived: true, risk: "Unaudited mainnet implementation explicitly accepted by operator" } : { waived: false, reportSha256: auditReportSha256 },
    safeTransaction: { to: proxy, value: "0", data },
    instruction: "Superstar count is snapshot-sensitive. Rebuild it immediately before submission; independently verify the implementation first.",
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
