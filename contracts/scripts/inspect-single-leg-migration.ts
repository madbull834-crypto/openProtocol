import { ethers } from "hardhat";
import { buildSingleLegMigrationState } from "./single-leg-migration-state";

async function main() {
  const proxy = process.env.PROTOCOL_PROXY_ADDRESS;
  if (!proxy) throw new Error("Missing PROTOCOL_PROXY_ADDRESS");
  const state = await buildSingleLegMigrationState(ethers.getAddress(proxy));
  console.log(JSON.stringify({
    snapshotBlock: state.snapshotBlock,
    lineLength: state.lineLength.toString(),
    reachedLevel3: state.reachedLevel3.toString(),
    level3Positions: state.level3Positions.map(String),
  }, null, 2));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
