import { artifacts, ethers, upgrades } from "hardhat";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

async function main() {
  const network = await ethers.provider.getNetwork();
  if (network.chainId !== 56n) throw new Error(`BSC mainnet required, received chain ${network.chainId}`);
  if (process.env.MAINNET_UPGRADE_EXECUTE_CONFIRM !== "EXECUTE_WORKING_MATRIX_BSC_MAINNET_UPGRADE") {
    throw new Error("Missing Working Matrix execution confirmation");
  }
  if (process.env.MAINNET_AUDIT_WAIVER !== "I_ACCEPT_UNAUDITED_MAINNET_UPGRADE_RISK") {
    throw new Error("Missing explicit unaudited-upgrade risk acceptance");
  }

  const proxy = ethers.getAddress(required("PROTOCOL_PROXY_ADDRESS"));
  if (proxy !== ethers.getAddress(required("EXPECTED_PROXY_ADDRESS"))) throw new Error("Proxy mismatch");
  const expectedCurrent = ethers.getAddress(required("EXPECTED_CURRENT_IMPLEMENTATION_ADDRESS"));
  const nextImplementation = ethers.getAddress(required("PREPARED_IMPLEMENTATION_ADDRESS"));
  const currentImplementation = await upgrades.erc1967.getImplementationAddress(proxy);
  if (currentImplementation !== expectedCurrent) {
    throw new Error(`Current implementation changed: ${currentImplementation} != ${expectedCurrent}`);
  }

  const code = await ethers.provider.getCode(nextImplementation);
  if (code === "0x") throw new Error(`No code at ${nextImplementation}`);
  const artifact = await artifacts.readArtifact("OpenProtocolParticipation");
  const build = await artifacts.getBuildInfo("src/OpenProtocolParticipation.sol:OpenProtocolParticipation");
  if (!build) throw new Error("Missing compiler build information");
  const references = build.output.contracts["src/OpenProtocolParticipation.sol"]
    .OpenProtocolParticipation.evm.deployedBytecode.immutableReferences;
  const maskImmutables = (bytecode: string) => {
    const bytes = bytecode.slice(2).toLowerCase().split("");
    for (const locations of Object.values(references)) {
      for (const { start, length } of locations) bytes.fill("0", start * 2, (start + length) * 2);
    }
    return bytes.join("");
  };
  if (maskImmutables(code) !== maskImmutables(artifact.deployedBytecode)) {
    throw new Error("Prepared implementation bytecode does not match the locally tested artifact");
  }
  const uups = await ethers.getContractAt(["function proxiableUUID() view returns (bytes32)"], nextImplementation);
  const uuid = await uups.proxiableUUID();
  const implementationSlot = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";
  if (uuid !== implementationSlot) throw new Error(`Invalid UUPS UUID ${uuid}`);

  const [signer] = await ethers.getSigners();
  if (!signer) throw new Error("Missing mainnet signer");
  const protocol = await ethers.getContractAt("OpenProtocolParticipation", proxy, signer);
  const owner = await protocol.owner();
  if (owner !== signer.address) throw new Error(`Signer ${signer.address} is not proxy owner ${owner}`);

  await protocol.upgradeToAndCall.staticCall(nextImplementation, "0x");
  const estimatedGas = await protocol.upgradeToAndCall.estimateGas(nextImplementation, "0x");
  const transaction = await protocol.upgradeToAndCall(nextImplementation, "0x");
  const receipt = await transaction.wait();
  const installedImplementation = await upgrades.erc1967.getImplementationAddress(proxy);
  if (installedImplementation !== nextImplementation) {
    throw new Error(`Installed implementation mismatch: ${installedImplementation}`);
  }

  console.log(JSON.stringify({
    chainId: network.chainId.toString(),
    proxy,
    owner,
    previousImplementation: currentImplementation,
    implementation: installedImplementation,
    estimatedGas: estimatedGas.toString(),
    transactionHash: transaction.hash,
    blockNumber: receipt?.blockNumber ?? null,
    migrationCall: false,
    fundMovement: false,
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
