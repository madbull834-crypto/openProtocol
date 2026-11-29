import { ethers } from "hardhat";

async function main() {
  const proxy = process.env.PROTOCOL_PROXY_ADDRESS;
  if (!proxy) throw new Error("Missing PROTOCOL_PROXY_ADDRESS");
  const protocol = await ethers.getContractAt("OpenProtocolParticipation", proxy);
  const members = Number(await protocol.memberCount());
  const accounts = await Promise.all(Array.from({ length: members }, (_, index) => protocol.memberById(index + 1)));
  const results = await Promise.all(accounts.map(async (account, index) => {
    const id = index + 1;
    const [participant, levels, current] = await Promise.all([
      protocol.getParticipant(account),
      protocol.getLevelTeamCounts(account),
      protocol.starRank(account),
    ]);
    const directs = participant.directCount;
    let expected = directs === 0n ? 1 : 0;
    if (directs >= 4n) {
      expected = levels[3] >= 300n ? 5 : levels[2] >= 64n ? 4 : levels[1] >= 16n ? 3 : 2;
    }
    return Number(current) === expected ? null : { id, account, directs: directs.toString(), current: Number(current), expected };
  }));
  const stale = results.filter((item): item is NonNullable<typeof item> => item !== null);

  console.log(JSON.stringify({ members, staleCount: stale.length, stale }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
