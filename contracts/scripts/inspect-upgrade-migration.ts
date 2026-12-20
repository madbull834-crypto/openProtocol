import { ethers } from "hardhat";
import { buildUpgradeMigrationState } from "./upgrade-migration-state";

async function main() {
  const proxy = process.env.PROTOCOL_PROXY_ADDRESS;
  if (!proxy) throw new Error("Missing PROTOCOL_PROXY_ADDRESS");
  const address = ethers.getAddress(proxy);
  const state = await buildUpgradeMigrationState(address);
  const protocol = await ethers.getContractAt("OpenProtocolParticipation", address);
  const priorWeek = state.week - 1n;
  const prior = await protocol.weeklyCompetition(priorWeek);
  console.log(JSON.stringify({
    snapshotBlock: state.snapshotBlock,
    week: state.week.toString(),
    eligible: state.eligible.toString(),
    superstarReserve: (await protocol.superstarReserve()).toString(),
    priorWeek: priorWeek.toString(),
    priorCompetition: { leader: prior.leader, winningDirects: prior.winningDirects.toString(), closed: prior.closed },
  }, null, 2));
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
