import { ethers } from "hardhat";

const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11";
const MIN_DIRECTS = 5n;

async function main() {
  const proxy = process.env.PROTOCOL_PROXY_ADDRESS;
  const week = BigInt(process.env.SUPERSTAR_WEEK ?? "");
  if (!proxy || week < 0n) throw new Error("Missing PROTOCOL_PROXY_ADDRESS or SUPERSTAR_WEEK");
  const protocol = await ethers.getContractAt("OpenProtocolParticipation", proxy);
  const target = await protocol.getAddress();
  const memberCount = Number(await protocol.memberCount());
  const multicall = new ethers.Contract(MULTICALL3, [
    "function aggregate3(tuple(address target,bool allowFailure,bytes callData)[] calls) view returns (tuple(bool success,bytes returnData)[] returnData)",
  ], ethers.provider);

  const members: { memberId: number; address: string }[] = [];
  for (let first = 1; first <= memberCount; first += 100) {
    const last = Math.min(memberCount, first + 99);
    const calls = Array.from({ length: last - first + 1 }, (_, index) => ({
      target,
      allowFailure: false,
      callData: protocol.interface.encodeFunctionData("memberById", [first + index]),
    }));
    const results = await multicall.aggregate3.staticCall(calls);
    results.forEach((result: { returnData: string }, index: number) => members.push({
      memberId: first + index,
      address: protocol.interface.decodeFunctionResult("memberById", result.returnData)[0],
    }));
  }

  const qualified: { memberId: number; address: string; directs: string }[] = [];
  for (let first = 0; first < members.length; first += 100) {
    const batch = members.slice(first, first + 100);
    const calls = batch.map(member => ({
      target,
      allowFailure: false,
      callData: protocol.interface.encodeFunctionData("weeklyDirects", [week, member.address]),
    }));
    const results = await multicall.aggregate3.staticCall(calls);
    results.forEach((result: { returnData: string }, index: number) => {
      const directs = protocol.interface.decodeFunctionResult("weeklyDirects", result.returnData)[0] as bigint;
      if (directs >= MIN_DIRECTS) qualified.push({ ...batch[index], directs: directs.toString() });
    });
  }

  qualified.sort((a, b) => Number(BigInt(b.directs) - BigInt(a.directs)) || a.memberId - b.memberId);
  console.log(JSON.stringify({ week: week.toString(), memberCount, qualifiedCount: qualified.length, qualified }, null, 2));
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
