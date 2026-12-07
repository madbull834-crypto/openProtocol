import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { ArrowRight, ArrowUpRight, Award, Calendar, Check, ChevronLeft, ChevronRight, Clock, Coins, Copy, Crown, ExternalLink, Eye, Fuel, Layers, LayoutGrid, Lock, LockOpen, MessageCircle, Network, Send, Share2, ShieldCheck, TrendingUp, Trophy, UserRoundCheck, Users, Wallet, WalletCards, Zap } from "lucide-react";
import { decodeFunctionResult, encodeFunctionData, isAddress, zeroAddress, type Address } from "viem";
import { useAccount, useBalance, usePublicClient, useReadContract, useReadContracts, useSwitchChain, useWaitForTransactionReceipt, useWriteContract } from "wagmi";
import { chainId as requiredChainId, deploymentError, explorerUrl, genesisSponsor, protocolAddress, testTokenAddress, walletConnectEnabled } from "./config";
import { erc20Abi, mockUsdtAbi, protocolAbi } from "./contracts/abi";
import { useUi } from "./store/ui";
import { formatToken, memberCode, shortAddress, tokenUnit } from "./utils/format";
import { incomeName, incomeStreams, useClubFunds, useIncomeHistory, useLedger, usePoolSources, type CreditSource, type LedgerFilter } from "./income";
import { useOnchainDirects, useOnchainIncome, useOnchainTeam, useProtocolRules, useSingleLegLine, type ProtocolRules, type RankRule } from "./onchain";
import { Landing } from "./Landing";
import { SiteFooter } from "./SiteFooter";

const allocation = [
  { name: "Working Matrix", value: 15, tone: "blue", note: "Funds 80% direct income and the nine Working Matrix upline levels." },
  { name: "Non-Working", value: 5, tone: "purple", note: "Funds Non-Working level income and re-entry, paid straight into the Non-Working pool." },
  { name: "Single-Leg", value: 9, tone: "green", note: "Funds Single-Leg level rewards and the Level 3 re-entry." },
  { name: "Weekly Superstar", value: 1, tone: "gold", note: "Added to the weekly fund for a recruiter who reaches at least five directs." },
];

const configured = Boolean(protocolAddress);
const fade = { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0 }, transition: { duration: .4, ease: [.25, .1, .25, 1] } } as const;

export default function App() {
  const { view, setView } = useUi();
  const { address, isConnected, chainId: connectedChainId } = useAccount();
  const currentChain = connectedChainId ?? requiredChainId;
  const { switchChain } = useSwitchChain();

  const base = protocolAddress ? { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId } : undefined;
  const reads = useReadContracts({
    allowFailure: true,
    contracts: base ? [
      { ...base, functionName: "memberCount" },
      { ...base, functionName: "totalParticipated" },
      { ...base, functionName: "ticketPrice" },
      { ...base, functionName: "paymentToken" },
    ] : [],
    query: { enabled: configured, refetchInterval: 12_000 },
  });
  const memberCount = reads.data?.[0]?.result as bigint | undefined;
  const total = reads.data?.[1]?.result as bigint | undefined;
  const ticket = reads.data?.[2]?.result as bigint | undefined;
  const token = reads.data?.[3]?.result as Address | undefined;
  const participantRead = useReadContract({
    ...(base ?? { address: zeroAddress, abi: protocolAbi, chainId: requiredChainId }),
    functionName: "getParticipant",
    args: [address ?? zeroAddress],
    query: { enabled: configured && Boolean(address), refetchInterval: 12_000 },
  });
  const participant = participantRead.data;
  const isRegistered = Boolean(participant && participant.id > 0n);

  const nav = isRegistered
    ? [["overview", "Home"], ["referrals", "Dashboard"], ["mechanics", "Mechanics"]] as const
    : [["overview", "Home"], ["participate", "Join"], ["referrals", "Network"], ["mechanics", "Mechanics"]] as const;

  if (view === "landing") return <Landing memberCount={memberCount} total={total} ticket={ticket} onLaunch={() => setView(isRegistered ? "referrals" : "overview")}/>;

  return <div className="shell">
    <header className="globalnav">
      <div className="globalnav-inner">
        <button className="wordmark" onClick={() => setView("landing")} aria-label="Open Protocol home"><img className="brand-logo" src="/brand/logo-mark-192.png" alt="" width={44} height={44}/><span className="brand-copy"><b>Open Protocol</b><small>On-chain membership network</small></span></button>
        <nav>{nav.map(([key, label]) => <button key={key} className={view === key ? "active" : ""} onClick={() => setView(key)}>{label}</button>)}</nav>
        <div className="globalnav-right"><GetTestUsdtButton/><ConnectButton accountStatus="address" chainStatus="none" showBalance={false} label="Connect"/></div>
      </div>
    </header>

    {!configured && <div className={`ribbon ${deploymentError ? "ribbon-warn" : ""}`}>{deploymentError ?? <>Interface ready. Set <code>VITE_PROTOCOL_ADDRESS</code> after deployment and live reads and transactions switch on.</>}</div>}
    {!walletConnectEnabled && !isConnected && <div className="ribbon">Connect any injected EVM wallet. On mobile, open this page inside SafePal, MetaMask, Trust Wallet, Binance Wallet, or another wallet's DApp browser.</div>}
    {isConnected && currentChain !== requiredChainId && <button className="ribbon ribbon-warn" onClick={() => switchChain({ chainId: requiredChainId })}>This wallet is on another network. Switch to BNB Smart Chain <ChevronRight size={14}/></button>}

    <main>
      <AnimatePresence mode="wait">
        {view === "overview" && <Overview key="overview" memberCount={memberCount} total={total} ticket={ticket} registered={isRegistered} onParticipate={() => setView("participate")} onDashboard={() => setView("referrals")} onMechanics={() => setView("mechanics")}/>}
        {view === "participate" && <Participate
          key="participate"
          address={address}
          currentChain={currentChain}
          token={token}
          ticket={ticket}
          registered={isRegistered}
          refresh={() => { reads.refetch(); participantRead.refetch(); }}
          onOpenDashboard={() => setView("referrals")}
        />}
        {view === "referrals" && <Referrals key="referrals" address={address} participant={participant} onParticipate={() => setView("participate")}/>}
        {view === "mechanics" && <Mechanics key="mechanics"/>}
      </AnimatePresence>
    </main>

    <SiteFooter note={<>This is a testnet validation build. It promises no returns and is not ready for mainnet. Read OPEN_QUESTIONS.md before any deployment.</>}/>
  </div>;
}

const TEST_USDT_AMOUNT = 1_000_000_000n; // 1,000 MockUSDT (6 decimals)

function GetTestUsdtButton() {
  const { address, chainId: connectedChainId } = useAccount();
  const { switchChain } = useSwitchChain();
  const mint = useWriteContract();
  const receipt = useWaitForTransactionReceipt({ hash: mint.data, chainId: 97 });
  const [flash, setFlash] = useState<string>();

  useEffect(() => {
    if (receipt.isSuccess) { setFlash("+1,000 USDT received"); const t = setTimeout(() => { setFlash(undefined); mint.reset(); }, 4000); return () => clearTimeout(t); }
  }, [receipt.isSuccess]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!mint.error) return;
    const msg = /insufficient funds|gas required exceeds/i.test(mint.error.message) ? "Need test BNB for gas"
      : /user rejected|user denied/i.test(mint.error.message) ? "Cancelled" : "Mint failed";
    setFlash(msg); const t = setTimeout(() => { setFlash(undefined); mint.reset(); }, 4000); return () => clearTimeout(t);
  }, [mint.error]); // eslint-disable-line react-hooks/exhaustive-deps

  if (requiredChainId !== 97 || !testTokenAddress || !address) return null;
  const wrongChain = connectedChainId !== 97;
  const busy = mint.isPending || receipt.isLoading;
  const label = flash ?? (mint.isPending ? "Confirm in wallet…" : receipt.isLoading ? "Minting…" : wrongChain ? "Switch to get Test USDT" : "Get Test USDT");
  const onClick = () => {
    if (busy) return;
    if (wrongChain) { switchChain({ chainId: 97 }); return; }
    mint.writeContract({ address: testTokenAddress!, abi: mockUsdtAbi, functionName: "mint", args: [address, TEST_USDT_AMOUNT], chainId: 97 });
  };
  return <button className="test-usdt-btn" disabled={busy} onClick={onClick} title="Mint 1,000 MockUSDT (testnet only, no monetary value)"><Coins size={14}/> {label}</button>;
}

const faqs = [
  ["What does it cost to join?", requiredChainId === 97 ? "One fixed registration of 30 test USDT with no monetary value." : "One fixed registration of 30 USDT on BNB Smart Chain."],
  ["Who holds the funds?", "The smart contract holds and accounts for pool reserves. The disclosed UUPS proxy owner can authorize implementation upgrades."],
  ["Why do I need a sponsor?", "Every member joins under an existing member, and the link is recorded on-chain permanently. If you were not invited, the verified testnet sponsor is filled in for you."],
  ["What do I need to get started?", "A BSC-compatible wallet such as MetaMask, Trust Wallet or SafePal, and a little test BNB for gas. Test USDT can be minted in one click during registration."],
  ["Does this guarantee returns?", "No. Participation carries financial, token, contract, governance and network risk. Verify the deployment and independent reviews first."],
] as const;

const features = [
  { icon: Lock, title: "Rules in public code", copy: "Allocations and reward logic are verifiable on-chain. Upgrades are controlled by the disclosed proxy owner." },
  { icon: Zap, title: "One transaction, fully settled", copy: "Your entry reaches every pool together. The whole transaction succeeds, or none of it does." },
  { icon: Eye, title: "Every number has a trail", copy: "Member activity, volume, and balances come from the chain and remain open to inspection." },
  { icon: WalletCards, title: "Your wallet stays yours", copy: "You approve every movement, and claimed rewards return directly to the wallet you control." },
];

function Overview({ memberCount, total, ticket, registered, onParticipate, onDashboard, onMechanics }: { memberCount?: bigint; total?: bigint; ticket?: bigint; registered: boolean; onParticipate: () => void; onDashboard: () => void; onMechanics: () => void }) {
  const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  const primary = registered ? { label: "Open dashboard", onClick: onDashboard } : { label: "Get started", onClick: onParticipate };
  const price = ticket === undefined ? "30" : formatToken(ticket);
  return <motion.div {...fade}>
    <section className="home-hero">
      <div className="wrap-wide home-hero-grid">
        <div className="home-hero-copy">
          <div className="environment-badge"><i/> Live on BNB Smart Chain testnet</div>
          <h1>One membership. A network you can actually verify</h1>
          <p>Join with {price} USDT, see exactly how the contract allocates it, and follow every reward credit from the network to your wallet.</p>
          <div className="home-actions">
            <button className="pill" onClick={primary.onClick}>{primary.label}</button>
            <button className="home-ghost" onClick={() => scrollTo("how-it-works")}>How it works</button>
          </div>
          <div className="hero-trust"><span><Check size={13}/> {price} USDT one-time entry</span><span><Check size={13}/> Non-custodial</span><span><Check size={13}/> Open-source contract</span></div>
        </div>
        <div className="home-orbit-panel" aria-label={`${price} USDT membership allocation`}>
          <div className="orbit-system"><div className="orbit-core"><span>Membership entry</span><b>{price}</b><small>USDT</small></div></div>
          <div className="orbit-allocation"><small>Contract allocation</small><div>{allocation.map(a => <span key={a.name}><i className={a.tone}/><b>{a.value}</b><em>{a.name}</em></span>)}</div><p><ShieldCheck size={14}/> Applied in one contract transaction</p></div>
        </div>
      </div>
    </section>

    <section className="overview-proof">
      <div className="wrap-wide proof-grid">
        <div><small>Registered members</small><b>{memberCount?.toLocaleString() ?? "—"}</b></div>
        <div><small>USDT processed</small><b>{total === undefined ? "—" : formatToken(total)}</b></div>
        <div><small>Network</small><b>BNB Chain</b></div>
        <div><small>Royalty cycle</small><b className="verified">Weekly</b></div>
      </div>
    </section>

    <section className="home-section">
      <div className="wrap-wide">
        <div className="overview-section-head"><small>Built in public</small><h2>Trust the code. Verify the activity</h2><p>The contract defines the rules. The chain records the results. You can inspect both whenever you want.</p></div>
        <div className="home-features">{features.map(({ icon: Icon, title, copy }) => <article key={title}><span><Icon size={20}/></span><h3>{title}</h3><p>{copy}</p></article>)}</div>
      </div>
    </section>

    <section className="simple-flow" id="how-it-works">
      <div className="wrap-wide">
        <div className="overview-section-head"><small>How it works</small><h2>From wallet to member in four clear steps</h2><p>No forms or hidden handoffs. Confirm the essentials, approve the transaction, and follow the result on-chain.</p></div>
        <div className="join-flow">
          {[
            { icon: WalletCards, title: "Connect wallet", copy: "Use MetaMask, Trust Wallet, SafePal or any BSC wallet.", tag: "Free" },
            { icon: UserRoundCheck, title: "Confirm sponsor", copy: "Your referral link fills this in. We verify it on-chain.", tag: "Automatic" },
            { icon: Coins, title: "Add test funds", copy: "Mint free test USDT in one click. Test BNB covers gas.", tag: "Testnet only" },
            { icon: ShieldCheck, title: "Approve & join", copy: `Approve exactly ${price} USDT, then confirm registration.`, tag: "2 confirmations" },
          ].map(({ icon: Icon, title, copy, tag }, index) => <article key={title}><div className="flow-top"><span><Icon size={19}/></span><small>STEP 0{index + 1}</small></div><h3>{title}</h3><p>{copy}</p><em>{tag}</em>{index < 3 && <i><ChevronRight size={16}/></i>}</article>)}
        </div>
      </div>
    </section>

    <section className="after-join">
      <div className="wrap-wide after-join-grid">
        <div className="dashboard-preview"><div className="preview-top"><span><i/> Member dashboard</span><small>Live on-chain</small></div><div className="preview-balance"><small>Available to claim</small><b>0.00 <em>USDT</em></b></div><div className="preview-metrics"><span><small>Directs</small><b>0</b></span><span><small>Team</small><b>0</b></span><span><small>Rank</small><b>Member</b></span></div></div>
        <div className="after-copy"><small>Your dashboard</small><h2>Your network, at a glance</h2><p>See who joined, what moved, which rewards arrived, and what is ready to claim—without digging through transactions.</p><ul><li><Check size={14}/> Referral link and team growth</li><li><Check size={14}/> Income from every pool</li><li><Check size={14}/> Matrix and level views</li><li><Check size={14}/> One-click claims</li></ul><button className="home-ghost" onClick={onMechanics}>Read the reward rules <ChevronRight size={15}/></button></div>
      </div>
    </section>

    <section className="home-section">
      <div className="wrap home-faq-wrap">
        <div className="overview-section-head"><small>FAQ</small><h2>The details that matter</h2></div>
        <div className="home-faq">{faqs.map(([q, a]) => <details key={q}><summary>{q}<ChevronRight size={16}/></summary><p>{a}</p></details>)}</div>
      </div>
    </section>

    <section className="home-final">
      <div className="wrap home-final-inner">
        <h2>{registered ? "Your network is moving" : "See it work before you commit"}</h2>
        <p>{registered ? "Open your dashboard to share your link, follow new activity, and track every reward." : "Create a testnet membership with free test tokens and explore the complete experience."}</p>
        <button className="pill" onClick={primary.onClick}>{primary.label}</button>
      </div>
    </section>

    <section className="overview-disclaimer"><div className="wrap-wide"><ShieldCheck size={18}/><p>{requiredChainId === 97 ? <><b>Testnet validation build.</b> Test USDT has no monetary value.</> : <><b>BNB Smart Chain mainnet.</b> Registration uses real USDT and requires wallet confirmation.</>} The protocol promises no returns and requires an independent audit before production use.</p>{protocolAddress && <a href={`${explorerUrl}/address/${protocolAddress}`} target="_blank" rel="noreferrer">View contract <ExternalLink size={12}/></a>}</div></section>
  </motion.div>;
}

function Participate({ address, currentChain, token, ticket, registered, refresh, onOpenDashboard }: { address?: Address; currentChain: number; token?: Address; ticket?: bigint; registered: boolean; refresh: () => void; onOpenDashboard: () => void }) {
  const { connector } = useAccount();
  const { switchChain } = useSwitchChain();
  const refFromUrl = new URLSearchParams(location.search).get("ref") ?? "";
  const [sponsor, setSponsor] = useState(refFromUrl || genesisSponsor || "");
  const [editingSponsor, setEditingSponsor] = useState(false);
  const [assetStatus, setAssetStatus] = useState<"idle" | "adding" | "added" | "unsupported">("idle");
  const [walletProviderBalance, setWalletProviderBalance] = useState<bigint>();
  const paymentToken = token ?? (requiredChainId === 97 ? testTokenAddress : undefined);
  const effectiveTicket = ticket ?? (requiredChainId === 97 ? 25_000_000n : undefined);
  const { data: allowance, refetch: refetchAllowance } = useReadContract({ address: paymentToken ?? zeroAddress, abi: erc20Abi, functionName: "allowance", args: [address ?? zeroAddress, protocolAddress ?? zeroAddress], chainId: requiredChainId, query: { enabled: Boolean(paymentToken && address && protocolAddress) } });
  const balanceToken = paymentToken;
  const { data: balance, refetch: refetchBalance } = useReadContract({ address: balanceToken ?? zeroAddress, abi: erc20Abi, functionName: "balanceOf", args: [address ?? zeroAddress], chainId: requiredChainId, query: { enabled: Boolean(balanceToken && address), refetchInterval: 2_000, staleTime: 0 } });
  const { data: gasBalance } = useBalance({ address, chainId: requiredChainId, query: { enabled: Boolean(address) && currentChain === requiredChainId } });
  const sponsorAddressValid = isAddress(sponsor) && sponsor.toLowerCase() !== address?.toLowerCase();
  const sponsorRead = useReadContract({
    ...(protocolAddress ? { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId } : { address: zeroAddress, abi: protocolAbi, chainId: requiredChainId }),
    functionName: "getParticipant",
    args: [sponsorAddressValid ? sponsor as Address : zeroAddress],
    query: { enabled: configured && sponsorAddressValid, retry: 2 },
  });
  const mint = useWriteContract(); const approve = useWriteContract(); const register = useWriteContract();
  const mintReceipt = useWaitForTransactionReceipt({ hash: mint.data, chainId: requiredChainId });
  const approveReceipt = useWaitForTransactionReceipt({ hash: approve.data, chainId: requiredChainId });
  const registerReceipt = useWaitForTransactionReceipt({ hash: register.data, chainId: requiredChainId });
  const registrationHandled = useRef(false);
  const joinRequested = useRef(false);
  const registrationStarted = useRef(false);
  const approved = effectiveTicket !== undefined && allowance !== undefined && allowance >= effectiveTicket;
  useEffect(() => { setWalletProviderBalance(undefined); }, [address]);
  useEffect(() => {
    if (!mintReceipt.isSuccess || !connector || !address || !balanceToken) return;
    let active = true;
    const verifyWalletBalance = async () => {
      try {
        const provider = await connector.getProvider() as { request?: (request: { method: string; params?: unknown }) => Promise<unknown> };
        if (!provider.request) return;
        const result = await provider.request({
          method: "eth_call",
          params: [{ to: balanceToken, data: encodeFunctionData({ abi: erc20Abi, functionName: "balanceOf", args: [address] }) }, "latest"],
        });
        if (active && typeof result === "string") {
          setWalletProviderBalance(decodeFunctionResult({ abi: erc20Abi, functionName: "balanceOf", data: result as `0x${string}` }) as bigint);
        }
      } catch {
        // The public-chain read continues polling if this wallet does not support eth_call.
      }
    };
    void refetchBalance();
    void verifyWalletBalance();
    const retry = window.setTimeout(() => { void refetchBalance(); void verifyWalletBalance(); }, 3_000);
    return () => { active = false; window.clearTimeout(retry); };
  }, [mintReceipt.isSuccess, mintReceipt.data?.transactionHash, connector, address, balanceToken, refetchBalance]);
  useEffect(() => {
    if (!approveReceipt.isSuccess) return;
    void refetchAllowance();
    if (!joinRequested.current || registrationStarted.current || !protocolAddress || !isAddress(sponsor)) return;
    registrationStarted.current = true;
    register.writeContract({ address: protocolAddress, abi: protocolAbi, functionName: "register", args: [sponsor as Address], chainId: requiredChainId });
  }, [approveReceipt.isSuccess, refetchAllowance, register, sponsor]);
  useEffect(() => {
    if (!registerReceipt.isSuccess || registrationHandled.current) return;
    registrationHandled.current = true;
    joinRequested.current = false;
    refresh();
    onOpenDashboard();
  }, [registerReceipt.isSuccess, refresh, onOpenDashboard]);
  const isConfiguredGenesis = Boolean(genesisSponsor) && sponsor.toLowerCase() === genesisSponsor?.toLowerCase();
  const validSponsor = sponsorAddressValid && (isConfiguredGenesis || Boolean(sponsorRead.data && sponsorRead.data.id > 0n));
  const displayedBalance = walletProviderBalance ?? balance;
  const hasBalance = effectiveTicket !== undefined && displayedBalance !== undefined && displayedBalance >= effectiveTicket;
  const busy = mint.isPending || mintReceipt.isLoading || approve.isPending || approveReceipt.isLoading || register.isPending || registerReceipt.isLoading;
  const showTestFaucet = requiredChainId === 97 && Boolean(testTokenAddress);
  const testTokenMatches = Boolean(paymentToken && testTokenAddress && paymentToken.toLowerCase() === testTokenAddress.toLowerCase());
  const testTokenCompatible = !paymentToken || testTokenMatches;
  const needsTestBnb = gasBalance?.value === 0n;
  const canUseTestFundsButton = Boolean(address) && testTokenCompatible && !busy;
  const mintButtonLabel = mint.isPending ? "Confirm in wallet…" : mintReceipt.isLoading ? "Minting…" : currentChain !== 97 ? "Switch network" : "Get 1,000 test USDT";
  const handleTestFunds = () => {
    if (!address || busy || !testTokenCompatible) return;
    if (currentChain !== 97) {
      switchChain({ chainId: 97 });
      return;
    }
    if (needsTestBnb) {
      window.open("https://www.bnbchain.org/en/testnet-faucet", "_blank", "noopener,noreferrer");
      return;
    }
    mint.reset();
    mint.writeContract({ address: testTokenAddress!, abi: mockUsdtAbi, functionName: "mint", args: [address, 1_000_000_000n], chainId: 97 });
  };
  const handleJoin = () => {
    if (!protocolAddress || !paymentToken || !effectiveTicket || !validSponsor || !hasBalance || busy) return;
    registrationHandled.current = false;
    joinRequested.current = true;
    registrationStarted.current = false;
    approve.reset();
    register.reset();
    if (approved) {
      registrationStarted.current = true;
      register.writeContract({ address: protocolAddress, abi: protocolAbi, functionName: "register", args: [sponsor as Address], chainId: requiredChainId });
      return;
    }
    approve.writeContract({ address: paymentToken, abi: erc20Abi, functionName: "approve", args: [protocolAddress, effectiveTicket], chainId: requiredChainId });
  };
  const mintErrorMessage = mint.error && (/insufficient funds|gas required exceeds allowance/i.test(mint.error.message)
    ? "Your wallet needs BSC Testnet BNB to pay the mint transaction fee. Get free test BNB from the faucet below, then try again."
    : /current chain.*does not match|chain mismatch/i.test(mint.error.message)
      ? "Your wallet is on the wrong network. Switch it to BNB Smart Chain Testnet (chain ID 97), then mint again."
    : /user rejected|user denied/i.test(mint.error.message)
      ? "The mint transaction was cancelled in your wallet."
      : mint.error.message.split("\n")[0]);
  const transactionError = mintErrorMessage ?? (approve.error && (/user rejected|user denied/i.test(approve.error.message)
    ? "The approval was cancelled in your wallet."
    : /current chain.*does not match|chain mismatch/i.test(approve.error.message)
      ? `Your wallet is on the wrong network. Switch it to ${requiredChainId === 97 ? "BSC Testnet" : "BNB Smart Chain"} (chain ID ${requiredChainId}), then approve again.`
    : /undefined.*invalid|address.*undefined/i.test(approve.error.message)
      ? "The protocol or USDT contract address is unavailable. Refresh the page before approving."
    : approve.error.message.split("\n")[0])) ?? (register.error && (/AlreadyRegistered/i.test(register.error.message)
      ? "This wallet is already registered."
      : /SponsorNotRegistered/i.test(register.error.message)
        ? "The selected sponsor is not registered. Use a verified sponsor shown above."
        : /insufficient.*balance|exceeds balance/i.test(register.error.message)
          ? `Your wallet needs at least ${formatToken(ticket ?? 30n * tokenUnit)} USDT before it can register.`
          : /allowance|approval/i.test(register.error.message)
            ? `The USDT approval is missing or expired. Approve ${formatToken(ticket ?? 30n * tokenUnit)} USDT again.`
            : /user rejected|user denied/i.test(register.error.message)
              ? "Registration was cancelled in your wallet."
              : /current chain.*does not match|chain mismatch/i.test(register.error.message)
                ? `Your wallet is on the wrong network. Switch it to ${requiredChainId === 97 ? "BSC Testnet" : "BNB Smart Chain"} (chain ID ${requiredChainId}), then register again.`
              : register.error.message.split("\n")[0]));
  const addTokenToWallet = async () => {
    if (!connector || !testTokenAddress) return;
    setAssetStatus("adding");
    try {
      const provider = await connector.getProvider() as { request?: (request: { method: string; params?: unknown }) => Promise<unknown> };
      if (!provider.request) throw new Error("wallet_watchAsset is unavailable");
      const added = await provider.request({
        method: "wallet_watchAsset",
        params: { type: "ERC20", options: { address: testTokenAddress, symbol: "USDT", decimals: 6 } },
      });
      setAssetStatus(added === false ? "idle" : "added");
    } catch {
      setAssetStatus("unsupported");
    }
  };
  const sponsorMessage = !sponsor ? "Paste the wallet address of the member who invited you." : !sponsorAddressValid ? "Enter a valid wallet address that is not your own." : sponsorRead.isLoading ? "Checking this sponsor on-chain…" : validSponsor ? "Sponsor verified on-chain." : "This address is not a registered member.";
  const onRequiredChain = currentChain === requiredChainId;
  const networkName = requiredChainId === 97 ? "BSC Testnet" : "BNB Smart Chain";
  const price = effectiveTicket === undefined ? (requiredChainId === 97 ? "25" : "30") : formatToken(effectiveTicket);
  const stepDone = [Boolean(address && onRequiredChain), validSponsor && !editingSponsor, hasBalance, false];
  const active = registered ? -1 : stepDone.findIndex(done => !done);
  const progress = registered ? 100 : Math.round((stepDone.filter(Boolean).length / 4) * 100);
  const lastTx = registerReceipt.data?.transactionHash ?? approveReceipt.data?.transactionHash ?? mintReceipt.data?.transactionHash;

  const renderStep = (index: number, title: string, summary: ReactNode, body: ReactNode, action?: ReactNode) => {
    const state = index === active ? "active" : stepDone[index] ? "done" : "locked";
    return <li className={`wz-step is-${state}`} key={title}>
      <div className="wz-marker">{state === "done" ? <Check size={15}/> : index + 1}</div>
      <div className="wz-body">
        <div className="wz-head"><h3>{title}</h3>{state === "done" ? <span className="wz-summary-line"><span>{summary}</span>{action}</span> : state === "locked" ? <span className="wz-muted">Waiting</span> : null}</div>
        {state === "active" && <div className="wz-content">{body}{transactionError && <p className="error">{transactionError}</p>}</div>}
      </div>
    </li>;
  };

  return <motion.div {...fade}>
    <section className="wz-hero">
      <div className="wrap-wide">
        <div className="environment-badge"><i/> {requiredChainId === 97 ? "BSC TESTNET · TEST TOKENS ONLY" : "BNB SMART CHAIN"}</div>
        <h1>{registered ? "You're a member." : "Create your membership"}</h1>
        <p>{registered ? "Registration is complete and your dashboard is ready." : "Four short steps. Only the step you're on needs your attention."}</p>
        <div className="wz-progress"><div><i style={{ width: `${progress}%` }}/></div><span>{registered ? "Complete" : `Step ${active + 1} of 4`}</span></div>
      </div>
    </section>

    <section className="wz-band">
      <div className="wrap-wide wz-layout">
        {registered ? <div className="wz-success">
          <span><Check size={26}/></span>
          <h2>Welcome to Open Protocol</h2>
          <p>Your membership is recorded on-chain. Share your referral link from the dashboard to start building your team.</p>
          <button className="pill" onClick={onOpenDashboard}>Open dashboard <ArrowRight size={16}/></button>
          {registerReceipt.data && <a className="wz-link" href={`${explorerUrl}/tx/${registerReceipt.data.transactionHash}`} target="_blank" rel="noreferrer">View registration transaction <ExternalLink size={12}/></a>}
        </div> : <ol className="wz-steps">
          {renderStep(0, "Connect your wallet",
            <>{shortAddress(address)} · {networkName}</>,
            !address ? <>
              <p>Use MetaMask, Trust Wallet, SafePal or any BSC-compatible wallet. Connecting is free and does not move any funds.</p>
              <ConnectButton label="Connect wallet" accountStatus="address" chainStatus="none" showBalance={false}/>
            </> : <>
              <p>Your wallet is connected to another network. Switch to {networkName} to continue.</p>
              <button className="pill" onClick={() => switchChain({ chainId: requiredChainId })}>Switch to {networkName}</button>
            </>)}

          {renderStep(1, "Confirm your sponsor",
            <>{shortAddress(sponsor)}{isConfiguredGenesis ? " · Default sponsor" : refFromUrl ? " · From your invite link" : ""}</>,
            <>
              <p>Your sponsor is the member who invited you. It is recorded permanently and cannot be changed later.</p>
              <label className="premium-input"><span>Sponsor wallet address</span><input value={sponsor} onChange={e => setSponsor(e.target.value.trim())} placeholder="0x…" spellCheck={false} autoComplete="off"/></label>
              <p className={`hint ${validSponsor ? "ok" : ""}`}>{validSponsor && <Check size={14}/>} {sponsorMessage}</p>
              {genesisSponsor && sponsor.toLowerCase() !== genesisSponsor.toLowerCase() && <button className="wz-link" onClick={() => setSponsor(genesisSponsor ?? "")}>No invite? Use the default sponsor</button>}
              {editingSponsor && <button className="pill" disabled={!validSponsor} onClick={() => setEditingSponsor(false)}>Use this sponsor</button>}
            </>,
            <button className="wz-change" onClick={() => setEditingSponsor(true)}>Change</button>)}

          {renderStep(2, requiredChainId === 97 ? "Add test funds" : "Fund your wallet",
            <>{formatToken(displayedBalance)} USDT available</>,
            showTestFaucet ? <>
              <p>You need {price} USDT to register and a little BNB for network fees. On testnet both are free.</p>
              <div className="wz-checklist">
                <div className={needsTestBnb ? "" : "ok"}><span>{needsTestBnb ? <Fuel size={16}/> : <Check size={16}/>}</span><div><b>Test BNB for gas</b><em>{gasBalance ? `${Number(gasBalance.formatted).toFixed(4)} BNB` : "Checking…"}</em></div>{needsTestBnb && <a className="wz-mini" href="https://www.bnbchain.org/en/testnet-faucet" target="_blank" rel="noreferrer">Get test BNB <ExternalLink size={11}/></a>}</div>
                <div className={hasBalance ? "ok" : ""}><span>{hasBalance ? <Check size={16}/> : <Coins size={16}/>}</span><div><b>Test USDT</b><em>{formatToken(displayedBalance)} of {price} required</em></div><button className="wz-mini primary" disabled={!canUseTestFundsButton || needsTestBnb} onClick={handleTestFunds}>{mintButtonLabel}</button></div>
              </div>
              <button className="wz-link" disabled={assetStatus === "adding"} onClick={addTokenToWallet}>{assetStatus === "added" ? "Test USDT added to your wallet" : assetStatus === "unsupported" ? `Import ${shortAddress(testTokenAddress)} manually (6 decimals)` : "Show test USDT in my wallet"}</button>
            </> : <p>Your wallet needs at least {price} USDT plus a little BNB for fees. Current balance: {formatToken(displayedBalance)} USDT.</p>)}

          {renderStep(3, "Join Open Protocol",
            null,
            <>
              <div className="wz-substeps">
                <div className={approved ? "ok" : "current"}><span>{approved ? <Check size={13}/> : "A"}</span><div><b>Approve {price} USDT</b><em>Lets the contract take exactly the registration amount, nothing more.</em></div></div>
                <div className={approved ? "current" : ""}><span>B</span><div><b>Confirm registration</b><em>Pays {price} USDT, records your sponsor and opens your dashboard.</em></div></div>
              </div>
              <p>Click once to start. Your wallet will request approval and registration confirmations in sequence.</p>
              <button className="pill wide register-button" disabled={!protocolAddress || !paymentToken || !effectiveTicket || !validSponsor || !hasBalance || busy} onClick={handleJoin}>{approve.isPending ? "Confirm USDT approval…" : approveReceipt.isLoading ? "Approving USDT…" : register.isPending ? "Confirm registration…" : registerReceipt.isLoading ? "Joining…" : "Join Open Protocol"}</button>
            </>)}
        </ol>}

        <aside className="wz-summary">
          <small>Summary</small>
          <h3>Membership</h3>
          <dl>
            <div><dt>Wallet</dt><dd>{shortAddress(address)}</dd></div>
            <div><dt>Network</dt><dd><i className={address && onRequiredChain ? "online" : ""}/>{address ? (onRequiredChain ? networkName : "Wrong network") : "—"}</dd></div>
            <div><dt>Sponsor</dt><dd>{validSponsor ? shortAddress(sponsor) : "Not verified"}</dd></div>
          </dl>
          <ul className="wz-split">{allocation.map(a => <li key={a.name}><span><i className={a.tone}/>{a.name}</span><b>{a.value}.00</b></li>)}</ul>
          <div className="review-total"><span>Total</span><b>{price} USDT</b></div>
          <p className="wz-note"><ShieldCheck size={15}/> Enforced by the contract. If any rule fails, nothing is charged.</p>
          {lastTx && <a className="wz-link" href={`${explorerUrl}/tx/${lastTx}`} target="_blank" rel="noreferrer">View latest transaction <ExternalLink size={12}/></a>}
        </aside>
      </div>
    </section>
  </motion.div>;
}

const rankNames = ["Unranked", "1 Star", "2 Star", "3 Star", "4 Star", "5 Star"];
const royaltyClubs = [
  { rank: 1, name: rankNames[1], requirement: "Registered member with no directs", cap: "2× ticket", reward: "3% royalty" },
  { rank: 2, name: rankNames[2], requirement: "4 direct referrals", cap: "5× ticket", reward: "3% royalty" },
  { rank: 3, name: rankNames[3], requirement: "16 members at Level 2", cap: "10× ticket", reward: "3% royalty" },
  { rank: 4, name: rankNames[4], requirement: "64 members at Level 3", cap: "50× ticket", reward: "3% royalty" },
  { rank: 5, name: rankNames[5], requirement: "300 members at Level 4", cap: "Unlimited", reward: "3% royalty" },
  { rank: null, name: "Superstar", requirement: "Week's top recruiter with 5+ directs", cap: "Weekly", reward: "Superstar fund" },
];

const isMember = (participant?: { id: bigint }) => Boolean(participant?.id);

/** Mirrors `claim()` using the contract's ROYALTY_BPS and DEVELOPMENT_BPS. */
function claimFees(gross: bigint | undefined, rules: ProtocolRules) {
  const value = gross ?? 0n;
  const royalty = value * rules.royaltyBps / 10_000n;
  const development = value * rules.developmentBps / 10_000n;
  return { royalty, development, net: value - royalty - development };
}
const pct = (bps: bigint) => `${Number(bps) / 100}%`;

function RoyaltyWeekTimer({ endsAt, closes }: { endsAt: number; closes: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.ceil((endsAt - now) / 1_000));
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor(seconds % 86_400 / 3_600);
  const minutes = Math.floor(seconds % 3_600 / 60);
  const secs = seconds % 60;
  const two = (value: number) => value.toString().padStart(2, "0");
  return <div className="royalty-week-timer">
    <span><Clock size={19}/></span>
    <div><small>Current royalty week closes in</small><b>{days}d {two(hours)}h {two(minutes)}m {two(secs)}s</b><em>{closes}</em></div>
    <i>All five club funds distribute after close</i>
  </div>;
}

/** Rank requirement and cap text built from the contract's `rankRule`. */
function rankRequirementText(rank: number, rule: RankRule) {
  if (rule.directs === 0 && rule.qualifiedLevel === 0) return rank === 1 ? "Registered with no directs" : "No requirement";
  if (rule.qualifiedLevel === 0) return `${rule.directs} direct referrals`;
  return `${rule.qualifiedCount.toLocaleString()} members at team level ${rule.qualifiedLevel}`;
}
const rankCapText = (rule: RankRule) => rule.capMultiple === null ? "Unlimited" : `${rule.capMultiple}× ticket`;

const streamIcons: Record<string, typeof Users> = {
  DIRECT_INCOME: Users, TEN_LEVEL_UPLINE: Layers, MATRIX_INCOME: LayoutGrid, NONWORKING_U1: UserRoundCheck, NONWORKING_UPLINE: Network,
  REENTRY: Zap, WEEKLY_SUPERSTAR: Award, SINGLE_LEG_INCOME: TrendingUp, WORKING_LEVEL_INCOME: Layers,
  NON_WORKING_MATRIX_INCOME: Network, FIVE_STAR_ROYALTY: ShieldCheck, STAR_CLUB_ROYALTY: Crown,
};
const streamIcon = (reason: string) => streamIcons[reason] ?? Coins;

const MAX_UINT = 2n ** 256n - 1n;
type PoolStatus = "empty" | "ready" | "cap" | "reserve";

/**
 * Mirrors the automatic pool settlement in `claim()`: each pool is paid in full or not at all, in the order
 * Single-Leg → Working → Non-Working, limited by the remaining rank cap and the pool reserve.
 */
function previewSettlement(input: { single?: bigint; working?: bigint; nonWorking?: bigint; cap?: bigint; settled?: bigint; singleLegReserve?: bigint; workingReserve?: bigint; nonWorkingReserve?: bigint }) {
  const cap = input.cap ?? 0n;
  const settled = input.settled ?? 0n;
  const unlimited = cap === MAX_UINT;
  let capacity = unlimited ? MAX_UINT : cap > settled ? cap - settled : 0n;
  const reserves = { single: input.singleLegReserve ?? 0n, working: input.workingReserve ?? 0n, nonWorking: input.nonWorkingReserve ?? 0n };
  const pools = ([["single", input.single], ["working", input.working], ["nonWorking", input.nonWorking]] as const).map(([key, raw]) => {
    const amount = raw ?? 0n;
    const reserve = reserves[key];
    let status: PoolStatus = "ready";
    if (amount === 0n) status = "empty";
    else if (amount > capacity) status = "cap";
    else if (amount > reserve) status = "reserve";
    if (status === "ready" && !unlimited) capacity -= amount;
    return { key, amount, status };
  });
  const waiting = pools.reduce((sum, p) => sum + p.amount, 0n);
  const movable = pools.filter(p => p.status === "ready").reduce((sum, p) => sum + p.amount, 0n);
  return { pools, waiting, movable, settled, cap, unlimited, capLeft: unlimited ? MAX_UINT : cap > settled ? cap - settled : 0n, earned: waiting + settled, loaded: input.cap !== undefined };
}

function txErrorMessage(error: Error | null, action: string) {
  if (!error) return undefined;
  if (/user rejected|user denied/i.test(error.message)) return `${action} was cancelled in your wallet.`;
  if (/insufficient funds|gas required exceeds/i.test(error.message)) return "Your wallet needs a little BNB to pay the network fee.";
  if (/current chain.*does not match|chain mismatch/i.test(error.message)) return "Switch your wallet to the correct network and try again.";
  return error.message.split("\n")[0];
}

function SponsorRegistration({ address, onSuccess }: { address: Address; onSuccess: () => void }) {
  const { chainId: connectedChainId } = useAccount();
  const { switchChain } = useSwitchChain();
  const [target, setTarget] = useState("");
  const handled = useRef<string | undefined>(undefined);
  const normalizedTarget = isAddress(target) ? target as Address : undefined;
  const validTarget = Boolean(normalizedTarget && normalizedTarget !== zeroAddress && normalizedTarget.toLowerCase() !== address.toLowerCase());
  const configRead = useReadContracts({
    allowFailure: false,
    contracts: protocolAddress ? [
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "paymentToken" },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "ticketPrice" },
    ] : [],
    query: { enabled: configured, refetchInterval: 30_000 },
  });
  const paymentToken = configRead.data?.[0] as Address | undefined;
  const ticket = configRead.data?.[1] as bigint | undefined;
  const targetRead = useReadContract({
    address: protocolAddress ?? zeroAddress,
    abi: protocolAbi,
    chainId: requiredChainId,
    functionName: "getParticipant",
    args: [normalizedTarget ?? zeroAddress],
    query: { enabled: configured && validTarget, refetchInterval: 12_000 },
  });
  const allowanceRead = useReadContract({
    address: paymentToken ?? zeroAddress,
    abi: erc20Abi,
    chainId: requiredChainId,
    functionName: "allowance",
    args: [address, protocolAddress ?? zeroAddress],
    query: { enabled: Boolean(paymentToken && protocolAddress), refetchInterval: 12_000 },
  });
  const balanceRead = useReadContract({
    address: paymentToken ?? zeroAddress,
    abi: erc20Abi,
    chainId: requiredChainId,
    functionName: "balanceOf",
    args: [address],
    query: { enabled: Boolean(paymentToken), refetchInterval: 12_000 },
  });
  const approve = useWriteContract();
  const registerFor = useWriteContract();
  const approveReceipt = useWaitForTransactionReceipt({ hash: approve.data, chainId: requiredChainId });
  const registerReceipt = useWaitForTransactionReceipt({ hash: registerFor.data, chainId: requiredChainId });
  const approved = ticket !== undefined && allowanceRead.data !== undefined && allowanceRead.data >= ticket;
  const funded = ticket !== undefined && balanceRead.data !== undefined && balanceRead.data >= ticket;
  const alreadyRegistered = Boolean(targetRead.data && targetRead.data.id > 0n);
  const available = validTarget && targetRead.data !== undefined && !alreadyRegistered;
  const busy = approve.isPending || approveReceipt.isLoading || registerFor.isPending || registerReceipt.isLoading;
  const onRequiredChain = connectedChainId === requiredChainId;
  const price = ticket === undefined ? "—" : formatToken(ticket);
  useEffect(() => {
    if (approveReceipt.isSuccess) void allowanceRead.refetch();
  }, [approveReceipt.isSuccess]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const hash = registerReceipt.data?.transactionHash;
    if (!registerReceipt.isSuccess || !hash || handled.current === hash) return;
    handled.current = hash;
    void targetRead.refetch();
    void balanceRead.refetch();
    void allowanceRead.refetch();
    onSuccess();
  }, [registerReceipt.isSuccess, registerReceipt.data?.transactionHash]); // eslint-disable-line react-hooks/exhaustive-deps
  const error = txErrorMessage(approve.error, "Approval") ?? (registerFor.error && (/AlreadyRegistered/i.test(registerFor.error.message)
    ? "That wallet is already registered."
    : /IncorrectTokenReceipt|allowance|approval/i.test(registerFor.error.message)
      ? `Approve exactly ${price} USDT and try again.`
      : txErrorMessage(registerFor.error, "Sponsor-paid registration")));
  const targetHint = !target ? "Enter the wallet you want to register." : !validTarget ? "Enter a valid wallet different from your own." : targetRead.isLoading ? "Checking this wallet on-chain…" : alreadyRegistered ? "This wallet is already registered." : available ? "Wallet is available for registration." : "Unable to verify this wallet right now.";
  const submit = () => {
    if (!protocolAddress || !normalizedTarget || !available) return;
    registerFor.reset();
    registerFor.writeContract({ address: protocolAddress, abi: protocolAbi, functionName: "registerFor", args: [normalizedTarget], chainId: requiredChainId });
  };

  return <div className="db-card sponsor-register">
    <div className="db-section-head"><div><small>Sponsor-paid entry</small><h3>Register a member</h3></div><span className="db-tag">{price} USDT</span></div>
    <p className="db-foot-note">You pay the complete entry from your wallet. The entered wallet becomes your permanent direct member and does not need to approve or transfer USDT.</p>
    <div className="sponsor-register-grid">
      <label className="premium-input"><span>New member wallet</span><input value={target} onChange={event => { setTarget(event.target.value.trim()); registerFor.reset(); }} placeholder="0x…" spellCheck={false} autoComplete="off"/></label>
      <div className={`sponsor-target-status ${available ? "ok" : alreadyRegistered ? "bad" : ""}`}>{available && <Check size={14}/>}<span>{targetHint}</span></div>
    </div>
    <div className="sponsor-pay-summary">
      <span><small>Your USDT balance</small><b>{formatToken(balanceRead.data)} USDT</b></span>
      <span><small>Contract approval</small><b>{approved ? `${price} USDT ready` : "Approval required"}</b></span>
      <span><small>Permanent sponsor</small><b>{shortAddress(address)}</b></span>
    </div>
    {!funded && ticket !== undefined && <p className="db-warn">Your wallet needs at least {price} USDT to register this member.</p>}
    {error && <p className="db-error">{error}</p>}
    {registerReceipt.isSuccess && <p className="sponsor-register-success"><Check size={14}/> Member registered successfully. <a href={`${explorerUrl}/tx/${registerReceipt.data.transactionHash}`} target="_blank" rel="noreferrer">View transaction <ExternalLink size={11}/></a></p>}
    <div className="sponsor-register-actions">
      {!onRequiredChain ? <button className="pill" onClick={() => switchChain({ chainId: requiredChainId })}>Switch network</button>
        : !approved ? <button className="pill" disabled={!paymentToken || !ticket || !funded || busy} onClick={() => approve.writeContract({ address: paymentToken!, abi: erc20Abi, functionName: "approve", args: [protocolAddress!, ticket!], chainId: requiredChainId })}>{approve.isPending ? "Confirm in wallet…" : approveReceipt.isLoading ? "Approving…" : `Approve ${price} USDT`}</button>
        : <button className="pill" disabled={!available || !funded || busy} onClick={submit}>{registerFor.isPending ? "Confirm in wallet…" : registerReceipt.isLoading ? "Registering member…" : "Pay and register member"}</button>}
      <small>This action permanently assigns you as sponsor and cannot be reversed.</small>
    </div>
  </div>;
}

function Referrals({ address, participant, onParticipate }: { address?: Address; participant?: { id: bigint; directCount: bigint; sponsor: Address; joinedAt: bigint }; onParticipate: () => void }) {
  const account = address ?? zeroAddress;
  const currentWeek = BigInt(Math.floor(Date.now() / 1000 / (7 * 24 * 60 * 60)));
  const previousWeek = currentWeek - 1n;
  const rewards = useReadContracts({
    contracts: protocolAddress ? [
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "withdrawable", args: [account] },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "teamCount", args: [account] },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "workingLevel", args: [account] },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "nonWorkingLevel", args: [account] },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "starRank", args: [account] },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "matrixParent", args: [account] },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "pendingSingleLegIncome", args: [account] },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "pendingWorkingPoolIncome", args: [account] },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "pendingNonWorkingPoolIncome", args: [account] },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "singleLegLevel", args: [account] },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "claimable", args: [account] },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "pendingFiveStarReward", args: [account] },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "autoUpgradeCredit", args: [account] },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "poolRewardCap", args: [account] },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "rankedPoolRewardsCredited", args: [account] },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "singleLegReserve" },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "nonWorkingReserve" },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "workingReentries", args: [account] },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "nonWorkingReentries", args: [account] },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "fiveStarWeight", args: [account] },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "weeklyDirects", args: [currentWeek, account] },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "weeklyCompetition", args: [currentWeek] },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "singleLegEntries", args: [account] },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "singleLegReentries", args: [account] },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "nonWorkingEntryCredit", args: [account] },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "qualifiedLevelTeamCount", args: [account, 2] },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "qualifiedLevelTeamCount", args: [account, 3] },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "qualifiedLevelTeamCount", args: [account, 4] },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "superstarReserve" },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "pendingClubReward", args: [account] },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "clubMemberCount", args: [1] },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "clubMemberCount", args: [2] },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "clubMemberCount", args: [3] },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "clubMemberCount", args: [4] },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "fiveStarCount" },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "getLevelTeamCounts", args: [account] },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "heldRoyalty", args: [account] },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "royaltyClaimable", args: [account] },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "workingReserve" },
      ...[1, 2, 3, 4].map(rank => ({ address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "accClubRewardPerMember" as const, args: [rank] as const })),
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "accFiveStarRewardPerMember" },
      ...[1, 2, 3, 4, 5].map(rank => ({ address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "weeklyClubRoyalty" as const, args: [currentWeek, rank] as const })),
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "pendingNonWorkingWithdrawable", args: [account] },
    ] : [],
    query: { enabled: Boolean(protocolAddress && address), refetchInterval: 12_000 },
  });
  const claim = useWriteContract();
  const claimReceipt = useWaitForTransactionReceipt({ hash: claim.data });
  const previousCompetition = useReadContract({
    address: protocolAddress, abi: protocolAbi, chainId: requiredChainId,
    functionName: "weeklyCompetition", args: [previousWeek],
    query: { enabled: Boolean(protocolAddress && address), refetchInterval: 12_000 },
  });
  const closeWeek = useWriteContract();
  const closeWeekReceipt = useWaitForTransactionReceipt({ hash: closeWeek.data, chainId: requiredChainId });
  const weekClosed = closeWeekReceipt.data?.status === "success" && closeWeek.variables?.args?.[0] === previousWeek;
  useEffect(() => { if (claimReceipt.isSuccess || weekClosed) rewards.refetch(); }, [claimReceipt.isSuccess, weekClosed, rewards.refetch]);
  useEffect(() => { if (weekClosed) previousCompetition.refetch(); }, [weekClosed, previousCompetition.refetch]);
  const withdrawable = rewards.data?.[0]?.result as bigint | undefined;
  const team = rewards.data?.[1]?.result as bigint | undefined;
  const working = rewards.data?.[2]?.result as number | undefined;
  const nonWorking = rewards.data?.[3]?.result as number | undefined;
  const rank = rewards.data?.[4]?.result as number | undefined;
  const pendingSingleLeg = rewards.data?.[6]?.result as bigint | undefined;
  const pendingWorking = rewards.data?.[7]?.result as bigint | undefined;
  const pendingNonWorking = rewards.data?.[8]?.result as bigint | undefined;
  const pendingNonWorkingWithdrawable = rewards.data?.[49]?.result as bigint | undefined;
  const queued = (pendingSingleLeg ?? 0n) + (pendingWorking ?? 0n) + (pendingNonWorking ?? 0n);
  const singleLeg = rewards.data?.[9]?.result as number | undefined;
  const creditedIncome = rewards.data?.[10]?.result as bigint | undefined;
  const pendingFiveStar = rewards.data?.[11]?.result as bigint | undefined;
  const heldForUpgrade = rewards.data?.[12]?.result as bigint | undefined;
  const teamIncome = previewSettlement({
    single: pendingSingleLeg, working: pendingWorking, nonWorking: pendingNonWorkingWithdrawable,
    cap: rewards.data?.[13]?.result as bigint | undefined,
    settled: rewards.data?.[14]?.result as bigint | undefined,
    singleLegReserve: rewards.data?.[15]?.result as bigint | undefined,
    workingReserve: rewards.data?.[38]?.result as bigint | undefined,
    nonWorkingReserve: rewards.data?.[16]?.result as bigint | undefined,
  });
  const rules = useProtocolRules();
  // Event history (transaction links) still comes from the indexer; every total is read from the contract.
  const indexedHistory = useIncomeHistory(isMember(participant) ? address : undefined);
  const history = useOnchainIncome(isMember(participant) ? address : undefined, rules, indexedHistory.data?.recent);
  const directReferrals = useOnchainDirects(isMember(participant) ? address : undefined);
  // Single-Leg is one global line: your team is everyone who joined after your position.
  const singleLegLine = useSingleLegLine(isMember(participant) ? address : undefined, 10);
  const slTeam = singleLegLine.data?.team;
  const nonWorkingReentries = rewards.data?.[18]?.result as bigint | undefined;
  const weeklyDirects = rewards.data?.[20]?.result as bigint | undefined;
  const weeklyCompetition = rewards.data?.[21]?.result as readonly [Address, bigint, boolean] | undefined;
  const isWeeklyLeader = Boolean(weeklyCompetition && weeklyCompetition[0] !== zeroAddress && weeklyCompetition[0].toLowerCase() === address?.toLowerCase() && weeklyCompetition[1] >= BigInt(rules.superstarMinDirects));
  const superstarMin = rules.superstarMinDirects;
  const previousWinner = previousCompetition.data && previousCompetition.data[0] !== zeroAddress && previousCompetition.data[1] >= BigInt(superstarMin)
    ? previousCompetition.data[0] : undefined;
  const previousClosed = previousCompetition.data?.[2];
  const closeWeekBusy = closeWeek.isPending || closeWeekReceipt.isLoading;
  const closeWeekError = txErrorMessage(closeWeek.error ?? closeWeekReceipt.error, "Closing the weekly club and Superstar funds");
  const singleLegEntries = rewards.data?.[22]?.result as bigint | undefined;
  const singleLegReentries = rewards.data?.[23]?.result as bigint | undefined;
  const nonWorkingEntryCredit = rewards.data?.[24]?.result as bigint | undefined;
  const qualifiedLevel2 = rewards.data?.[25]?.result as bigint | undefined;
  const qualifiedLevel3 = rewards.data?.[26]?.result as bigint | undefined;
  const qualifiedLevel4 = rewards.data?.[27]?.result as bigint | undefined;
  const superstarReserve = rewards.data?.[28]?.result as bigint | undefined;
  const pendingClub = rewards.data?.[29]?.result as bigint | undefined;
  const clubMembers = [30, 31, 32, 33, 34].map(i => rewards.data?.[i]?.result as bigint | undefined);
  const levelTeam = rewards.data?.[35]?.result as readonly bigint[] | undefined;
  // Non-Working levels count only after entering at Single-Leg Level 1 (ignores levels stored under the old rule).
  // Every member enters Non-Working on joining; it is independent of Single-Leg.
  const nonWorkingShown = nonWorking ?? 0;
  const heldRoyalty = rewards.data?.[36]?.result as bigint | undefined;
  const royaltyClaimable = rewards.data?.[37]?.result as boolean | undefined;
  const weeklyClubFunds = [44, 45, 46, 47, 48].map(i => rewards.data?.[i]?.result as bigint | undefined);
  const clubFunds = useClubFunds();
  const pendingRoyalty = pendingFiveStar === undefined && pendingClub === undefined ? undefined : (pendingFiveStar ?? 0n) + (pendingClub ?? 0n) + (heldRoyalty ?? 0n);
  useEffect(() => { if (claimReceipt.isSuccess) { void history.refetch(); void indexedHistory.refetch(); } }, [claimReceipt.isSuccess]); // eslint-disable-line react-hooks/exhaustive-deps
  void creditedIncome;
  const historyAmount = (reason: string) => history.data ? BigInt(history.data.totals[reason]?.amount ?? "0") : undefined;

  const [tab, setTab] = useState<"overview" | "earnings" | "network" | "royalty" | "ledger">("overview");
  const [openStream, setOpenStream] = useState<string>();
  const [ledgerReason, setLedgerReason] = useState<string>();
  const [copied, setCopied] = useState<"link" | "address">();
  const [networkView, setNetworkView] = useState<"working" | "nonworking" | "single" | "reentry">("working");
  const link = address ? `${location.origin}${location.pathname}?ref=${address}` : "";
  const copyText = (value: string, kind: "link" | "address") => { void navigator.clipboard.writeText(value); setCopied(kind); setTimeout(() => setCopied(undefined), 1600); };
  const share = async () => {
    if (navigator.share) { try { await navigator.share({ title: "Join me on Open Protocol", text: "Join my team on Open Protocol.", url: link }); } catch { /* dismissed */ } }
    else copyText(link, "link");
  };
  const shareText = encodeURIComponent(`Join my team on Open Protocol: ${link}`);

  const registered = Boolean(participant?.id);
  const isActive = Number(participant?.directCount ?? 0n) >= rules.activationDirects;
  const availableBalance = withdrawable === undefined ? undefined : withdrawable + teamIncome.movable;
  const fees = claimFees(availableBalance, rules);
  const joined = participant?.joinedAt ? new Date(Number(participant.joinedAt) * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—";
  const directCount = Number(participant?.directCount ?? 0n);
  const nonWorkingDirectLocked = (pendingNonWorking ?? 0n) > (pendingNonWorkingWithdrawable ?? 0n)
    ? (pendingNonWorking ?? 0n) - (pendingNonWorkingWithdrawable ?? 0n) : 0n;
  const teamCount = Number(team ?? 0n);
  const currentRank = rank ?? 0;
  const nextRank = Math.min(5, currentRank + 1);
  const topRank = currentRank >= 5;
  // Star ranks count members at a referral-tree level (contract `levelTeamCount`): level 2 = your directs' directs.
  const qualifiedAt = (level: number) => Number(levelTeam?.[level - 1] ?? 0n);
  const nextRule = rules.ranks[Math.max(2, nextRank)];
  const rankRequirement = nextRule.qualifiedLevel === 0
    ? { label: "Direct referrals", value: directCount, target: Math.max(1, nextRule.directs), detail: `${nextRule.directs} personal referrals` }
    : { label: `Level ${nextRule.qualifiedLevel} members`, value: qualifiedAt(nextRule.qualifiedLevel), target: Math.max(1, nextRule.qualifiedCount), detail: `Members ${nextRule.qualifiedLevel} levels down your referral tree, from any of your directs. Club income is claimable with ${rules.clubClaimDirects[nextRank]} directs.` };
  const topRule = rules.ranks[5];
  const rankProgress = topRank ? 100 : Math.min(100, rankRequirement.value / rankRequirement.target * 100);
  const networkName = requiredChainId === 97 ? "BSC Testnet" : "BNB Smart Chain";
  const weekEndMs = Number((currentWeek + 1n) * 7n * 24n * 60n * 60n) * 1000;
  const weekEnds = new Date(weekEndMs).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
  const capLabel = rankCapText(rules.ranks[Math.max(1, Math.min(5, currentRank))]);
  const claimBusy = claim.isPending || claimReceipt.isLoading;
  const actionError = txErrorMessage(claim.error, "Withdrawal");
  const doClaim = () => { claim.reset(); claim.writeContract({ address: protocolAddress!, abi: protocolAbi, functionName: "claim", chainId: requiredChainId }); };
  const closeSuperstarWeek = () => {
    if (!protocolAddress) return;
    closeWeek.writeContract({ address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "closeWeek", args: [previousWeek] });
  };

  if (!address || !registered) {
    return <motion.div {...fade}>
      <section className="db-empty-wrap"><div className="wrap db-empty">
        <span className="db-empty-icon">{address ? <UserRoundCheck size={26}/> : <WalletCards size={26}/>}</span>
        <h1>{address ? "Join to unlock your dashboard" : "Connect to view your dashboard"}</h1>
        <p>{address ? "This wallet isn't a member yet. Registration takes about three minutes, and your dashboard opens as soon as it's done." : "Your balance, referral link, team and rank progress all live here. Connect the wallet you registered with."}</p>
        {address ? <button className="pill" onClick={onParticipate}>Start registration <ArrowRight size={16}/></button> : <ConnectButton label="Connect wallet" accountStatus="address" chainStatus="none" showBalance={false}/>}
        <div className="db-empty-perks">
          <div><Wallet size={18}/><b>Live balance</b><span>Withdraw rewards in one click</span></div>
          <div><Share2 size={18}/><b>Referral link</b><span>Invite and track your directs</span></div>
          <div><Award size={18}/><b>Rank progress</b><span>See exactly what's next</span></div>
        </div>
      </div></section>
    </motion.div>;
  }

  const tabs = [["overview", "Overview", "Overview", LayoutGrid], ["earnings", "Earnings", "Earnings", TrendingUp], ["network", "Network", "Network", Network], ["royalty", "Royalty Income", "Royalty", Crown], ["ledger", "Income Ledger", "Ledger", WalletCards]] as const;
  const poolInfo = {
    single: { name: "Single-Leg", note: "Team size + direct referral milestones", tone: "blue", Icon: TrendingUp, level: singleLeg ?? 0, max: 10 },
    working: { name: "Working", note: "Each level fills with entries from your team", tone: "green", Icon: Layers, level: working ?? 0, max: 15 },
    nonWorking: { name: "Non-Working", note: "Global queue: first come, first served", tone: "purple", Icon: Network, level: nonWorkingShown, max: 15 },
  } as const;
  const visiblePools = teamIncome.pools;
  const nextCapRank = rankNames.findIndex((_, index) => index > currentRank && index <= 5);
  const statusLabel = (status: PoolStatus) => status === "ready" ? "Available" : status === "cap" ? "Over cap" : status === "reserve" ? "Awaiting reserve" : "Not started";
  const blockedReason = teamIncome.movable > 0n ? undefined : nonWorkingDirectLocked > 0n
    ? `${formatToken(nonWorkingDirectLocked)} USDT of Non-Working income is earned and held until you meet its level-specific direct requirement.`
    : teamIncome.waiting === 0n ? undefined
    : teamIncome.pools.some(p => p.status === "cap")
      ? `Your ${rankNames[currentRank]} cap allows ${formatToken(teamIncome.capLeft)} USDT more, and each pool is paid out in full or not at all.${nextCapRank > 0 ? ` Reach ${rankNames[nextCapRank]} to raise your cap.` : ""}`
      : "The pool reserve can't cover this yet. It refills as new members join.";
  const lockedPoolIncome = teamIncome.waiting - teamIncome.movable + nonWorkingDirectLocked;
  const availableRoyalty = royaltyClaimable ? (pendingRoyalty ?? 0n) : 0n;
  const creditedBalance = (withdrawable ?? 0n) > availableRoyalty ? (withdrawable ?? 0n) - availableRoyalty : 0n;
  const capPercent = teamIncome.unlimited ? 100 : teamIncome.cap ? Math.min(100, Number(teamIncome.settled * 10_000n / teamIncome.cap) / 100) : 0;
  const portion = (value: bigint) => teamIncome.waiting ? Number(value * 10_000n / teamIncome.waiting) / 100 : 0;
  const ring = 2 * Math.PI * 44;
  const streamRows = [
    ...incomeStreams.map(stream => ({ ...stream, amount: historyAmount(stream.reason) ?? 0n, count: history.data?.totals[stream.reason]?.count ?? 0 })),
    ...(history.data && history.data.earlier > 0n ? [{ reason: "EARLIER", name: "Earlier income", note: "Credited before the contract kept per-source totals", amount: history.data.earlier, count: 0 }] : []),
  ];
  const earnedStreams = streamRows.filter(row => row.amount > 0n).sort((a, b) => (b.amount > a.amount ? 1 : b.amount < a.amount ? -1 : 0));
  const idleStreams = streamRows.filter(row => row.amount === 0n);
  const sourceTotal = earnedStreams.reduce((sum, row) => sum + row.amount, 0n);
  const royaltyLifetime = (historyAmount("FIVE_STAR_ROYALTY") ?? 0n) + (historyAmount("STAR_CLUB_ROYALTY") ?? 0n);
  const royaltyPayments = (history.data?.totals.FIVE_STAR_ROYALTY?.count ?? 0) + (history.data?.totals.STAR_CLUB_ROYALTY?.count ?? 0);
  const royaltyActivity = history.data?.recent.filter(item => item.reason === "FIVE_STAR_ROYALTY" || item.reason === "STAR_CLUB_ROYALTY") ?? [];
  const allIncome = [
    { name: "Working Matrix direct", amount: historyAmount("DIRECT_INCOME"), Icon: Users },
    { name: "Ten-level upline", amount: historyAmount("TEN_LEVEL_UPLINE"), Icon: Layers },
    { name: "Working Pool", amount: historyAmount("WORKING_LEVEL_INCOME") === undefined ? undefined : (historyAmount("WORKING_LEVEL_INCOME") ?? 0n) + (pendingWorking ?? 0n), Icon: LayoutGrid },
    { name: "Single-Leg Pool", amount: historyAmount("SINGLE_LEG_INCOME") === undefined ? undefined : (historyAmount("SINGLE_LEG_INCOME") ?? 0n) + (pendingSingleLeg ?? 0n), Icon: TrendingUp },
    { name: "Non-Working Matrix", amount: historyAmount("NON_WORKING_MATRIX_INCOME") === undefined ? undefined : (historyAmount("NON_WORKING_MATRIX_INCOME") ?? 0n) + (pendingNonWorking ?? 0n), Icon: Network },
    { name: "Weekly Superstar", amount: historyAmount("WEEKLY_SUPERSTAR"), Icon: Award },
    { name: "Royalty Club", amount: history.data ? royaltyLifetime + (pendingRoyalty ?? 0n) : undefined, Icon: Crown },
  ] as const;
  const allIncomeTotal = history.data ? allIncome.reduce((sum, income) => sum + (income.amount ?? 0n), history.data.earlier) : undefined;
  const teamIncomeCard = <section className="ti">
    <div className="ti-hero">
      <div className="ti-headline">
        <span className="ti-eyebrow"><i/> TEAM INCOME</span>
        <b className="ti-total">{formatToken(teamIncome.waiting)}<em>USDT</em></b>
        <p>Your current Single-Leg, Working and Non-Working income, separated by pool. Eligible amounts are included in Available balance automatically.</p>
        <div className="ti-split" aria-label="Team income breakdown">
          {teamIncome.pools.map(pool => pool.amount > 0n && <i key={pool.key} className={poolInfo[pool.key].tone} style={{ width: `${portion(pool.amount)}%` }}/>)}
        </div>
        <div className="ti-legend">
          {teamIncome.pools.map(pool => <span key={pool.key}><i className={poolInfo[pool.key].tone}/>{poolInfo[pool.key].name} <b>{formatToken(pool.amount)}</b></span>)}
        </div>
      </div>
      <div className="ti-cap">
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <defs><linearGradient id="tiRing" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#179cff"/><stop offset=".6" stopColor="#32d7ff"/><stop offset="1" stopColor="#f4ba3e"/></linearGradient></defs>
          <circle cx="50" cy="50" r="44" className="track"/>
          <circle cx="50" cy="50" r="44" className="value" strokeDasharray={ring} strokeDashoffset={ring * (1 - capPercent / 100)}/>
        </svg>
        <div className="ti-cap-text"><small>Earnings cap</small><b>{teamIncome.unlimited ? "∞" : `${Math.round(capPercent)}%`}</b><span>{teamIncome.unlimited ? "No limit" : `${formatToken(teamIncome.settled)} / ${formatToken(teamIncome.cap)}`}</span></div>
        <span className="ti-rank"><Award size={12}/> {rankNames[currentRank]}</span>
      </div>
    </div>

    <div className="ti-pools">{teamIncome.pools.map(pool => { const info = poolInfo[pool.key]; const Icon = info.Icon; const shownAmount = pool.key === "nonWorking" ? pendingNonWorking ?? pool.amount : pool.amount; const directLocked = pool.key === "nonWorking" && nonWorkingDirectLocked > 0n; return <article key={pool.key} className={`ti-pool ${info.tone} ${shownAmount ? "" : "is-empty"}`}>
      <div className="ti-pool-head"><span className="ti-icon"><Icon size={16}/></span><div><b>{info.name} Pool</b><small>{info.note}</small></div></div>
      <div className="ti-amount">{formatToken(shownAmount)}<em>USDT</em></div>
      <div className="ti-level"><div><span>Level {info.level} of {info.max}</span><span className={`ti-status ${directLocked ? "cap" : pool.status}`}>{directLocked ? <Lock size={11}/> : pool.status === "ready" ? <Check size={11}/> : pool.status === "empty" ? null : <Lock size={11}/>} {directLocked ? "Directs needed" : statusLabel(pool.status)}</span></div><div className="ti-track"><i style={{ width: `${info.level / info.max * 100}%` }}/></div></div>
    </article>; })}</div>

    <div className={`ti-action ${teamIncome.movable > 0n ? "ready" : blockedReason ? "locked" : ""}`}>
      <span className="ti-action-icon">{teamIncome.movable > 0n ? <Zap size={17}/> : blockedReason ? <Lock size={17}/> : <Clock size={17}/>}</span>
      <div><b>{teamIncome.movable > 0n ? `${formatToken(teamIncome.movable)} USDT is included in Available balance` : blockedReason ? "Team income is locked for now" : "No pending team income"}</b><p>{blockedReason ?? (teamIncome.movable > 0n ? "It will be settled automatically in the same transaction when you withdraw." : "Your share (80% own, 10% U1, 10% across U2–U9) appears here as levels complete.")}</p></div>
    </div>
  </section>;

  return <motion.div {...fade}>
    <section className="db-head">
      <div className="wrap-wide">
        <div className="db-head-row">
          <div>
            <div className={`db-status ${isActive ? "" : "inactive"}`}><i/> {isActive ? "Active member" : "Inactive · refer 2 members to activate"} · {networkName}</div>
            <h1 className="db-greeting"><span className="db-greet">Welcome back,</span> <span className="db-member">Member <b>#{memberCode(participant!.id)}</b></span></h1>
            <div className="db-meta">
              <button className="db-chip mono" onClick={() => copyText(address, "address")} title="Copy wallet address">{shortAddress(address)} {copied === "address" ? <Check size={13}/> : <Copy size={13}/>}</button>
              <span className="db-chip"><Award size={13}/> {rankNames[currentRank]}</span>
              <span className="db-chip"><Calendar size={13}/> Joined {joined}</span>
            </div>
          </div>
          <a className="db-explorer" href={`${explorerUrl}/address/${address}`} target="_blank" rel="noreferrer">View on explorer <ExternalLink size={13}/></a>
        </div>
        <div className="db-tabs" role="tablist" aria-label="Dashboard sections">{tabs.map(([key, label, short, Icon]) => <button key={key} role="tab" aria-selected={tab === key} aria-label={label} className={tab === key ? "active" : ""} onClick={() => setTab(key)}><Icon size={16} aria-hidden="true"/><span className="tab-label-long">{label}</span><span className="tab-label-short" aria-hidden="true">{short}</span></button>)}</div>
      </div>
    </section>

    <section className="db-body"><div className="wrap-wide">
      {tab === "overview" && <div className="db-stack">
        {!isActive && <div className="db-alert"><span><Zap size={18}/></span><div><b>Refer {rules.activationDirects - directCount} more {rules.activationDirects - directCount === 1 ? "member" : "members"} to activate your income</b><p>Your 1st direct pays you {formatToken(rules.workingAllocation * rules.directShareBps / 10_000n)} USDT. Your {rules.upgradeDirect === 2 ? "2nd" : `#${rules.upgradeDirect}`} direct's {formatToken(rules.workingAllocation)} USDT is your auto-upgrade into Working Level 2, and every direct after that pays you again. Ten-level upline income starts at {rules.activationDirects} direct referrals.</p></div><button className="db-btn" onClick={() => copyText(link, "link")}>{copied === "link" ? "Link copied" : "Copy invite link"}</button></div>}
        <div className="db-hero-grid">
          <div className="db-balance">
            <div className="db-balance-top"><span>Available balance</span><span className="db-live"><i/> Live</span></div>
            <b className="db-balance-value">{formatToken(availableBalance)} <em>USDT</em></b>
            <p className="db-balance-sub">{availableBalance ? <>You receive <b>{formatToken(fees.net)} USDT</b> after the {pct(rules.royaltyBps + rules.developmentBps)} royalty fee.</> : "New rewards are added here automatically."}</p>
            <button className="pill db-withdraw" disabled={!availableBalance || claimBusy} onClick={doClaim}>{claim.isPending ? "Confirm in wallet…" : claimReceipt.isLoading ? "Withdrawing…" : claimReceipt.isSuccess ? "Withdrawn" : "Withdraw to wallet"} {!claimBusy && <ArrowUpRight size={16}/>}</button>
            <div className="db-balance-breakdown">
              <small>Available balance breakdown</small>
              <div><span>Direct, upline and credited rewards</span><b>{formatToken(creditedBalance)}</b></div>
              {teamIncome.pools.map(pool => <div key={pool.key}><span>{poolInfo[pool.key].name} income</span><b>{formatToken(pool.status === "ready" ? pool.amount : 0n)}</b></div>)}
              <div><span>Royalty Club income</span><b>{formatToken(availableRoyalty)}</b></div>
              {lockedPoolIncome > 0n && <button className="db-text-btn" onClick={() => setTab("earnings")}><Lock size={12}/> {formatToken(lockedPoolIncome)} USDT pool income is still locked</button>}
            </div>
            {actionError && <p className="db-error">{actionError}</p>}
          </div>

          <div className="db-card db-invite">
            <div className="db-card-head"><span className="db-icon"><Share2 size={18}/></span><div><h3>Invite & grow</h3><p>Everyone who joins with your link becomes your direct referral, permanently.</p></div></div>
            <div className="db-link"><code>{link}</code><button onClick={() => copyText(link, "link")}>{copied === "link" ? <><Check size={14}/> Copied</> : <><Copy size={14}/> Copy</>}</button></div>
            <div className="db-share">
              <button onClick={share}><Share2 size={14}/> Share</button>
              <a href={`https://wa.me/?text=${shareText}`} target="_blank" rel="noreferrer"><MessageCircle size={14}/> WhatsApp</a>
              <a href={`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent("Join my team on Open Protocol")}`} target="_blank" rel="noreferrer"><Send size={14}/> Telegram</a>
            </div>
            <div className="db-invite-foot"><div><span>Your sponsor</span><b className="mono">{participant!.sponsor === zeroAddress ? "Genesis" : shortAddress(participant!.sponsor)}</b></div><div><span>Your member ID</span><b>#{memberCode(participant!.id)}</b></div></div>
          </div>
        </div>

        <section className="db-card all-income">
          <div className="db-section-head">
            <div><small>CAPITAL &amp; EARNINGS</small><h3>All income</h3><p>Every income stream is shown separately. Pool figures include income still waiting in that pool.</p></div>
            <span className="income-verified"><ShieldCheck size={13}/> Verified on-chain</span>
          </div>
          <div className="all-income-grid">
            {allIncome.map(({ name, amount, Icon }) => <article key={name}>
              <span className="all-income-icon"><Icon size={16}/></span>
              <small>{name}</small>
              <b>{amount === undefined ? "—" : formatToken(amount)} <em>USDT</em></b>
            </article>)}
            <article className="total">
              <span className="all-income-icon"><Coins size={16}/></span>
              <small>Total lifetime income</small>
              <b>{allIncomeTotal === undefined ? "—" : formatToken(allIncomeTotal)} <em>USDT</em></b>
            </article>
          </div>
        </section>

        <div className="db-kpis">
          <article><span className="db-icon"><Award size={17}/></span><small>Current rank</small><b>{rankNames[currentRank]}</b><em>{topRank ? "Highest rank" : `${Math.round(rankProgress)}% to ${rankNames[nextRank]}`}</em><div className="kpi-bar"><i style={{ width: `${rankProgress}%` }}/></div></article>
          <article className="clickable" onClick={() => setTab("earnings")}><span className="db-icon"><Layers size={17}/></span><small>Matrix income</small><b>{formatToken(teamIncome.earned)}<i> USDT</i></b><em>Single-Leg {singleLeg ?? 0}/10 · {singleLegEntries?.toString() ?? 1} entries</em><div className="kpi-bar"><i style={{ width: `${(singleLeg ?? 0) / 10 * 100}%` }}/></div></article>
        </div>

        <div className="db-card team-levels">
          <div className="db-section-head"><div><small>Team overview</small><h3>Your team</h3></div></div>
          <div className="team-levels-body">
            <div className="team-total"><span className="db-icon"><Users size={18}/></span><small>Total team</small><b>{team === undefined ? "—" : teamCount.toLocaleString()}</b><em>{directCount.toLocaleString()} direct · {Math.max(0, teamCount - directCount).toLocaleString()} indirect</em></div>
            <div className="team-level-grid">{Array.from({ length: 4 }, (_, index) => {
              const count = levelTeam?.[index];
              const value = Number(count ?? 0n);
              const peak = Math.max(1, ...(levelTeam ?? []).slice(0, 4).map(Number));
              return <div key={index} className={value > 0 ? "has" : ""}>
                <small>Level {index + 1}</small>
                <b>{count === undefined ? "—" : value.toLocaleString()}</b>
                <span>{index === 0 ? "Directs" : `${index + 1} levels down`}</span>
                <i><em style={{ width: `${value / peak * 100}%` }}/></i>
              </div>;
            })}
            </div>
          </div>
          {levelTeam === undefined && <p className="db-foot-note">Level counts appear once the contract upgrade with per-level team tracking is live.</p>}
        </div>

        {(() => {
          const level = singleLegLine.data?.primaryLevel ?? singleLeg ?? 0;
          const done = level >= 10;
          const [nextMembers, nextDirects] = SINGLE_LEG_TABLE[Math.min(level, 9)];
          const counted = singleLegTeamProgress(singleLegLine.data, level + 1, nextMembers);
          const progress = done ? 100 : counted === undefined ? undefined : Math.min(100, counted / nextMembers * 100);
          return <div className="db-card single-leg-card">
            <div className="db-section-head"><div><small>Single-Leg pool</small><h3>Single-Leg team</h3></div><button className="db-text-btn" onClick={() => { setNetworkView("single"); setTab("network"); }}>View <ChevronRight size={14}/></button></div>
            <div className="single-leg-body">
              <div className="team-total sl"><span className="db-icon"><TrendingUp size={18}/></span><small>Single-Leg team</small><b>{slTeam === undefined ? "—" : slTeam.toLocaleString()}</b><em>Everyone who joined after you · position #{singleLegLine.data?.primary ?? "—"}</em></div>
              <div className="single-leg-stats">
                <div><small>Current level</small><b>{level} <i>/ 10</i></b></div>
                <div><small>{done ? "Next level" : `Level ${level + 1} · In progress`}</small><b>{done ? "—" : `${counted === undefined ? "—" : Math.min(counted, nextMembers).toLocaleString()} / ${nextMembers.toLocaleString()}`}</b><span>{done ? "All levels complete" : level < 2 ? "Global positions after you" : `Positions after you at Level ${level}+`}</span></div>
                <div><small>Directs required</small><b>{done ? "—" : nextDirects}</b><span>{done ? "" : directCount >= nextDirects ? "Requirement met" : `You have ${directCount}`}</span></div>
              </div>
            </div>
            <div className="single-leg-progress"><div><span>{done ? "Single-Leg Level 10 complete" : `Level ${level + 1} · Unlocked`}</span><b>{progress === undefined ? "—" : `${Math.round(progress)}%`}</b></div><i><em style={{ width: `${progress ?? 0}%` }}/></i></div>
          </div>;
        })()}

        <SponsorRegistration address={address} onSuccess={() => { void rewards.refetch(); void directReferrals.refetch(); }}/>

        <MyTeam address={address}/>

        <div className="db-two">
          <div className="db-card">
            <div className="db-section-head"><div><small>Rank progress</small><h3>{topRank ? "You've reached 5 Star" : `On your way to ${rankNames[nextRank]}`}</h3></div><b className="db-percent">{Math.round(rankProgress)}%</b></div>
            <div className="db-ranks">{rankNames.map((name, index) => <div key={name} className={index <= currentRank ? "reached" : index === nextRank && !topRank ? "next" : ""}><i>{index <= currentRank ? <Check size={11}/> : null}</i><span>{name}</span></div>)}</div>
            {!topRank && <div className="db-reqs">
              <div><div><span>{rankRequirement.label}</span><b>{Math.min(rankRequirement.value, rankRequirement.target)} / {rankRequirement.target}</b></div><div className="db-bar"><i style={{ width: `${rankProgress}%` }}/></div><small>{rankRequirement.value >= rankRequirement.target ? "Done" : `${rankRequirement.target - rankRequirement.value} more needed`}</small></div>
              <p className="db-foot-note">{rankRequirement.detail}</p>
            </div>}
            <p className="db-foot-note">{topRank ? "Your Royalty Club income keeps growing with your team." : "Both requirements must be met before the contract upgrades your rank."}</p>
          </div>

          <div className="db-card">
            <div className="db-section-head"><div><small>Earnings snapshot</small><h3>Where your rewards are</h3></div><button className="db-text-btn" onClick={() => setTab("earnings")}>Details <ChevronRight size={14}/></button></div>
            <ul className="db-rows db-snap">
              <li><span><em className="snap-icon green"><Wallet size={14}/></em>Available to withdraw</span><b>{formatToken(availableBalance)} <small>USDT</small></b></li>
              <li><span><em className="snap-icon blue"><Layers size={14}/></em>Pool income included</span><b>{formatToken(teamIncome.movable)} <small>USDT</small></b></li>
              <li><span><em className="snap-icon purple"><Award size={14}/></em>Royalty Club income</span><b>{formatToken(pendingRoyalty)} <small>USDT</small></b></li>
            </ul>
            <div className="db-placement"><span>Your team</span><b>{team === undefined ? "—" : teamCount.toLocaleString()} members</b><button className="db-text-btn" onClick={() => setTab("network")}>View network <ChevronRight size={14}/></button></div>
          </div>
        </div>

        <div className="db-lifecycle">
          <article><span className="db-icon"><Zap size={16}/></span><small>Single-Leg entries</small><b>{singleLegEntries?.toString() ?? "—"}</b><em>{singleLegReentries?.toString() ?? "0"} automatic re-entry at Level 3</em></article>
          <article><span className="db-icon"><Network size={16}/></span><small>Non-working re-entry</small><b>{nonWorkingReentries?.toString() ?? "—"}</b><em>One cycle per 30 qualified team members</em></article>
          <article><span className="db-icon"><Award size={16}/></span><small>Non-Working level</small><b>{nonWorkingShown} <i>/ 15</i></b><em>Entered on joining with your 5 USDT · global first-come-first-served queue</em></article>
          <article><span className="db-icon"><ShieldCheck size={16}/></span><small>Pool earning cap</small><b>{capLabel}</b><em>{teamIncome.unlimited ? "No pool cap at this rank" : `${formatToken(teamIncome.capLeft)} USDT capacity remaining`}</em></article>
        </div>

        <div className="db-two">
          <div className="db-card db-directs">
            <div className="db-section-head"><div><small>Direct referrals</small><h3>Your personally invited members</h3></div><span className="db-tag">{directReferrals.data?.length ?? directCount}</span></div>
            {directReferrals.isLoading && <p className="db-foot-note">Loading indexed referrals…</p>}
            {directReferrals.isError && <p className="db-warn">Couldn't read your referral list from the contract right now. Your on-chain count is {directCount}.</p>}
            {directReferrals.data?.length === 0 && <p className="db-empty-note">No direct members yet. Share your personal invitation link to begin.</p>}
            {directReferrals.data && directReferrals.data.length > 0 && <ul className="direct-list">{directReferrals.data.slice(0, 8).map(member => <li key={member.address}>
              <span><b>Member #{memberCode(member.memberId)}</b><small>{new Date(member.joinedAt).toLocaleDateString()}</small></span>
              <a className="mono" href={`${explorerUrl}/address/${member.address}`} target="_blank" rel="noreferrer">{shortAddress(member.address)} <ExternalLink size={11}/></a>
            </li>)}</ul>}
            {directReferrals.data && directReferrals.data.length > 8 && <p className="db-foot-note">Showing the first 8 of {directReferrals.data.length} direct members.</p>}
          </div>

          <div className="db-card db-weekly">
            <div className="db-section-head"><div><small>Weekly Superstar</small><h3>Current recruiting week</h3></div><span className="db-tag">Week {currentWeek.toString()}</span></div>
            <div className="weekly-score"><div><small>Your directs</small><b>{weeklyDirects?.toString() ?? "—"}</b></div><div><small>Leading score</small><b>{weeklyCompetition?.[1]?.toString() ?? "—"}</b></div></div>
            <ul className="db-rows">
              <li><span>Current leader</span><b className="mono">{!weeklyCompetition || weeklyCompetition[0] === zeroAddress ? "No leader yet" : weeklyCompetition[0].toLowerCase() === address?.toLowerCase() ? "You" : shortAddress(weeklyCompetition[0])}</b></li>
              <li><span>Accumulated $1 fund</span><b>{formatToken(superstarReserve)} USDT</b></li>
              <li><span>Minimum qualification</span><b>5 directs</b></li>
              <li><span>Week ends</span><b>{weekEnds}</b></li>
              <li><span>Status</span><b>{weeklyCompetition?.[2] ? "Closed" : "In progress"}</b></li>
            </ul>
            <p className="db-foot-note">The highest recruiter must reach at least five directs. Ties keep the earliest leader, and unclaimed weekly funds roll forward.</p>
          </div>
        </div>
      </div>}

      {tab === "earnings" && <div className="db-stack">
        <div className="db-summary">
          <div className="primary"><span className="db-sum-icon"><Wallet size={16}/></span><small>Available to withdraw</small><b>{formatToken(availableBalance)} <em>USDT</em></b><span>You receive {formatToken(fees.net)} USDT after fees</span><button className="pill" disabled={!availableBalance || claimBusy} onClick={doClaim}>{claimBusy ? "Withdrawing…" : "Withdraw"} {!claimBusy && <ArrowUpRight size={15}/>}</button></div>
          <div><span className="db-sum-icon"><Layers size={16}/></span><small>Pool income included</small><b>{formatToken(teamIncome.movable)} <em>USDT</em></b><span>{lockedPoolIncome > 0n ? `${formatToken(lockedPoolIncome)} USDT remains locked by its direct requirement, reserve or rank cap` : "Single-Leg, Working and Non-Working are added automatically"}</span></div>
          <div><span className="db-sum-icon"><TrendingUp size={16}/></span><small>Lifetime earned</small><b>{history.data ? formatToken(BigInt(history.data.lifetimeCredited)) : "—"} <em>USDT</em></b><span>{history.data ? `${formatToken(BigInt(history.data.claims.net))} USDT received in ${history.data.claims.count} ${history.data.claims.count === 1 ? "withdrawal" : "withdrawals"}` : "History service unavailable"}</span></div>
        </div>
        {actionError && <p className="db-error">{actionError}</p>}

        {teamIncomeCard}

        <div className="db-card db-sources">
          <div className="db-section-head"><div><small>Income by source</small><h3>Everything you've earned</h3></div>{history.data && <span className="db-tag">{earnedStreams.length} of {incomeStreams.length} sources active</span>}</div>
          {history.isError && <p className="db-warn">Couldn't read your income totals from the contract right now. Your balance above is still accurate.</p>}
          {history.isLoading && <div className="src-skeleton"><i/><i/><i/></div>}
          {earnedStreams.length > 0 && <ul className="src-list">{earnedStreams.map(({ reason, name, note, amount, count }) => { const Icon = streamIcon(reason); const pct = sourceTotal ? Number(amount * 1000n / sourceTotal) / 10 : 0; const open = openStream === reason; return <li key={reason} className={`src-item${open ? " open" : ""}${reason === "EARLIER" ? " static" : ""}`} onClick={() => reason !== "EARLIER" && setOpenStream(open ? undefined : reason)}>
            <span className="src-icon"><Icon size={16}/></span>
            <div className="src-main">
              <div className="src-top"><b>{name}</b><strong>{formatToken(amount)} <em>USDT</em></strong></div>
              <div className="src-bar"><i style={{ width: `${Math.max(pct, 2)}%` }}/></div>
              <div className="src-meta"><span>{note}</span><span>{count} {count === 1 ? "payment" : "payments"} · {pct.toFixed(pct < 10 ? 1 : 0)}%{reason !== "EARLIER" && <ChevronRight size={12} className="src-chevron"/>}</span></div>
              {open && <StreamEntries address={address} reason={reason} onViewAll={() => { setLedgerReason(reason); setTab("ledger"); }}/>}
            </div>
          </li>; })}</ul>}
          {history.data && idleStreams.length > 0 && <div className="src-idle"><small>Not earned yet</small><div>{idleStreams.map(({ reason, name }) => { const Icon = streamIcon(reason); return <span key={reason} title={incomeStreams.find(x => x.reason === reason)?.note}><Icon size={13}/> {name}</span>; })}</div></div>}
          {lockedPoolIncome > 0n && <p className="db-foot-note">{formatToken(lockedPoolIncome)} USDT of pool income is earned but not yet available because of its direct requirement, reserve or your rank cap.</p>}
          {!isActive && <p className="db-foot-note">Direct and ten-level upline income start once you have 2 direct referrals.{heldForUpgrade ? ` ${formatToken(heldForUpgrade)} USDT has been redirected to the pool reserve so far.` : ""}</p>}
        </div>

        <div className="db-two">
          <div className="db-card db-fee">
            <div className="db-section-head"><div><small>Withdrawals</small><h3>Where each withdrawal goes</h3></div></div>
            <div className="fee-split"><i className="you" style={{ width: pct(10_000n - rules.royaltyBps - rules.developmentBps) }}><span>{pct(10_000n - rules.royaltyBps - rules.developmentBps)}</span></i><i className="club" style={{ width: pct(rules.royaltyBps) }}><span>{pct(rules.royaltyBps)}</span></i><i className="dev" style={{ width: pct(rules.developmentBps) }}/></div>
            <ul className="fee-rows">
              <li><span><i className="you"/>You receive</span><b>{formatToken(fees.net)} USDT</b></li>
              <li><span><i className="club"/>Star clubs · {pct(rules.royaltyBps)}</span><b>{formatToken(fees.royalty)} USDT</b></li>
              <li><span><i className="dev"/>Development fund · {pct(rules.developmentBps)}</span><b>{formatToken(fees.development)} USDT</b></li>
            </ul>
            <div className="fee-total"><span>Next withdrawal</span><b>{formatToken(availableBalance)} <em>USDT</em></b></div>
            {history.data && history.data.claims.count > 0 && <p className="db-foot-note">So far you've withdrawn {formatToken(BigInt(history.data.claims.gross))} USDT and received {formatToken(BigInt(history.data.claims.net))} USDT.</p>}
          </div>
          <div className="db-card db-club">
            <div className="db-section-head"><div><small>Royalty Club income</small><h3>{currentRank >= 1 ? "You're earning club income" : "Unranked — no royalty allocation"}</h3></div><span className="club-badge"><Award size={14}/> {rankNames[currentRank]}{currentRank >= 1 ? " club" : ""}</span></div>
            <div className="club-amount"><small>Closed-week income waiting</small><b>{formatToken(pendingRoyalty)} <em>USDT</em></b><span>The open week's fund is shared when that week closes</span></div>
            {currentRank < 5 ? <div className="club-reqs">
              <div><div><span>Directs to claim 5 Star income</span><b>{Math.min(directCount, rules.clubClaimDirects[5])} / {rules.clubClaimDirects[5]}</b></div><div className="db-bar"><i style={{ width: `${Math.min(100, directCount / Math.max(1, rules.clubClaimDirects[5]) * 100)}%` }}/></div></div>
              <div><div><span>Level {topRule.qualifiedLevel} members</span><b>{Math.min(qualifiedAt(topRule.qualifiedLevel), topRule.qualifiedCount).toLocaleString()} / {topRule.qualifiedCount.toLocaleString()}</b></div><div className="db-bar"><i style={{ width: `${Math.min(100, qualifiedAt(topRule.qualifiedLevel) / Math.max(1, topRule.qualifiedCount) * 100)}%` }}/></div></div>
            </div> : <p className="db-foot-note">Your share grows with every 1,000 members in your team.</p>}
          </div>
        </div>

        {history.data && history.data.recent.length > 0 && <div className="db-card">
          <div className="db-section-head"><div><small>Recent activity</small><h3>Latest rewards</h3></div><span className="db-tag">Last {Math.min(10, history.data.recent.length)}</span></div>
          <ul className="act-list">{history.data.recent.slice(0, 10).map(item => { const Icon = streamIcon(item.reason); return <li key={`${item.txHash}-${item.reason}-${item.amount}`}>
            <span className="act-icon"><Icon size={15}/></span>
            <div><b>{incomeName(item.reason)}</b><small>Block {Number(item.blockNumber).toLocaleString()} · <span className="mono">{item.txHash.slice(0, 10)}…</span></small></div>
            <a href={`${explorerUrl}/tx/${item.txHash}`} target="_blank" rel="noreferrer">+{formatToken(BigInt(item.amount))} <em>USDT</em> <ExternalLink size={12}/></a>
          </li>; })}</ul>
        </div>}
      </div>}

      {tab === "network" && <div className="tile matrix dashboard-network db-network">
        <div className="db-seg" role="tablist" aria-label="Network system">
          {([["working", "Working Matrix", `${directCount}/2 activation`], ["nonworking", "Non-Working", `Level ${nonWorkingShown}/15`], ["single", "Single Leg", `Level ${singleLeg ?? 0}/10`], ["reentry", "Re-entry", `${singleLegReentries?.toString() ?? "0"} re-entr${singleLegReentries === 1n ? "y" : "ies"}`]] as const).map(([key, label, meta]) => <button key={key} className={networkView === key ? "active" : ""} onClick={() => setNetworkView(key)}><b>{label}</b><span>{meta}</span></button>)}
        </div>
        {networkView === "working" && <><WorkingMatrixView address={address} directCount={participant?.directCount} workingLevel={working}/><WorkingDistributionPanel directs={directCount} heldForUpgrade={heldForUpgrade} rules={rules}/></>}
        {networkView === "nonworking" && <NonWorkingTree address={address} directCount={participant?.directCount} currentLevel={nonWorking}/>}
        {networkView === "single" && <SingleLegTree address={address} directs={participant?.directCount} currentLevel={singleLeg} line={singleLegLine.data} lineLoading={singleLegLine.isLoading} lineError={singleLegLine.isError}/>}
        {networkView === "reentry" && <ReentryView address={address} line={singleLegLine.data} directs={directCount} singleLeg={singleLeg} entries={singleLegEntries} reentries={singleLegReentries}/>}
      </div>}

      {tab === "royalty" && <div className="db-stack">
        <RoyaltyWeekTimer endsAt={weekEndMs} closes={weekEnds}/>
        <div className="royalty-quick">
          <div className={currentRank === 0 ? "is-unranked" : ""}><small>Your status</small><b>{rankNames[currentRank]}</b>{currentRank === 0 && <span>No royalty allocation · {directCount}/4 directs</span>}</div>
          <div><small>Waiting for withdrawal</small><b>{formatToken(pendingRoyalty)} <em>USDT</em></b></div>
          <div><small>Lifetime received</small><b>{history.data ? formatToken(royaltyLifetime) : "—"} <em>USDT</em></b></div>
          <button className="pill" disabled={!availableBalance || claimBusy} onClick={doClaim}>{claimBusy ? "Withdrawing…" : "Withdraw"} {!claimBusy && <ArrowUpRight size={14}/>}</button>
        </div>
        {actionError && <p className="db-error">{actionError}</p>}

        {currentRank > 0 && royaltyClaimable === false && <div className="db-alert"><span><Lock size={18}/></span><div><b>Your club income is held until you have {rules.clubClaimDirects[currentRank]} direct referrals</b><p>You're in the {rankNames[currentRank]} club and keep earning its royalty ({formatToken(pendingRoyalty)} USDT so far). It becomes claimable as soon as you have {rules.clubClaimDirects[currentRank]} directs — you have {directCount}.</p></div></div>}

        <div className="db-card">
          <div className="db-section-head"><div><small>Royalty Clubs</small><h3>All five Star Club funds</h3></div><span className="db-tag">You: {rankNames[currentRank]}{isWeeklyLeader ? " · Superstar" : ""}</span></div>
          <div className="club-grid">
            {royaltyClubs.filter(club => club.rank !== null).map(club => {
            const rank = club.rank as number;
            const state = rank === currentRank ? "current" : rank < currentRank ? "reached" : "locked";
            const fund = clubFunds.data?.find(item => item.rank === rank);
            const weeklyFund = weeklyClubFunds[rank - 1];
            const totalFund = fund ? BigInt(fund.funded) : undefined;
            return <div key={club.name} className={`club-tier ${state}`}>
              <div className="club-tier-head"><span className="club-tier-icon">{rank === 5 ? <Crown size={15}/> : <Award size={15}/>}</span>{state === "current" ? <em>Your club</em> : state === "reached" ? <Check size={14}/> : null}</div>
              <b>{club.name}</b>
              <div className="club-live-stats"><div><small>Users</small><b>{clubMembers[rank - 1]?.toLocaleString() ?? "—"}</b></div><div><small>Lifetime pool</small><b>{totalFund === undefined ? "—" : formatToken(totalFund)} <em>USDT</em></b></div></div>
              <div className="club-week"><span>This week</span><b>{weeklyFund === undefined ? "—" : formatToken(weeklyFund)} <em>USDT</em></b></div>
              <small className="club-entry">{rankRequirementText(rank, rules.ranks[rank])}</small>
            </div>;
          })}</div>
          <div className={`superstar-compact${isWeeklyLeader ? " leading" : ""}`}>
            <span className="ss-compact-icon"><Trophy size={19}/></span>
            <div><small>Weekly Superstar</small><b>{formatToken(superstarReserve)} <em>USDT prize</em></b></div>
            <div><small>Your score</small><b>{weeklyDirects?.toString() ?? "—"} <em>/ {superstarMin}</em></b></div>
            <div><small>Leading score</small><b>{weeklyCompetition?.[1]?.toString() ?? "—"}</b></div>
            {isWeeklyLeader && <span className="ss-compact-badge"><Crown size={11}/> Leading</span>}
            {!previousClosed && protocolAddress && <button className="db-text-btn" disabled={closeWeekBusy || weekClosed} onClick={closeSuperstarWeek}>{closeWeekBusy ? "Closing…" : weekClosed ? "Closed" : "Close last week"}</button>}
            {previousClosed && previousWinner?.toLowerCase() === address.toLowerCase() && <button className="db-text-btn" disabled={!availableBalance || claimBusy} onClick={doClaim}>Withdraw prize</button>}
            {(closeWeekError || closeWeekReceipt.data?.status === "reverted") && <p className="db-error">{closeWeekError ?? "The week closure transaction failed."}</p>}
          </div>
        </div>

        {royaltyActivity.length > 0 && <div className="db-card">
          <div className="db-section-head"><div><small>Royalty activity</small><h3>Your latest club income</h3></div>{history.data && <span className="db-tag">{royaltyPayments} total</span>}</div>
          <ul className="act-list">{royaltyActivity.slice(0, 5).map(item => <li key={`${item.txHash}-${item.amount}`}>
            <span className="act-icon"><Crown size={15}/></span>
            <div><b>Royalty Club income</b><small>Block {Number(item.blockNumber).toLocaleString()} · <span className="mono">{item.txHash.slice(0, 10)}…</span></small></div>
            <a href={`${explorerUrl}/tx/${item.txHash}`} target="_blank" rel="noreferrer">+{formatToken(BigInt(item.amount))} <em>USDT</em> <ExternalLink size={12}/></a>
          </li>)}</ul>
        </div>}
      </div>}

      {tab === "ledger" && <IncomeLedger
        address={address}
        lifetime={history.data ? BigInt(history.data.lifetimeCredited) : undefined}
        withdrawn={history.data?.withdrawnGross}
        withdrawals={history.data?.claims.count}
        balance={availableBalance}
        lockedPool={lockedPoolIncome}
        initialReason={ledgerReason}
      />}
    </div></section>
  </motion.div>;
}

/** Every member of your team (10 sponsor levels), read from the contract, with filters and search. */
function MyTeam({ address }: { address: Address }) {
  const team = useOnchainTeam(address);
  const members = team.data ?? [];
  const reads = useReadContracts({
    allowFailure: true,
    contracts: protocolAddress ? members.flatMap(member => [
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "starRank" as const, args: [member.address] as const },
      { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "workingLevel" as const, args: [member.address] as const },
    ]) : [],
    query: { enabled: members.length > 0, refetchInterval: 30_000 },
  });
  const [level, setLevel] = useState(0);
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState(20);
  const depths = [...new Set(members.map(member => member.depth))].sort((a, b) => a - b);
  const query = search.trim().toLowerCase().replace(/^#/, "");
  const rows = members
    .map((member, index) => ({ ...member, rank: Number(reads.data?.[index * 2]?.result ?? 0), working: Number(reads.data?.[index * 2 + 1]?.result ?? 0) }))
    .filter(member => level === 0 || member.depth === level)
    .filter(member => !query || member.address.toLowerCase().includes(query) || memberCode(member.memberId) === query)
    .sort((a, b) => a.depth - b.depth || Number(BigInt(a.memberId) - BigInt(b.memberId)));
  const directs = members.filter(member => member.depth === 1).length;

  return <div className="db-card my-team">
    <div className="db-section-head"><div><small>My team</small><h3>Everyone in your team</h3></div><span className="db-tag">{members.length.toLocaleString()} members · {directs} direct</span></div>
    <div className="my-team-tools">
      <div className="my-team-levels">
        <button className={level === 0 ? "active" : ""} onClick={() => { setLevel(0); setShown(20); }}>All</button>
        {depths.map(depth => <button key={depth} className={level === depth ? "active" : ""} onClick={() => { setLevel(depth); setShown(20); }}>L{depth} <em>{members.filter(member => member.depth === depth).length}</em></button>)}
      </div>
      <input value={search} onChange={event => { setSearch(event.target.value); setShown(20); }} placeholder="Search wallet or member #" aria-label="Search team"/>
    </div>
    {team.isLoading && <div className="src-skeleton"><i/><i/><i/></div>}
    {team.isError && <p className="db-warn">Couldn't read your team from the contract right now.</p>}
    {team.data && members.length === 0 && <p className="db-empty-note">No team members yet. Share your invite link to start building your team.</p>}
    {rows.length > 0 && <div className="ledger-table-wrap"><table className="ledger-table my-team-table">
      <thead><tr><th>Member</th><th>Level</th><th>Sponsor</th><th className="num">Directs</th><th>Rank</th><th>Working</th><th>Joined</th></tr></thead>
      <tbody>{rows.slice(0, shown).map(member => <tr key={member.address}>
        <td data-label="Member"><span className="my-team-member"><b>#{memberCode(member.memberId)}</b><a className="mono" href={`${explorerUrl}/address/${member.address}`} target="_blank" rel="noreferrer">{shortAddress(member.address)} <ExternalLink size={10}/></a></span></td>
        <td data-label="Level"><span className={`my-team-depth d${Math.min(member.depth, 4)}`}>{member.depth === 1 ? "Direct" : `Level ${member.depth}`}</span></td>
        <td data-label="Sponsor" className="mono">{member.sponsor.toLowerCase() === address.toLowerCase() ? "You" : shortAddress(member.sponsor)}</td>
        <td data-label="Directs" className="num">{member.directCount}</td>
        <td data-label="Rank">{rankNames[member.rank] ?? "—"}</td>
        <td data-label="Working">{member.working > 0 ? `Level ${member.working}` : "—"}</td>
        <td data-label="Joined">{new Date(member.joinedAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</td>
      </tr>)}</tbody>
    </table></div>}
    {team.data && members.length > 0 && rows.length === 0 && <p className="db-empty-note">No members match this filter.</p>}
    {rows.length > shown && <div className="ledger-pages"><button className="db-btn" onClick={() => setShown(shown + 20)}>Show more ({(rows.length - shown).toLocaleString()} more)</button></div>}
  </div>;
}

/** Where a credit came from: the member who triggered it (linked) and a plain explanation. */
function SourceNote({ source }: { source: CreditSource | null }) {
  if (!source) return <span className="src-note">Credited to your balance</span>;
  return <span className="src-note">
    {source.member && <a className="mono" href={`${explorerUrl}/address/${source.member.address}`} target="_blank" rel="noreferrer" onClick={event => event.stopPropagation()}>#{memberCode(source.member.memberId)} · {shortAddress(source.member.address)}</a>}
    <span>{source.note}</span>
  </span>;
}

/** The latest payments of one income type, each with its source, shown under the Earnings breakdown. */
const POOL_OF_REASON: Record<string, number> = { SINGLE_LEG_INCOME: 1, WORKING_LEVEL_INCOME: 2, NON_WORKING_MATRIX_INCOME: 3 };

function StreamEntries({ address, reason, onViewAll }: { address: Address; reason: string; onViewAll: () => void }) {
  const ledger = useLedger(address, { kind: "credit", reason, page: 1 }, 10);
  const pool = POOL_OF_REASON[reason];
  const sources = usePoolSources(address, pool);
  return <div className="src-entries" onClick={event => event.stopPropagation()}>
    {pool && <div className="src-origin">
      <small>Where it came from</small>
      {sources.isLoading && <p className="db-foot-note">Loading levels…</p>}
      {sources.isError && <p className="db-warn">Level details aren't available right now.</p>}
      {sources.data && sources.data.length === 0 && <p className="db-foot-note">No pool levels recorded yet.</p>}
      {sources.data && sources.data.length > 0 && <ul>{sources.data.map(item => <li key={`${item.txHash}-${item.member?.address ?? "own"}-${item.level}`}>
        <b className={item.own ? "own" : ""}>+{formatToken(BigInt(item.share))} <em>USDT</em></b>
        <span className="src-note">
          {item.member && <a className="mono" href={`${explorerUrl}/address/${item.member.address}`} target="_blank" rel="noreferrer">{item.member.memberId ? `#${memberCode(item.member.memberId)} · ` : ""}{shortAddress(item.member.address)}</a>}
          <span>{item.note}</span>
        </span>
        <a className="src-tx" href={`${explorerUrl}/tx/${item.txHash}`} target="_blank" rel="noreferrer"><ExternalLink size={11}/></a>
      </li>)}</ul>}
      <p className="db-foot-note">These rewards are recorded as levels are reached. Backed amounts within your rank cap are included in Available balance automatically.</p>
    </div>}
    {pool && <small className="src-sub">Moved to your balance</small>}
    {ledger.isLoading && <p className="db-foot-note">Loading payments…</p>}
    {ledger.isError && <p className="db-warn">Payment details aren't available right now.</p>}
    {ledger.data && ledger.data.entries.length === 0 && <p className="db-foot-note">These were credited before per-payment history was recorded.</p>}
    {ledger.data && ledger.data.entries.length > 0 && <ul>{ledger.data.entries.map(entry => <li key={`${entry.txHash}-${entry.logIndex}`}>
      <b>+{formatToken(BigInt(entry.amount))} <em>USDT</em></b>
      <SourceNote source={entry.source}/>
      <a className="src-tx" href={`${explorerUrl}/tx/${entry.txHash}`} target="_blank" rel="noreferrer"><ExternalLink size={11}/></a>
    </li>)}</ul>}
    {ledger.data && ledger.data.total > ledger.data.entries.length && <button className="db-text-btn" onClick={onViewAll}>View all {ledger.data.total} in Income Ledger <ChevronRight size={13}/></button>}
  </div>;
}

/** Every income credit and withdrawal, newest first. Totals come from the contract; entries from its events. */
function IncomeLedger({ address, lifetime, withdrawn, withdrawals, balance, lockedPool, initialReason }: { address: Address; lifetime?: bigint; withdrawn?: bigint; withdrawals?: number; balance?: bigint; lockedPool: bigint; initialReason?: string }) {
  const [filter, setFilter] = useState<LedgerFilter>(initialReason ? { kind: "credit", reason: initialReason, page: 1 } : { kind: "all", page: 1 });
  useEffect(() => { if (initialReason) setFilter({ kind: "credit", reason: initialReason, page: 1 }); }, [initialReason]);
  const ledger = useLedger(address, filter);
  const client = usePublicClient({ chainId: requiredChainId });
  const blocks = [...new Set(ledger.data?.entries.map(entry => entry.blockNumber) ?? [])];
  const times = useQuery({
    queryKey: ["block-times", blocks.join(",")],
    enabled: Boolean(client && blocks.length),
    staleTime: Infinity,
    queryFn: async () => Object.fromEntries(await Promise.all(blocks.map(async block => [block, Number((await client!.getBlock({ blockNumber: BigInt(block) })).timestamp)] as const))),
  });
  const pages = ledger.data ? Math.max(1, Math.ceil(ledger.data.total / ledger.data.pageSize)) : 1;
  const choose = (next: Omit<LedgerFilter, "page">) => setFilter({ ...next, page: 1 });
  const when = (block: string) => times.data?.[block] ? new Date(times.data[block] * 1000).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : `Block ${Number(block).toLocaleString()}`;

  return <div className="db-stack">
    <div className="db-summary ledger-summary">
      <div className="primary"><span className="db-sum-icon"><TrendingUp size={16}/></span><small>Lifetime earned</small><b>{formatToken(lifetime)} <em>USDT</em></b><span>Every income credited to you</span></div>
      <div><span className="db-sum-icon"><ArrowUpRight size={16}/></span><small>Withdrawn</small><b>{formatToken(withdrawn)} <em>USDT</em></b><span>{withdrawals ?? 0} {withdrawals === 1 ? "withdrawal" : "withdrawals"} (gross)</span></div>
      <div><span className="db-sum-icon"><Wallet size={16}/></span><small>Available balance</small><b>{formatToken(balance)} <em>USDT</em></b><span>{lockedPool > 0n ? `${formatToken(lockedPool)} USDT pool income remains locked` : "Ready to withdraw"}</span></div>
    </div>

    <div className="db-card ledger-card">
      <div className="db-section-head"><div><small>Income ledger</small><h3>Every credit and withdrawal</h3></div>{ledger.data && <span className="db-tag">{ledger.data.total.toLocaleString()} entries</span>}</div>
      <div className="ledger-filters">
        {([["all", "All"], ["credit", "Income"], ["withdrawal", "Withdrawals"]] as const).map(([kind, label]) => <button key={kind} className={filter.kind === kind && !filter.reason ? "active" : ""} onClick={() => choose({ kind })}>{label}</button>)}
        <select value={filter.reason ?? ""} onChange={event => choose(event.target.value ? { kind: "credit", reason: event.target.value } : { kind: "all" })} aria-label="Income type">
          <option value="">All income types</option>
          {incomeStreams.map(stream => <option key={stream.reason} value={stream.reason}>{stream.name}</option>)}
        </select>
      </div>

      {ledger.isError && <p className="db-warn">The ledger service isn't reachable right now. Your totals above are read directly from the contract.</p>}
      {ledger.isLoading && <div className="src-skeleton"><i/><i/><i/></div>}
      {ledger.data && ledger.data.entries.length === 0 && <p className="db-empty-note">No entries for this filter yet.</p>}
      {ledger.data && ledger.data.entries.length > 0 && <div className="ledger-table-wrap"><table className="ledger-table">
        <thead><tr><th>Date</th><th>Type</th><th className="num">Amount</th><th>Source</th><th>Transaction</th></tr></thead>
        <tbody>{ledger.data.entries.map(entry => {
          const credit = entry.kind === "credit";
          const Icon = credit ? streamIcon(entry.reason ?? "") : ArrowUpRight;
          return <tr key={`${entry.txHash}-${entry.logIndex}`} className={entry.kind}>
            <td data-label="Date">{when(entry.blockNumber)}</td>
            <td data-label="Type"><span className="ledger-type"><i><Icon size={13}/></i>{credit ? incomeName(entry.reason ?? "") : "Withdrawal"}</span></td>
            <td data-label="Amount" className="num"><b>{credit ? "+" : "−"}{formatToken(BigInt(entry.amount))}</b> <em>USDT</em></td>
            <td data-label="Source">{credit ? <SourceNote source={entry.source}/> : `You received ${formatToken(BigInt(entry.net ?? "0"))} · clubs ${formatToken(BigInt(entry.royalty ?? "0"))} · development ${formatToken(BigInt(entry.development ?? "0"))}`}</td>
            <td data-label="Transaction"><a className="mono" href={`${explorerUrl}/tx/${entry.txHash}`} target="_blank" rel="noreferrer">{entry.txHash.slice(0, 10)}… <ExternalLink size={11}/></a></td>
          </tr>;
        })}</tbody>
      </table></div>}

      {ledger.data && pages > 1 && <div className="ledger-pages">
        <button className="db-btn" disabled={filter.page <= 1} onClick={() => setFilter({ ...filter, page: filter.page - 1 })}><ChevronLeft size={14}/> Newer</button>
        <span>Page {filter.page} of {pages}</span>
        <button className="db-btn" disabled={filter.page >= pages} onClick={() => setFilter({ ...filter, page: filter.page + 1 })}>Older <ChevronRight size={14}/></button>
      </div>}
      <p className="db-foot-note">Entries come from the contract's RewardCredited and Claimed events. Withdrawals show the gross amount; the split shows what you received and what went to the star clubs and development.</p>
    </div>
  </div>;
}

function WorkingDistributionPanel({ directs, heldForUpgrade, rules }: { directs: number; heldForUpgrade?: bigint; rules: ProtocolRules }) {
  const need = rules.activationDirects;
  const upgradeDirect = rules.upgradeDirect;
  const active = directs >= need;
  const alloc = rules.workingAllocation;
  const share = (bps: bigint) => alloc * bps / 10_000n;
  const usdt = (value: bigint) => `${formatToken(value)} USDT`;
  const [u1, u2, u3, deep] = rules.uplineBps;
  const deepCount = rules.uplineBps.length - 3;
  const directIncome = share(rules.directShareBps);
  const allocLabel = formatToken(alloc);
  const rows = [
    ["Sponsor", pct(rules.directShareBps), usdt(directIncome), `Every direct except your ${upgradeDirect === 2 ? "2nd" : `#${upgradeDirect}`}`],
    ["Sponsor's U1", pct(u1), usdt(share(u1)), "Immediate eligible upline"],
    ["Sponsor's U2", pct(u2), usdt(share(u2)), "Second eligible upline"],
    ["Sponsor's U3", pct(u3), usdt(share(u3)), "Third eligible upline"],
    [`Sponsor's U4–U${deepCount + 3}`, `${pct(deep)} each`, `${usdt(share(deep))} each`, `${deepCount} eligible upline levels`],
  ] as const;
  return <div className="progression-view">
    <div className="view-heading"><div><small>{allocLabel} USDT WORKING MATRIX</small><h4>Direct and nine-level distribution</h4></div><p>Working Level 1: your 1st direct pays you the {pct(rules.directShareBps)} sponsor share ({usdt(directIncome)}); your {upgradeDirect === 2 ? "2nd" : `#${upgradeDirect}`} direct's whole {allocLabel} USDT is your auto-upgrade into Level 2; every direct after that pays you {usdt(directIncome)} again. Upline income starts at {need} directs.</p></div>
    <div className="db-summary">
      <div className="primary"><span className="db-sum-icon"><Users size={16}/></span><small>Activation progress</small><b>{Math.min(directs, need)} / {need}</b><span>{active ? "Working Matrix income is active" : `${need - directs} more direct ${need - directs === 1 ? "referral" : "referrals"} required`}</span></div>
      <div><span className="db-sum-icon"><Coins size={16}/></span><small>Direct income</small><b>{formatToken(directIncome)} <em>USDT</em></b><span>{pct(rules.directShareBps)} from every direct after activation</span></div>
      <div><span className="db-sum-icon"><Lock size={16}/></span><small>{upgradeDirect === 2 ? "2nd" : `#${upgradeDirect}`} direct · auto-upgrade</small><b>{formatToken(heldForUpgrade)} <em>USDT</em></b><span>{allocLabel} USDT of your {upgradeDirect === 2 ? "2nd" : `#${upgradeDirect}`} direct funds your Level 2 upgrade</span></div>
    </div>
    <div className="pool-economics">
      <div className="pool-economics-head"><div><small>Per registration</small><h4>Exact {allocLabel} USDT distribution</h4></div><div className="pool-selected-summary"><span>Upline eligibility</span><b>{need} direct referrals</b></div></div>
      <div className="pool-table-wrap"><table className="pool-table"><thead><tr><th>Recipient</th><th>Share</th><th>Amount</th><th>Rule</th></tr></thead><tbody>{rows.map(([recipient, share, amount, rule]) => <tr key={recipient}><td data-label="Recipient">{recipient}</td><td data-label="Share">{share}</td><td data-label="Amount">{amount}</td><td data-label="Rule">{rule}</td></tr>)}</tbody></table></div>
    </div>
  </div>;
}

type WorkingQuote = readonly [bigint, bigint, bigint, bigint, bigint];
type SingleLegQuote = readonly [bigint, bigint, bigint, bigint, bigint, bigint];

function useLevelQuotes(kind: "working" | "nonworking") {
  const base = kind === "working" ? 15n : 5n;
  return Array.from({ length: 15 }, (_, index): WorkingQuote => {
    const level = index + 1;
    const team = BigInt(level * 2);
    const idAmount = base * (level <= 2 ? 1n : 2n ** BigInt(level - 2)) * tokenUnit;
    const nextId = level === 15 ? 0n : base * (level + 1 <= 2 ? 1n : 2n ** BigInt(level - 1)) * tokenUnit;
    const turnover = team * idAmount;
    return [team, idAmount, turnover, nextId, turnover - nextId];
  });
}

/** Working tab: the position architecture and contract-read economics. */
function WorkingMatrixView({ address, directCount, workingLevel }: { address?: Address; directCount?: bigint; workingLevel?: number }) {
  const working = useLevelQuotes("working");
  return <PoolMatrixPanel kind="working" address={address} directCount={directCount} currentLevel={workingLevel} maxLevel={15} quotes={working}/>;
}

/** Non-Working: positions fill only with team members who entered by reaching Single-Leg Level 1. */
/** Non-Working: every member enters on joining, so positions fill with your whole 10-level team. */
function NonWorkingTree({ address, directCount, currentLevel }: { address?: Address; directCount?: bigint; currentLevel?: number }) {
  const values = useLevelQuotes("nonworking");
  return <PoolMatrixPanel kind="nonworking" address={address} directCount={directCount} currentLevel={currentLevel} maxLevel={15} quotes={values}/>;
}

/** Contract `_queueTableDistribution`: 80% to the achiever, 10% to U1 and 10% across U2–U9. */
const tableIncome = (distributable?: bigint) => distributable === undefined ? undefined : distributable * 8_000n / 10_000n;
const tableUpline = (distributable?: bigint) => distributable === undefined ? undefined : distributable - distributable * 8_000n / 10_000n;
const dollars = (value?: bigint) => value === undefined ? "—" : `$${formatToken(value)}`;

const POSITION_PAGE_SIZE = 30n;

function PoolMatrixPanel({ kind, address, directCount = 0n, currentLevel = 0, maxLevel, quotes }: {
  kind: "working" | "nonworking"; address?: Address; directCount?: bigint; currentLevel?: number; maxLevel: number; quotes: (WorkingQuote | undefined)[];
}) {
  const matrixSize = (level: number) => level * 2;
  const initialLevel = Math.min(maxLevel, Math.max(1, currentLevel + 1));
  const [selectedLevel, setSelectedLevel] = useState(initialLevel);
  const [positionOffset, setPositionOffset] = useState(0n);
  useEffect(() => { setSelectedLevel(Math.min(maxLevel, Math.max(1, currentLevel + 1))); }, [currentLevel, maxLevel]);
  useEffect(() => { setPositionOffset(0n); }, [address, selectedLevel]);
  const workingLevelOne = kind === "working" && selectedLevel === 1;
  const matrixAddress = protocolAddress;
  const target = { address: matrixAddress, abi: protocolAbi, chainId: requiredChainId };
  const canRead = Boolean(protocolAddress && address);
  const fundingRule = useReadContract({ ...target, functionName: "WORKING_UPGRADE_POSITIONS", query: { enabled: Boolean(protocolAddress) && kind === "working", retry: false } });
  const fundingPositions = kind === "working" ? fundingRule.data : undefined;
  const thresholdFor = (level: number) => fundingPositions && level > 1 && level < maxLevel ? fundingPositions : matrixSize(level);
  const totalWorking = useReadContract({
    ...target, functionName: "workingPositionsFilled", args: address && kind === "working" && !workingLevelOne ? [address, selectedLevel] : undefined,
    query: { enabled: canRead && kind === "working" && !workingLevelOne, retry: false, refetchInterval: 15_000 },
  });
  const thresholdFill = useReadContract({
    ...target, functionName: "matrixFilled", args: address ? [address, selectedLevel + (kind === "nonworking" ? 16 : 0)] : undefined,
    query: { enabled: canRead && !workingLevelOne && totalWorking.data === undefined, refetchInterval: 15_000 },
  });
  const quote = quotes[selectedLevel - 1];
  const required = thresholdFor(selectedLevel);
  const withdrawalDirects = kind === "nonworking" ? Math.max(0, selectedLevel - 2) : 0;
  const fundingUpgrade = Boolean(fundingPositions && selectedLevel < maxLevel);
  const reached = currentLevel >= selectedLevel;
  const filledCount = workingLevelOne ? directCount : totalWorking.data ?? BigInt(reached ? required : thresholdFill.data ?? 0);
  const filledInLevel = filledCount >= BigInt(required) ? required : Number(filledCount);
  const fundedBeforeUpgrade = fundingUpgrade && selectedLevel > 1 && selectedLevel === currentLevel + 1 && filledInLevel === required;
  const syncUpgrade = useWriteContract();
  const syncReceipt = useWaitForTransactionReceipt({ hash: syncUpgrade.data, chainId: requiredChainId });
  const syncConfirmed = syncReceipt.data?.status === "success";
  const teamSize = BigInt(matrixSize(selectedLevel));
  const positionCount = filledCount > teamSize ? filledCount : teamSize;
  const offset = positionOffset < positionCount ? positionOffset : 0n;
  const end = offset + POSITION_PAGE_SIZE < positionCount ? offset + POSITION_PAGE_SIZE : positionCount;
  const positions = Array.from({ length: Number(end - offset) }, (_, index) => offset + BigInt(index + 1));
  const holders = useReadContract({
    ...target, functionName: "getDirectReferrals", args: address ? [address, offset, POSITION_PAGE_SIZE] : undefined,
    query: { enabled: canRead && workingLevelOne, refetchInterval: 15_000 },
  });
  const unlimited = workingLevelOne || totalWorking.data !== undefined;
  const upgradedInto = Math.min(maxLevel, currentLevel + 1);
  const levelState = (level: number) => currentLevel >= level ? (kind === "working" ? "current" : "reached")
    : level === upgradedInto ? "unlocked"
    : "locked";
  const stateLabel = { reached: "Complete", current: "In progress", unlocked: "Unlocked", locked: "Locked" } as const;
  const name = kind === "working" ? "Working" : "Non-Working";
  const title = `${name} Matrix`;

  return <div className={`pool-matrix-view ${kind}`}>
    <div className="pool-matrix-focus">
      <div className="pool-arch-head"><small>{name.toUpperCase()} MATRIX</small><h4>Position Architecture</h4></div>
      <div className="pool-level-picker" role="tablist" aria-label={`${name} levels`}>
        {Array.from({ length: maxLevel }, (_, index) => {
          const level = index + 1;
          const state = levelState(level);
          return <button key={level} role="tab" aria-selected={selectedLevel === level} className={`${state}${selectedLevel === level ? " active" : ""}`} onClick={() => setSelectedLevel(level)} title={stateLabel[state]}>
            {state === "locked" ? <Lock size={10}/> : state === "reached" ? <Check size={11}/> : state === "unlocked" ? <LockOpen size={10}/> : null}L{level}
          </button>;
        })}
      </div>
      <div className="pool-position-card">
        <span className="pool-avatar">M</span>
        <div><small>Your matrix position</small><b>{address ? shortAddress(address) : "Secure wallet access"}</b></div>
        <div className="pool-level-stepper">
          <button aria-label="Previous level" disabled={selectedLevel <= 1} onClick={() => setSelectedLevel(level => Math.max(1, level - 1))}><ChevronLeft size={15}/></button>
          <strong>Level {selectedLevel}</strong>
          <button aria-label="Next level" disabled={selectedLevel >= maxLevel} onClick={() => setSelectedLevel(level => Math.min(maxLevel, level + 1))}><ChevronRight size={15}/></button>
        </div>
      </div>
      <div className="pool-connector"/>
      <div className="pool-completion"><span>{workingLevelOne ? "Direct positions" : fundingUpgrade ? "Upgrade funding" : "Completion positions"}</span><b>{workingLevelOne ? `${filledCount.toLocaleString()} filled · Unlimited` : `${filledInLevel}/${required} ${fundingUpgrade ? `entries toward Level ${selectedLevel + 1} · ${dollars(quote?.[3])} total` : selectedLevel === maxLevel ? "toward completion" : "toward automatic advancement"}`}</b></div>
      <div className={`pool-tree${positions.length > 8 ? " dense" : ""}`} style={{ "--cols": Math.min(positions.length, 8) } as CSSProperties}>
        {positions.map((position, index) => {
          const filled = position <= filledCount;
          const holder = workingLevelOne ? holders.data?.[index] : undefined;
          return <div className={`pool-node ${filled ? "filled" : "available"}${position > teamSize ? " extra" : ""}`} key={position.toString()} title={holder ?? `Team position ${position}`}>
            <i>{filled ? <Check size={14}/> : position.toString()}</i>
            <b>{filled ? "FILLED" : "OPEN"}</b>
            <small>{holder ? <span className="mono">{shortAddress(holder)}</span> : `Position ${position}`}</small>
            {holder && <em>Direct</em>}
          </div>;
        })}
      </div>
      {positionCount > POSITION_PAGE_SIZE && <div className="pool-level-stepper" aria-label="Matrix position pages">
        <button aria-label="Previous positions" disabled={offset === 0n} onClick={() => setPositionOffset(offset - POSITION_PAGE_SIZE)}><ChevronLeft size={15}/></button>
        <span>{`${offset + 1n}–${end} of ${positionCount} positions`}</span>
        <button aria-label="Next positions" disabled={end === positionCount} onClick={() => setPositionOffset(end)}><ChevronRight size={15}/></button>
      </div>}
      {!address
        ? <p className="pool-wallet-note">Connect your wallet to view this {name.toLowerCase()} team.</p>
        : (workingLevelOne ? holders.isError : thresholdFill.isError && totalWorking.data === undefined) && <p className="pool-wallet-note">Couldn't read your matrix from the contract right now.</p>}
      <div className="pool-level-copy">
        <b>{workingLevelOne ? `${filledCount} direct ${filledCount === 1n ? "member" : "members"} · unlimited positions` : unlimited ? `${filledCount.toLocaleString()} paid ${filledCount === 1n ? "position" : "positions"} · unlimited` : `${filledInLevel} of ${required} positions filled`}</b>
        <span>{workingLevelOne ? "Your 2nd direct unlocks Level 2 · Level 1 keeps accepting directs" : reached ? kind === "working" ? `${selectedLevel < maxLevel ? "Next level unlocked" : "In progress"} · still accepting paid entries` : "Complete · level paid and upgraded" : selectedLevel === upgradedInto ? fundingUpgrade ? `${required} entries fund your next level` : `Unlocked · ${required} positions to complete` : `Locked · complete Level ${selectedLevel - 1} first`}</span>
      </div>
      <div className="pool-focus-progress"><i style={{ width: `${filledInLevel / required * 100}%` }}/></div>
      {fundedBeforeUpgrade && address && matrixAddress && <div>
        <button className="db-btn" disabled={syncUpgrade.isPending || syncReceipt.isLoading || syncConfirmed} onClick={() => syncUpgrade.writeContract({ ...target, address: matrixAddress, functionName: "syncWorkingUpgrade", args: [address] })}>{syncConfirmed ? "Upgrade recorded" : `Unlock funded Level ${selectedLevel + 1}`}</button>
        {(syncUpgrade.isError || syncReceipt.isError || syncReceipt.data?.status === "reverted") && <p className="pool-wallet-note">The unlock transaction failed. Try again.</p>}
      </div>}
      <p>{workingLevelOne
        ? <>Level 1 is unlimited and holds every direct referral card. Your 1st direct pays you; your 2nd direct's ID amount is your auto-upgrade into Level 2; every direct after that adds another card and pays you again.</>
        : kind === "nonworking"
          ? <>First come, first served across the whole platform: everyone entering Non-Working Level {selectedLevel} joins one global queue. When all {required} positions fill, you earn the level income and auto-upgrade. {withdrawalDirects === 0 ? "This level has no direct requirement for withdrawal." : `The income remains held until you have ${withdrawalDirects} personal direct${withdrawalDirects === 1 ? "" : "s"}; you currently have ${directCount.toString()}.`}</>
          : selectedLevel === maxLevel
            ? <>Every paid position immediately adds your 80% member share. Level {selectedLevel} completes at {required} paid positions.{unlimited && " New entries keep paying after completion."}</>
            : fundingUpgrade
              ? <>The first two paid entries fund your automatic upgrade. The second entry unlocks Level {selectedLevel + 1}. Every later entry at this level immediately adds your 80% member share.</>
              : <>Positions 1 and 2 fund your automatic upgrade into Level {selectedLevel + 1} once you reach {required} paid positions. Every paid position from 3 onward immediately adds your 80% member share.{unlimited && " New entries keep paying after the upgrade."}</>}</p>
    </div>

    <div className="pool-economics">
      <div className="pool-economics-head">
        <div><small>{fundingPositions ? "UPGRADE FUNDING AND ENTRY INCOME" : "ECONOMICS AT COMPLETION"}</small><h4>{title}</h4></div>
        <div className="pool-selected-summary"><span>Selected Level {selectedLevel}</span><b>{workingLevelOne ? "Unlimited positions · Level 2 unlocks at 2 directs" : `${required} ${fundingUpgrade ? "entries to fund the upgrade" : "positions to complete"}`}</b></div>
      </div>
      <div className="pool-table-wrap"><table className="pool-table"><thead><tr><th>Level</th><th>{fundingPositions ? "Upgrade positions" : "Positions to complete"}</th><th className="num">ID amount</th>{!fundingPositions && <th className="num">Turnover</th>}<th className="num">Auto upgrade</th><th className="num">{fundingPositions ? "Income per paying entry" : "Income"}</th><th className="num">{fundingPositions ? "Upline per paying entry" : "Upline"}</th>{kind === "nonworking" && <th className="num">Withdraw directs</th>}<th>Status</th></tr></thead><tbody>
        {Array.from({ length: maxLevel }, (_, index) => {
          const level = index + 1;
          const row = quotes[index];
          const rowState = levelState(level);
          const distribution = row?.[fundingPositions ? 1 : 4];
          return <tr key={level} className={`${selectedLevel === level ? "selected" : ""} ${rowState}`} onClick={() => setSelectedLevel(level)} tabIndex={0} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") setSelectedLevel(level); }}>
            <td data-label="Level"><span className="pool-td-level">Level </span>{level}</td>
            <td data-label={fundingPositions ? "Upgrade positions" : "Positions to complete"}>{kind === "working" && level === 1 ? "Unlimited (2 unlock)" : fundingPositions && level === maxLevel ? "—" : thresholdFor(level)}</td>
            <td data-label="ID amount" className="num">{dollars(row?.[1])}</td>
            {!fundingPositions && <td data-label="Turnover" className="num">{dollars(row?.[2])}</td>}
            <td data-label="Auto upgrade" className="num">{dollars(row?.[3])}</td>
            <td data-label={fundingPositions ? "Income per paying entry" : "Income"} className="num income">{dollars(tableIncome(distribution))}</td>
            <td data-label={fundingPositions ? "Upline per paying entry" : "Upline"} className="num">{dollars(tableUpline(distribution))}</td>
            {kind === "nonworking" && <td data-label="Withdraw directs" className="num">{Math.max(0, level - 2)}</td>}
            <td data-label="Status"><span className="pool-status">{kind === "working" && level === 1 ? "Unlimited" : stateLabel[rowState]}</span></td>
          </tr>;
        })}
      </tbody></table></div>
      <p className="tree-disclaimer">{fundingPositions ? "Each paying entry distributes 80% to the member and up to 20% to eligible uplines." : kind === "nonworking" ? "Income is earned at completion. Levels 1–2 have no withdrawal-direct condition; Level 3 needs 1 direct, increasing by one per level through Level 15 needing 13." : "This table shows turnover and distributions at the completion threshold. The member share is 80% of the amount available after funding the upgrade."}</p>
    </div>
  </div>;
}

/** Single-Leg re-entry: the one-time $9 re-entry at Single-Leg Level 3, for you and for each member of your team. */
function ReentryView({ address, line, directs, singleLeg, entries, reentries }: {
  address?: Address; line?: SingleLegLineData; directs: number; singleLeg?: number; entries?: bigint; reentries?: bigint;
}) {
  const levels = useSingleLegLevels();
  const freshDirects = line?.freshDirects ?? 0;
  const { members: needTeam, directs: needDirects, extra: amount } = levels[2];
  const teamQuery = useOnchainTeam(address);
  const members = teamQuery.data ?? [];
  const reads = useReadContracts({
    allowFailure: true,
    contracts: protocolAddress ? members.flatMap(member => [
        { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "singleLegReentries" as const, args: [member.address] as const },
        { address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "singleLegLevel" as const, args: [member.address] as const },
      ]) : [],
    query: { enabled: configured && members.length > 0, refetchInterval: 30_000 },
  });
  const teamValue = singleLegTeamProgress(line, 3, needTeam);
  const mine = line?.reentry ? 1 : Number(reentries ?? 0n);
  const reentered = members
    .map((member, index) => ({ ...member, reentries: Number(reads.data?.[index * 2]?.result ?? 0), level: Number(reads.data?.[index * 2 + 1]?.result ?? 0) }))
    .filter(member => member.reentries > 0);
  const teamProgress = Math.min(100, (teamValue ?? 0) / needTeam * 100);

  return <div className="progression-view reentry-view">
    <div className="view-heading"><div><small>Single-Leg re-entry</small><h4>One-time {usdt(amount)} USDT re-entry</h4></div><p>When your original position completes Level 3, {usdt(amount)} USDT of your {usdt(levels[2].income)} USDT reward funds a new position at the end of the global line. You earn the remaining {usdt(singleLegNetReward(levels[2]))} USDT. Re-entry levels count only personal directs added after that new position is created.</p></div>
    <div className="db-summary">
      <div className="primary"><span className="db-sum-icon"><Zap size={16}/></span><small>Your re-entries</small><b>{reentries === undefined && !mine ? "—" : mine}</b><span>{mine > 0 ? "Re-entry created at Single-Leg Level 3" : `Unlocks at Single-Leg Level 3 · you are at Level ${singleLeg ?? 0}`}</span></div>
      <div><span className="db-sum-icon"><Layers size={16}/></span><small>Your re-entry position</small><b>{line?.reentry ? `#${line.reentry}` : "—"}</b><span>{line?.reentry ? `Level ${line.reentryLevel} / 10 · ${line.reentryTeam.toLocaleString()} joined after it · ${freshDirects} new directs` : `${entries?.toString() ?? "1"} entry so far`}</span></div>
      <div><span className="db-sum-icon"><Users size={16}/></span><small>Team members re-entered</small><b>{teamQuery.isLoading ? "—" : reentered.length.toLocaleString()}</b><span>Across your 10-level team</span></div>
    </div>

    {line?.reentry ? <SingleLegNextLevel address={address} directValue={freshDirects} line={line} next={levels[line.reentryLevel]} reentry/>
      : mine > 0 && <p className="db-foot-note">Re-entry progress is currently unavailable.</p>}

    {mine === 0 && <div className="db-card reentry-progress">
      <div className="db-section-head"><div><small>Your progress</small><h3>Road to your re-entry</h3></div><span className="db-tag">Level {singleLeg ?? 0} / 3</span></div>
      <div className="club-reqs">
        <div><div><span>After you at Level 2+</span><b>{teamValue === undefined ? "—" : Math.min(teamValue, needTeam).toLocaleString()} / {needTeam}</b></div><div className="db-bar"><i style={{ width: `${teamProgress}%` }}/></div></div>
        <div><div><span>Direct referrals</span><b>{Math.min(directs, needDirects)} / {needDirects}</b></div><div className="db-bar"><i style={{ width: `${Math.min(100, directs / Math.max(1, needDirects) * 100)}%` }}/></div></div>
      </div>
      <p className="db-foot-note">{teamValue !== undefined && teamValue >= needTeam && directs >= needDirects ? "Requirements met. Your re-entry is recorded when the contract processes your position." : `${needTeam} positions after you must reach Single-Leg Level 2.`}</p>
    </div>}

    <div className="db-card">
      <div className="db-section-head"><div><small>Team re-entries</small><h3>Members who have re-entered</h3></div><span className="db-tag">{reentered.length} {reentered.length === 1 ? "member" : "members"}</span></div>
      {!address && <p className="db-empty-note">Connect your wallet to view your team's re-entries.</p>}
      {teamQuery.isError && <p className="db-warn">Couldn't read your team from the contract right now.</p>}
      {address && !teamQuery.isLoading && reentered.length === 0 && <p className="db-empty-note">No one in your team has re-entered yet. Members re-enter when they reach Single-Leg Level 3.</p>}
      {reentered.length > 0 && <ul className="sl-team-list">{reentered.slice(0, 50).map(member => <li key={member.address}>
        <span className="act-icon"><Zap size={15}/></span>
        <div><b className="mono">{shortAddress(member.address)}</b><small>Member #{memberCode(member.memberId)} · {member.depth === 1 ? "Direct" : `Level ${member.depth} in your team`} · Single-Leg Level {member.level}</small></div>
        <strong>{member.reentries} re-entr{member.reentries === 1 ? "y" : "ies"}</strong>
      </li>)}</ul>}
      {reentered.length > 50 && <p className="db-foot-note">Showing the first 50 of {reentered.length.toLocaleString()} members.</p>}
    </div>
  </div>;
}

/** Published Single-Leg table, used until the contract's `singleLegQuote` reads arrive. Whole USDT. */
const SINGLE_LEG_TABLE = [
  [10, 1, 6, 0, 1], [40, 2, 15, 0, 2], [35, 3, 35, 9, 3], [60, 5, 50, 0, 5], [250, 8, 150, 0, 10],
  [600, 11, 500, 0, 30], [1_000, 14, 1_500, 0, 100], [1_500, 17, 3_500, 0, 400], [2_500, 21, 10_000, 0, 1_000], [3_700, 25, 15_000, 0, 2_500],
] as const;
const usdt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });

type SingleLegLineData = NonNullable<ReturnType<typeof useSingleLegLine>["data"]>;

function singleLegTeamProgress(line: SingleLegLineData | undefined, level: number, target: number, reentry = false) {
  if (!line) return undefined;
  if (reentry) {
    if (!line.reentry) return undefined;
    if (level <= 2) return line.reentryTeam;
    if (line.reentryMetAt[level]) return target;
    return line.reentryLevel === level - 1 ? line.reentryQualifiedAfter : undefined;
  }
  if (level <= 2) return line.team;
  if (line.metAt[level]) return target;
  return line.qualifiedLevel === level - 1 ? line.qualifiedAfter : undefined;
}

function useSingleLegLevels() {
  const quotes = useReadContracts({
    allowFailure: true,
    contracts: protocolAddress ? Array.from({ length: 10 }, (_, index) => ({ address: protocolAddress, abi: protocolAbi, chainId: requiredChainId, functionName: "singleLegQuote" as const, args: [index + 1] as const })) : [],
    query: { enabled: configured, refetchInterval: 60_000, retry: 2 },
  });
  const toUsdt = (v: bigint) => Number(v) / 1e6;
  return SINGLE_LEG_TABLE.map(([members, directNeed, income, extra, upline], index) => {
    const quote = quotes.data?.[index]?.result as SingleLegQuote | undefined;
    return quote
      ? { level: index + 1, members: Number(quote[0]), directs: Number(quote[1]), income: toUsdt(quote[2]), extra: toUsdt(quote[3]), upline: toUsdt(quote[4]) }
      : { level: index + 1, members, directs: directNeed, income, extra, upline };
  });
}

type SingleLegLevel = ReturnType<typeof useSingleLegLevels>[number];

function singleLegNetReward(level: SingleLegLevel, reentry = false) {
  return level.income - (reentry ? 0 : level.extra);
}

function singleLegAllocationNote(level: SingleLegLevel, reentry = false) {
  if (reentry || level.extra === 0) return undefined;
  return `${usdt(level.extra)} USDT funds re-entry`;
}

function SingleLegNextLevel({ address, directValue, line, next, reentry = false }: {
  address?: Address; directValue: number; line?: SingleLegLineData; next?: SingleLegLevel; reentry?: boolean;
}) {
  if (!next) return <div className="sl-next sl-complete"><Award size={22}/><div><h4>All 10 levels complete</h4><p>You have unlocked every Single-Leg reward.</p></div></div>;

  // Levels 1 and 2 use the global count after your position; Level 3+ counts qualified positions.
  const usesGlobalCount = next.level <= 2;
  const countedTeam = singleLegTeamProgress(line, next.level, next.members, reentry);
  const positionLabel = reentry ? "your re-entry" : "you";
  const teamLabel = usesGlobalCount ? `Global positions after ${positionLabel}` : `After ${positionLabel} at Level ${next.level - 1}+`;
  const teamLeft = countedTeam !== undefined ? Math.max(0, next.members - countedTeam) : undefined;
  const directsLeft = Math.max(0, next.directs - directValue);
  const allocation = singleLegAllocationNote(next, reentry);
  const reward = singleLegNetReward(next, reentry);
  const todo = [
    teamLeft !== undefined && teamLeft > 0 && (usesGlobalCount
      ? `wait for ${teamLeft.toLocaleString()} more ${teamLeft === 1 ? "position" : "positions"} after ${positionLabel}`
      : `wait for ${teamLeft.toLocaleString()} more ${teamLeft === 1 ? "position" : "positions"} after ${positionLabel} to reach Single-Leg Level ${next.level - 1}`),
    directsLeft > 0 && `personally invite ${directsLeft} more ${directsLeft === 1 ? "person" : "people"}`,
  ].filter(Boolean) as string[];
  const bar = (have: number, need: number) => <div className="sl-bar"><i style={{ width: `${need ? Math.min(100, have / need * 100) : 100}%` }}/></div>;

  return <div className="sl-next">
      <div className="sl-next-head">
        <div><small>Unlocked · In progress</small><h4>Level {next.level} <em>of 10</em></h4></div>
        <div className="sl-reward"><small>Net reward</small><b>{usdt(reward)} <em>USDT</em></b></div>
      </div>
      <div className="sl-req">
        <div className={teamLeft === 0 ? "ok" : ""}><div><span><Users size={15}/> {teamLabel}</span><b>{countedTeam === undefined ? "—" : Math.min(countedTeam, next.members).toLocaleString()} / {next.members.toLocaleString()}</b></div>{bar(countedTeam ?? 0, next.members)}<small>{teamLeft === 0 ? <><Check size={12}/> Target met</> : teamLeft === undefined ? "Progress unavailable" : `${teamLeft.toLocaleString()} more needed`}</small></div>
        <div className={directsLeft === 0 ? "ok" : ""}><div><span><UserRoundCheck size={15}/> {reentry ? "New directs since re-entry" : "Direct referrals"}</span><b>{Math.min(directValue, next.directs)} / {next.directs}</b></div>{bar(directValue, next.directs)}<small>{directsLeft === 0 ? <><Check size={12}/> Target met</> : `${directsLeft} more needed`}</small></div>
      </div>
      <p className="sl-todo"><Zap size={15}/><span>{!address ? "Connect your wallet to see your progress." : teamLeft === undefined ? "Both requirements must be met to earn the reward." : todo.length ? <>To earn <b>{usdt(reward)} USDT</b>, {todo.join(" and ")}.{allocation ? ` ${allocation}.` : ""}</> : "Requirements met. The reward is recorded when the contract processes your position."}</span></p>
    </div>;
}

function SingleLegTree({ address, directs, currentLevel, line, lineLoading, lineError }: { address?: Address; directs?: bigint; currentLevel?: number; line?: SingleLegLineData; lineLoading: boolean; lineError: boolean }) {
  const levels = useSingleLegLevels();
  const teamValue = line?.team ?? 0;
  const directValue = Number(directs ?? 0n);
  const done = line?.primaryLevel ?? currentLevel ?? 0;
  const earned = levels.slice(0, done).reduce((sum, level) => sum + singleLegNetReward(level), 0);
  const remaining = levels.slice(done).reduce((sum, level) => sum + singleLegNetReward(level), 0);

  return <div className="progression-view sl">
    <div className="sl-explain">
      <div><span>1</span><b>The global line grows</b><p>Level 1 needs {levels[0].members} global positions after you. Level 2 needs {levels[1].members - levels[0].members} more, for {levels[1].members} total. From Level 3 onward, a position counts once it reaches the previous level.</p></div>
      <div><span>2</span><b>Invite people yourself</b><p>Each level also needs a few members you referred directly.</p></div>
      <div><span>3</span><b>Earn the level reward</b><p>When both targets are met, the level's reward is added to your team income automatically.</p></div>
    </div>

    <SingleLegNextLevel address={address} directValue={directValue} line={line} next={levels[done]}/>

    <div className="sl-summary">
      <div><small>Levels done</small><b>{done} / 10</b></div>
      <div><small>Your Single-Leg team</small><b>{teamValue.toLocaleString()} <em>members</em></b></div>
      <div><small>Level rewards earned</small><b>{usdt(earned)} <em>USDT</em></b></div>
      <div><small>Remaining level rewards</small><b>{usdt(remaining)} <em>USDT</em></b></div>
    </div>

    <div className="sl-team">
      <div className="sl-team-head">
        <div><small>Global line · First come, first served</small><h4>Joined after you</h4></div>
        <span>Your position #{line?.primary ?? "—"} · {teamValue.toLocaleString()} after you</span>
      </div>
      {lineLoading && <p className="db-foot-note">Loading the Single-Leg line…</p>}
      {lineError && <p className="db-warn">Couldn't read the Single-Leg line from the contract right now.</p>}
      {line && line.after.length === 0 && <p className="db-empty-note">Nobody has joined after you yet. Everyone who joins the platform after you counts, whoever referred them.</p>}
      {line && line.after.length > 0 && <ul className="sl-team-list">{line.after.map(entry => <li key={entry.position}>
        <span className="sl-team-depth">#{entry.position}</span>
        <span><b>Member #{memberCode(entry.memberId)}</b><small>{entry.reentry ? "Re-entry position" : "Joined the platform"}</small></span>
        <a className="mono" href={`${explorerUrl}/address/${entry.address}`} target="_blank" rel="noreferrer">{shortAddress(entry.address)} <ExternalLink size={11}/></a>
      </li>)}</ul>}
      {line && teamValue > line.after.length && <p className="db-foot-note">Showing the first {line.after.length} of {teamValue.toLocaleString()} positions after you.</p>}
    </div>

    <div className="sl-table" role="table" aria-label="Single-Leg levels">
      <div className="sl-row sl-th" role="row"><span>Level</span><span>Team needed</span><span>Direct referrals</span><span>Your reward</span><span>Status</span></div>
      {levels.map(l => {
        const state = l.level <= done ? "done" : l.level === done + 1 ? "next" : "locked";
        return <div className={`sl-row ${state}`} role="row" key={l.level}>
          <span className="sl-lvl"><i>{state === "done" ? <Check size={13}/> : l.level}</i><em>Level {l.level}</em></span>
          <span data-label="Team">{l.members.toLocaleString()}{l.level > 2 && <small> at Level {l.level - 1}+</small>}</span>
          <span data-label="Directs">{l.directs}</span>
          <span data-label="Reward" className="sl-amt"><span>{usdt(singleLegNetReward(l))} USDT{singleLegAllocationNote(l) && <small>{singleLegAllocationNote(l)}</small>}</span></span>
          <span className="sl-status">{state === "done" ? "Complete" : state === "next" ? "Unlocked · In progress" : "Locked"}</span>
        </div>;
      })}
    </div>

    <div className="sl-bonus"><Users size={16}/><p><b>Bonus for your sponsors.</b> Each time someone you invited (or someone they invited) unlocks a level, you also receive an upline bonus — from {usdt(levels[0].upline)} USDT at level 1 up to {usdt(levels[9].upline)} USDT at level 10. You need at least 2 direct referrals to receive it.</p></div>
    <p className="tree-disclaimer">Single-Leg rewards within your rank cap and backed by the pool reserve are included in Available balance automatically. Any locked amount is shown separately on the Earnings tab.</p>
  </div>;
}

function Mechanics() { return <motion.div {...fade}>
    <section className="page-hero"><div className="wrap center"><p className="eyebrow">Mechanics</p><h1>Facts.<br/><span className="grad">Kept apart from claims.</span></h1><p className="sub">Only rules that reconcile with the source document are executable. Everything else waits for written clarification.</p></div></section>
    <section className="band gray">
      <div className="wrap-wide bento three">{[
        ["A single $30 ticket.", "The source document defines one USDT ticket, settled on BNB Smart Chain."],
        ["Allocation to the dollar.", "$15 Working, $9 Single-Leg, $5 Non-Working, and $1 Weekly Superstar. Enforced on every ticket."],
        ["Sponsorship, written once.", "A wallet registers once, against an existing sponsor. The record never changes."],
        ["Disclosed upgrade authority.", "The UUPS proxy owner can install compatible implementations. Production governance must use a reviewed multisig and timelock."],
        ["A documented reward engine.", "Matrix income, uplines, levels, ranks, re-entry, weekly rewards and claims run under the published requirements."],
        ["Verification for anyone.", "Events, balances, recipients and accounting totals stay queryable by anyone, at any time."],
      ].map(([t, b], i) => <div className="tile" key={t}><small className="label">{String(i + 1).padStart(2, "0")}</small><h3>{t}</h3><p>{b}</p></div>)}</div>
      <div className="wrap-wide"><div className="tile tile-dark notice-tile"><h3>{requiredChainId === 97 ? "For testnet validation only." : "Mainnet does not remove risk."}</h3><p>{requiredChainId === 97 ? "This build guarantees no returns and is not ready for mainnet without written rules approval, independent security audit and legal review." : "Participation guarantees no returns. Verify the proxy, implementation, owner, treasury addresses, audit evidence and legal disclosures before using real funds."}</p></div></div>
    </section>
  </motion.div>;
}
