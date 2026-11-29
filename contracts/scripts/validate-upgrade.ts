import { artifacts, ethers, upgrades } from "hardhat";

async function main() {
  const proxy = process.env.PROTOCOL_PROXY_ADDRESS;
  if (!proxy) throw new Error("Missing PROTOCOL_PROXY_ADDRESS");

  const [signer] = await ethers.getSigners();
  const factory = await ethers.getContractFactory("OpenProtocolParticipation", signer);
  await upgrades.validateUpgrade(proxy, factory, { kind: "uups" });

  const current = await ethers.getContractAt("OpenProtocolParticipation", proxy);
  const artifact = await artifacts.readArtifact("OpenProtocolParticipation");
  console.log(JSON.stringify({
    chainId: (await ethers.provider.getNetwork()).chainId.toString(),
    proxy,
    implementation: await upgrades.erc1967.getImplementationAddress(proxy),
    owner: await current.owner(),
    signer: signer.address,
    signerBalance: (await ethers.provider.getBalance(signer.address)).toString(),
    runtimeBytes: (artifact.deployedBytecode.length - 2) / 2,
    storageCompatible: true,
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
