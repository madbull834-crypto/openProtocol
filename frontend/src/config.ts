import { connectorsForWallets, getDefaultConfig } from "@rainbow-me/rainbowkit";
import { injectedWallet } from "@rainbow-me/rainbowkit/wallets";
import { bsc } from "wagmi/chains";
import { createConfig, http } from "wagmi";
import { getAddress, isAddress, type Address } from "viem";

export const chainId = 56;
export const selectedChain = bsc;
const suppliedProtocolAddress = import.meta.env.VITE_PROTOCOL_ADDRESS?.trim();
const rpcUrl = import.meta.env.VITE_RPC_URL?.trim();
export const deploymentError = !suppliedProtocolAddress
  ? "VITE_PROTOCOL_ADDRESS is required for BSC mainnet."
  : !isAddress(suppliedProtocolAddress)
    ? "VITE_PROTOCOL_ADDRESS is not a valid EVM contract address."
    : !rpcUrl
      ? "VITE_RPC_URL is required for BSC mainnet."
      : undefined;
export const protocolAddress = (suppliedProtocolAddress && isAddress(suppliedProtocolAddress) ? getAddress(suppliedProtocolAddress) : undefined) as Address | undefined;
const configuredGenesisSponsor = import.meta.env.VITE_GENESIS_SPONSOR?.trim();
export const genesisSponsor = (configuredGenesisSponsor && isAddress(configuredGenesisSponsor)
  ? getAddress(configuredGenesisSponsor)
  : undefined) as Address | undefined;
export const explorerUrl = import.meta.env.VITE_EXPLORER_URL ?? selectedChain.blockExplorers.default.url;
const walletConnectProjectId = import.meta.env.VITE_WALLETCONNECT_PROJECT_ID?.trim();
export const walletConnectEnabled = Boolean(walletConnectProjectId);
const rpcTransport = http(rpcUrl);
const transports = { [bsc.id]: rpcTransport };

export const wagmiConfig = walletConnectProjectId
  ? getDefaultConfig({
      appName: "Open Protocol",
      projectId: walletConnectProjectId,
      chains: [selectedChain],
      transports,
    })
  : createConfig({
      chains: [selectedChain],
      multiInjectedProviderDiscovery: true,
      connectors: connectorsForWallets(
        [{ groupName: "Detected EVM wallets", wallets: [injectedWallet] }],
        { appName: "Open Protocol", projectId: "" },
      ),
      transports,
    });

/** Base URL of the history API (backend indexer). Empty means same origin, served at /api. */
export const apiBaseUrl = (import.meta.env.VITE_API_URL?.trim() ?? "").replace(/\/$/, "");
