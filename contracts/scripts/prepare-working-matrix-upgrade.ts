import { artifacts, ethers, upgrades } from "hardhat";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

async function main() {
  const network = await ethers.provider.getNetwork();
  if (network.chainId !== 56n) throw new Error(`BSC mainnet required, received chain ${network.chainId}`);
  if (process.env.MAINNET_UPGRADE_CONFIRM !== "PREPARE_WORKING_MATRIX_BSC_MAINNET_UPGRADE") {
    throw new Error("Missing Working Matrix preparation confirmation");
  }
  if (process.env.MAINNET_AUDIT_WAIVER !== "I_ACCEPT_UNAUDITED_MAINNET_UPGRADE_RISK") {
    throw new Error("Missing explicit unaudited-upgrade risk acceptance");
  }

  const proxy = ethers.getAddress(required("PROTOCOL_PROXY_ADDRESS"));
  if (proxy !== ethers.getAddress(required("EXPECTED_PROXY_ADDRESS"))) throw new Error("Proxy mismatch");
  const expectedCurrent = ethers.getAddress(required("EXPECTED_CURRENT_IMPLEMENTATION_ADDRESS"));
  const currentImplementation = await upgrades.erc1967.getImplementationAddress(proxy);
  if (currentImplementation !== expectedCurrent) {
    throw new Error(`Current implementation changed: ${currentImplementation} != ${expectedCurrent}`);
  }

  const [signer] = await ethers.getSigners();
  if (!signer) throw new Error("Missing mainnet signer");
  const protocol = await ethers.getContractAt("OpenProtocolParticipation", proxy, signer);
  const owner = await protocol.owner();
  if (owner !== signer.address) throw new Error(`Signer ${signer.address} is not proxy owner ${owner}`);

  const factory = await ethers.getContractFactory("OpenProtocolParticipation", signer);
  await upgrades.validateUpgrade(proxy, factory, { kind: "uups" });
  const implementation = await upgrades.prepareUpgrade(proxy, factory, { kind: "uups" });
  const artifact = await artifacts.readArtifact("OpenProtocolParticipation");
  const code = await ethers.provider.getCode(implementation);

  console.log(JSON.stringify({
    chainId: network.chainId.toString(),
    proxy,
    owner,
    previousImplementation: currentImplementation,
    preparedImplementation: implementation,
    runtimeBytes: (artifact.deployedBytecode.length - 2) / 2,
    deployedCodeBytes: (code.length - 2) / 2,
    migrationCall: false,
    fundMovement: false,
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
