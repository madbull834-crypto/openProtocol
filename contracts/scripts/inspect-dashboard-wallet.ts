import { ethers } from "hardhat";

async function main() {
  const proxy = process.env.PROTOCOL_PROXY_ADDRESS;
  const wallet = process.env.WALLET_ADDRESS;
  if (!proxy || !wallet) throw new Error("Missing inputs");
  const protocol = await ethers.getContractAt("OpenProtocolParticipation", proxy);
  const account = ethers.getAddress(wallet);
  const week = 2973n;
  const [participant, team, working, nonWorking, singleLeg, reentries, withdrawable, singlePending, workingPending, nonWorkingPending, weekly] = await Promise.all([
    protocol.getParticipant(account), protocol.teamCount(account), protocol.workingLevel(account),
    protocol.nonWorkingLevel(account), protocol.singleLegLevel(account), protocol.singleLegReentries(account),
    protocol.withdrawable(account), protocol.pendingSingleLegIncome(account), protocol.pendingWorkingPoolIncome(account),
    protocol.pendingNonWorkingPoolIncome(account), protocol.weeklyDirects(week, account),
  ]);
  console.log(JSON.stringify({ account, memberId: participant.id.toString(), directs: participant.directCount.toString(),
    team: team.toString(), workingLevel: working.toString(), nonWorkingLevel: nonWorking.toString(),
    singleLegLevel: singleLeg.toString(), reentries: reentries.toString(), withdrawable: withdrawable.toString(),
    pendingSingleLeg: singlePending.toString(), pendingWorking: workingPending.toString(),
    pendingNonWorking: nonWorkingPending.toString(), weeklyDirects: weekly.toString(),
  }, null, 2));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
