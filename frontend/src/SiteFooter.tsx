import { Coins, Link2, ShieldAlert, ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";
import { chainId } from "./config";

const facts = [
  { Icon: ShieldCheck, title: "Verifiable core", detail: "Public rules · disclosed upgrades" },
  { Icon: Link2, title: "BNB Smart Chain", detail: "Every action settled on-chain" },
  { Icon: Coins, title: "USDT · BEP-20", detail: "One stablecoin for entry and rewards" },
];

export function SiteFooter({ note }: { note: ReactNode }) {
  return <footer className="site-footer">
    <div className="wrap sf-inner">
      <div className="sf-top">
        <div className="sf-brand">
          <img src="/brand/logo-full.png" alt="Open Protocol" width={168} height={108}/>
          <p>Community participation on BNB Smart Chain, written in code and verifiable by anyone.</p>
        </div>
        <ul className="sf-facts">
          {facts.map(({ Icon, title, detail }) => <li key={title}>
            <span className="sf-fact-icon"><Icon size={17} aria-hidden="true"/></span>
            <div><b>{title}</b><small>{detail}</small></div>
          </li>)}
        </ul>
      </div>
      <div className="sf-notice" role="note">
        <ShieldAlert size={18} aria-hidden="true"/>
        <p>{note}</p>
      </div>
      <div className="sf-bottom">
        <span>© {new Date().getFullYear()} Open Protocol</span>
        <span className="sf-badge"><i aria-hidden="true"/> {chainId === 97 ? "Testnet build" : "BSC mainnet"}</span>
      </div>
    </div>
  </footer>;
}
