import { motion } from "framer-motion";
import { Activity, ArrowRight, Award, Check, ChevronRight, Crown, ExternalLink, Eye, GitBranch, Layers, Lock, Network, RefreshCw, ShieldCheck, Trophy, UserPlus, Users, Wallet, WalletCards, Zap } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { explorerUrl, protocolAddress } from "./config";
import { incomeStreams } from "./income";
import { formatToken } from "./utils/format";

const streamIcons: Record<string, LucideIcon> = {
  DIRECT_INCOME: UserPlus,
  TEN_LEVEL_UPLINE: Layers,
  MATRIX_INCOME: GitBranch,
  NONWORKING_U1: Users,
  NONWORKING_UPLINE: Network,
  REENTRY: RefreshCw,
  WEEKLY_SUPERSTAR: Trophy,
  POOL_LEVEL_INCOME: Award,
  FIVE_STAR_ROYALTY: Crown,
  STAR_CLUB_ROYALTY: Crown,
};

const split = [
  { name: "Working Matrix", value: 15, tone: "blue", note: "Direct and nine-level upline income" },
  { name: "Non-Working", value: 5, tone: "purple", note: "Non-Working level income and re-entry" },
  { name: "Single-Leg", value: 9, tone: "green", note: "Level rewards and automatic re-entry" },
  { name: "Weekly Superstar", value: 1, tone: "gold", note: "Weekly recruiter reward fund" },
];

const pillars = [
  { icon: Lock, title: "Rules that stay put", copy: "Allocations and reward logic live in public contract code, not in an admin dashboard." },
  { icon: Zap, title: "One transaction, fully settled", copy: "Your entry reaches every pool together. The whole transaction succeeds, or none of it does." },
  { icon: Eye, title: "Every number has a trail", copy: "Member activity, volume, and balances come directly from the chain and remain open to inspection." },
  { icon: WalletCards, title: "Your wallet stays yours", copy: "You approve every movement, and claimed rewards return directly to the wallet you control." },
];

const steps = [
  { icon: Wallet, title: "Bring your wallet", copy: "Connect MetaMask, Trust Wallet, SafePal, or another BSC-compatible wallet." },
  { icon: UserPlus, title: "Check your sponsor", copy: "Your invite link fills the address automatically. You confirm it before joining." },
  { icon: ShieldCheck, title: "Join on-chain", copy: "Approve the fixed entry and let the contract allocate it in the same transaction." },
  { icon: Activity, title: "Watch your network move", copy: "Follow reward credits, team activity, and claims from one live dashboard." },
];

const faqs = [
  ["What does it cost to join?", "One fixed registration of 30 USDT, paid once. On this testnet build you use free test USDT that has no monetary value."],
  ["Who holds the funds?", "No one. The contract splits each registration into its pools in the same transaction. There is no admin wallet and no manual custody."],
  ["How are earnings paid?", `Rewards are credited on-chain under ${incomeStreams.length} income reason codes. Reserve-backed matrix income is settled up to your cap, and everything is claimed to your own wallet.`],
  ["Is this ready for real money?", "No. This is a testnet validation build. The contracts need an independent audit before production use, and the protocol promises no returns."],
] as const;

const reveal = { initial: { opacity: 0, y: 18 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, margin: "-60px" }, transition: { duration: .5, ease: [.25, .1, .25, 1] } } as const;

export function Landing({ memberCount, total, ticket, onLaunch }: { memberCount?: bigint; total?: bigint; ticket?: bigint; onLaunch: () => void }) {
  const price = ticket === undefined ? "30" : formatToken(ticket);
  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

  return <div className="lp">
    <header className="lp-nav">
      <div className="lp-nav-inner">
        <button className="wordmark" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })} aria-label="Open Protocol"><img className="brand-logo" src="/brand/logo-mark-192.png" alt="" width={44} height={44}/><span className="brand-copy"><b>Open Protocol</b><small>On-chain membership network</small></span></button>
        <nav>{[["earnings", "Earnings"], ["how", "How it works"], ["trust", "Trust"], ["faq", "FAQ"]].map(([id, label]) => <button key={id} onClick={() => jump(id)}>{label}</button>)}</nav>
        <button className="pill lp-launch" onClick={onLaunch}>Launch app <ArrowRight size={16}/></button>
      </div>
    </header>

    <section className="lp-hero">
      <div className="wrap-wide lp-hero-grid">
        <motion.div className="lp-hero-copy" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .6 }}>
          <div className="environment-badge"><i/> Live on BNB Smart Chain testnet</div>
          <h1>Join once. Track every reward on&#8209;chain</h1>
          <p className="lp-lede">A {price} USDT membership opens the network. The contract routes every allocation, records every reward, and leaves control of the funds with members.</p>
          <div className="lp-actions">
            <button className="pill" onClick={onLaunch}>Explore Open Protocol <ArrowRight size={16}/></button>
            <button className="home-ghost" onClick={() => jump("earnings")}>See how rewards work <ChevronRight size={15}/></button>
          </div>
          <div className="hero-trust"><span><Check size={13}/> {price} USDT one-time entry</span><span><Check size={13}/> Non-custodial</span><span><Check size={13}/> Open-source contract</span></div>
        </motion.div>

        <motion.div className="lp-ticket" initial={{ opacity: 0, scale: .96 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: .7, delay: .1 }}>
          <div className="lp-ticket-head"><span>Membership allocation</span><small>BEP-20 · USDT</small></div>
          <div className="lp-ticket-price"><b>{price}</b><em>USDT</em></div>
          <div className="lp-ticket-bar">{split.map(s => <i key={s.name} className={s.tone} style={{ flex: s.value }}/>)}</div>
          <ul>{split.map(s => <li key={s.name}><span><i className={s.tone}/>{s.name}</span><b>{s.value}.00</b></li>)}</ul>
          <p><ShieldCheck size={14}/> Split atomically by the contract</p>
        </motion.div>
      </div>
    </section>

    <section className="lp-stats">
      <div className="wrap-wide lp-stats-grid">
        <div><b>{memberCount?.toLocaleString() ?? "—"}</b><small>Registered members</small></div>
        <div><b>{total === undefined ? "—" : formatToken(total)}</b><small>USDT processed</small></div>
        <div><b>{incomeStreams.length}</b><small>Income streams</small></div>
        <div><b>0</b><small>Admin keys over funds</small></div>
      </div>
    </section>

    <section className="lp-section" id="earnings">
      <div className="wrap-wide">
        <motion.div className="lp-head" {...reveal}><small>Reward streams</small><h2>{incomeStreams.length} ways your activity can be rewarded</h2><p>Every credit arrives with its own contract reason, so you can see what triggered it and where it came from.</p></motion.div>
        <div className="lp-streams">{incomeStreams.map((s, i) => {
          const Icon = streamIcons[s.reason] ?? Award;
          return <motion.article key={s.reason} {...reveal} transition={{ ...reveal.transition, delay: (i % 3) * .06 }}>
            <div className="lp-stream-top"><span><Icon size={19}/></span><small>{String(i + 1).padStart(2, "0")}</small></div>
            <h3>{s.name}</h3><p>{s.note}</p>
          </motion.article>;
        })}</div>
        <p className="lp-footnote">Single-Leg and Non-Working Matrix rewards settle from their respective reserves up to your rank cap.</p>
      </div>
    </section>

    <section className="lp-section lp-alt" id="how">
      <div className="wrap-wide">
        <motion.div className="lp-head" {...reveal}><small>How it works</small><h2>From wallet to member in four clear steps</h2><p>No forms or hidden handoffs. Confirm the essentials, approve the transaction, and follow the result on-chain.</p></motion.div>
        <ol className="lp-steps">{steps.map(({ icon: Icon, title, copy }, i) => <motion.li key={title} {...reveal} transition={{ ...reveal.transition, delay: i * .07 }}>
          <div className="lp-step-num">{i + 1}</div><span><Icon size={18}/></span><h3>{title}</h3><p>{copy}</p>
        </motion.li>)}</ol>
      </div>
    </section>

    <section className="lp-section" id="trust">
      <div className="wrap-wide lp-trust">
        <motion.div className="lp-head left" {...reveal}><small>Proof, not promises</small><h2>Don’t take our word for it</h2><p>Read the contract. Follow the transactions. Check the balances and membership records directly on BNB Smart Chain.</p>
          {protocolAddress && <a className="home-ghost" href={`${explorerUrl}/address/${protocolAddress}`} target="_blank" rel="noreferrer">View the contract <ExternalLink size={14}/></a>}
        </motion.div>
        <div className="lp-pillars">{pillars.map(({ icon: Icon, title, copy }) => <motion.article key={title} {...reveal}><span><Icon size={20}/></span><h3>{title}</h3><p>{copy}</p></motion.article>)}</div>
      </div>
    </section>

    <section className="lp-section lp-alt" id="faq">
      <div className="wrap">
        <motion.div className="lp-head" {...reveal}><small>FAQ</small><h2>The details that matter</h2></motion.div>
        <div className="home-faq">{faqs.map(([q, a]) => <details key={q}><summary>{q}<ChevronRight size={16}/></summary><p>{a}</p></details>)}</div>
      </div>
    </section>

    <section className="lp-cta">
      <motion.div className="wrap lp-cta-card" {...reveal}>
        <h2>See the network in motion</h2>
        <p>Connect a wallet, use free test USDT, and experience the complete membership flow without risking real funds.</p>
        <button className="pill" onClick={onLaunch}>Try it on testnet <ArrowRight size={16}/></button>
      </motion.div>
    </section>

    <footer>
      <div className="wrap">
        <p>Testnet validation build. Test USDT has no monetary value. The protocol promises no returns and requires an independent audit before production use.</p>
        <div className="footer-row"><span className="footer-brand"><img src="/brand/logo-full.png" alt="Open Protocol" width={150} height={96}/></span><span>Immutable core</span><span>BNB Smart Chain</span><span>USDT, BEP-20</span></div>
      </div>
    </footer>
  </div>;
}
