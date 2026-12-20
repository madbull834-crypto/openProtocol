import { ethers } from "hardhat";

async function main() {
  const proxy = process.env.PROTOCOL_PROXY_ADDRESS;
  const week = BigInt(process.env.SUPERSTAR_WEEK ?? "");
  const fromBlock = Number(process.env.FROM_BLOCK);
  const toBlock = Number(process.env.TO_BLOCK);
  if (!proxy || !Number.isInteger(fromBlock) || !Number.isInteger(toBlock)) throw new Error("Missing inputs");
  const protocol = await ethers.getContractAt("OpenProtocolParticipation", proxy);
  const events = await protocol.queryFilter(protocol.filters.WeekClosed(week), fromBlock, toBlock);
  console.log(JSON.stringify(events.map(event => ({
    week: event.args.week.toString(),
    winner: event.args.winner,
    reward: event.args.reward.toString(),
    transactionHash: event.transactionHash,
    blockNumber: event.blockNumber,
  })), null, 2));
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
