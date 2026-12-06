import { artifacts, ethers, upgrades } from "hardhat";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

function address(name: string): string {
  const value = required(name);
  if (!ethers.isAddress(value)) throw new Error(`${name} is not a valid EVM address`);
  return ethers.getAddress(value);
}

async function requireContract(name: string, value: string) {
  if ((await ethers.provider.getCode(value)) === "0x") {
    throw new Error(`${name} must be a deployed contract/multisig on BSC mainnet: ${value}`);
  }
}

async function mainnetPreflight(values: Record<string, string>, deployer: string) {
  if (process.env.MAINNET_DEPLOY_CONFIRM !== "DEPLOY_OPEN_PROTOCOL_TO_BSC_MAINNET") {
    throw new Error("Set MAINNET_DEPLOY_CONFIRM=DEPLOY_OPEN_PROTOCOL_TO_BSC_MAINNET after reviewing every address");
  }
  if (process.env.PRODUCTION_RULES_APPROVED !== "true") {
    throw new Error("Production economics are not approved: set PRODUCTION_RULES_APPROVED=true only after written sign-off");
  }
  const recipients = [values.development, values.upgradeOwner];
  if (new Set(recipients.map((item) => item.toLowerCase())).size !== recipients.length) {
    throw new Error("Development and upgrade-owner addresses must be distinct");
  }
  if (values.development.toLowerCase() === deployer.toLowerCase()) {
    throw new Error("The mainnet deployer must not also be the development treasury");
  }
  await requireContract("USDT_ADDRESS", values.token);
  const paymentToken = new ethers.Contract(values.token, [
    "function symbol() view returns (string)",
    "function decimals() view returns (uint8)",
  ], ethers.provider);
  const [symbol, decimals] = await Promise.all([paymentToken.symbol(), paymentToken.decimals()]);
  if (symbol !== "USDT" || decimals !== 18n) {
    throw new Error(`USDT_ADDRESS must be the reviewed 18-decimal BSC token; received symbol=${symbol}, decimals=${decimals}`);
  }
  const artifact = await artifacts.readArtifact("OpenProtocolParticipation");
  const runtimeBytes = (artifact.deployedBytecode.length - 2) / 2;
  if (runtimeBytes > 24_576) throw new Error(`Runtime bytecode is ${runtimeBytes} bytes and exceeds the EIP-170 limit`);
}

async function main() {
  const [deployer] = await ethers.getSigners();
  if (!deployer) throw new Error("No deployment signer configured for this network");
  const network = await ethers.provider.getNetwork();
  const mainnet = network.chainId === 56n;
  if (!mainnet && network.chainId !== 97n) throw new Error(`Unsupported chain ${network.chainId}`);
  const token = address("USDT_ADDRESS");
  const development = address("DEVELOPMENT_FUND_ADDRESS");
  const genesis = mainnet ? address("GENESIS_PARTICIPANT") : process.env.GENESIS_PARTICIPANT ? address("GENESIS_PARTICIPANT") : deployer.address;
  const upgradeOwner = mainnet ? address("UPGRADE_OWNER_ADDRESS") : process.env.UPGRADE_OWNER_ADDRESS ? address("UPGRADE_OWNER_ADDRESS") : deployer.address;
  if (mainnet) await mainnetPreflight({ token, development, genesis, upgradeOwner }, deployer.address);

  if (mainnet && process.env.MAINNET_PREFLIGHT_ONLY === "true") {
    console.log(JSON.stringify({
      preflightOnly: true,
      network: network.chainId.toString(),
      deployer: deployer.address,
      token,
      development,
      genesis,
      upgradeOwner,
    }, null, 2));
    return;
  }

  const factory = await ethers.getContractFactory("OpenProtocolParticipation");
  const protocol = await upgrades.deployProxy(
    factory,
    [token, development, genesis],
    { initializer: "initialize", kind: "uups" },
  );
  await protocol.waitForDeployment();
  const protocolAddress = await protocol.getAddress();
  const implementationAddress = await upgrades.erc1967.getImplementationAddress(protocolAddress);
  const deploymentReceipt = await protocol.deploymentTransaction()?.wait();
  const deploymentBlock = deploymentReceipt?.blockNumber;
  if (upgradeOwner.toLowerCase() !== deployer.address.toLowerCase()) {
    await (await protocol.transferOwnership(upgradeOwner)).wait();
  }
  if ((await protocol.owner()).toLowerCase() !== upgradeOwner.toLowerCase()) throw new Error("Upgrade ownership transfer failed");

  const chainId = network.chainId.toString();
  const rpcUrl = mainnet ? required("BSC_MAINNET_RPC_URL") : process.env.BSC_TESTNET_RPC_URL ?? "https://data-seed-prebsc-1-s1.bnbchain.org:8545";
  const explorerUrl = mainnet ? "https://bscscan.com" : "https://testnet.bscscan.com";

  console.log(JSON.stringify({
    network: chainId,
    deployer: deployer.address,
    proxy: protocolAddress,
    implementation: implementationAddress,
    deploymentBlock,
    token,
    development,
    genesis,
    upgradeOwner,
  }, null, 2));
  console.log(`\nFrontend/indexer configuration:\nPROTOCOL_PROXY_ADDRESS=${protocolAddress}\nVITE_CHAIN_ID=${chainId}\nVITE_PROTOCOL_ADDRESS=${protocolAddress}\nINDEXER_CHAIN_ID=${chainId}\nINDEXER_PROTOCOL_ADDRESS=${protocolAddress}\nINDEXER_START_BLOCK=${deploymentBlock ?? ""}\nVITE_RPC_URL=${rpcUrl}\nVITE_EXPLORER_URL=${explorerUrl}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
