import { ethers } from "hardhat";

async function expectedRank(protocol: Awaited<ReturnType<typeof ethers.getContractAt>>, account: string): Promise<number> {
  const [participant, levels] = await Promise.all([
    protocol.getParticipant(account),
    protocol.getLevelTeamCounts(account),
  ]);
  if (participant.directCount === 0n) return 1;
  if (participant.directCount < 4n) return 0;
  if (levels[3] >= 300n) return 5;
  if (levels[2] >= 64n) return 4;
  if (levels[1] >= 16n) return 3;
  return 2;
}

async function main() {
  const proxy = process.env.PROTOCOL_PROXY_ADDRESS;
  if (!proxy) throw new Error("Missing PROTOCOL_PROXY_ADDRESS");
  const protocol = await ethers.getContractAt("OpenProtocolParticipation", proxy);
  const members = Number(await protocol.memberCount());
  const migrated: Array<{ id: number; account: string; from: number; to: number; transactionHash: string }> = [];

  for (let id = 1; id <= members; id++) {
    const account = await protocol.memberById(id);
    const [current, expected] = await Promise.all([protocol.starRank(account), expectedRank(protocol, account)]);
    if (Number(current) === expected) continue;
    const transaction = await protocol.syncSingleLeg(account);
    await transaction.wait();
    migrated.push({ id, account, from: Number(current), to: expected, transactionHash: transaction.hash });
    console.log(`Migrated member ${id}: ${Number(current)} -> ${expected} (${transaction.hash})`);
  }

  console.log(JSON.stringify({ members, migratedCount: migrated.length, migrated }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
