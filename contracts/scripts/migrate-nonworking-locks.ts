import { ethers } from "hardhat";

async function totals(protocol: any, members: string[]) {
  let pending = 0n;
  let withdrawable = 0n;
  for (const member of members) {
    pending += await protocol.pendingNonWorkingPoolIncome(member);
    withdrawable += await protocol.pendingNonWorkingWithdrawable(member);
  }
  return { pending, withdrawable, locked: pending - withdrawable };
}

async function main() {
  const proxy = process.env.PROTOCOL_PROXY_ADDRESS;
  if (!proxy) throw new Error("Missing PROTOCOL_PROXY_ADDRESS");

  const [owner] = await ethers.getSigners();
  const protocol = await ethers.getContractAt("OpenProtocolParticipation", proxy, owner);
  if ((await protocol.owner()).toLowerCase() !== owner.address.toLowerCase()) throw new Error("Signer is not proxy owner");

  const count = await protocol.memberCount();
  const members: string[] = [];
  for (let id = 1n; id <= count; ++id) members.push(await protocol.memberById(id));
  const before = await totals(protocol, members);
  const transaction = await protocol.migrateNonWorkingDirectLocks(members);
  const receipt = await transaction.wait();
  const after = await totals(protocol, members);

  console.log(JSON.stringify({
    proxy,
    members: members.length,
    transactionHash: transaction.hash,
    blockNumber: receipt?.blockNumber ?? null,
    before: Object.fromEntries(Object.entries(before).map(([key, value]) => [key, value.toString()])),
    after: Object.fromEntries(Object.entries(after).map(([key, value]) => [key, value.toString()])),
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
