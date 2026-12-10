"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { useEffect, useState } from "react";
import { ExplainButton } from "./ExplainForm";

interface Mover {
  coinId?: string;
  solanaAddress?: string;
  symbol: string;
  change24hPct: number;
  heldUsd?: number;
}

const usd = (v = 0) => v.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: v < 100 ? 2 : 0 });
const pct = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(1)}%`;

/** Reads the connected wallet's public key only; nothing is signed. */
export function MyHoldings() {
  const { publicKey } = useWallet();
  const [state, setState] = useState<{ loading: boolean; error?: string; data?: { movers: Mover[]; holdings: number; totalUsd?: number; threshold: number } }>({ loading: false });
  const address = publicKey?.toBase58();

  useEffect(() => {
    if (!address) return;
    setState({ loading: true });
    fetch(`/api/wallet/${address}`)
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error ?? `HTTP ${r.status}`);
        setState({ loading: false, data: d });
      })
      .catch((e: Error) => setState({ loading: false, error: e.message }));
  }, [address]);

  if (!address) {
    return <p className="muted">Connect a Solana wallet to see which of your tokens moved and why. WhyMoved only reads your public address.</p>;
  }
  if (state.loading) return <p className="muted">Reading your Solana holdings…</p>;
  if (state.error) return <p className="error">{state.error}</p>;
  const d = state.data;
  if (!d) return null;

  return (
    <div>
      <p className="muted" style={{ marginTop: 0 }}>
        {d.holdings} tokens worth {usd(d.totalUsd)}. {d.movers.length ? `${d.movers.length} moved more than ${d.threshold}% in 24h:` : `None moved more than ${d.threshold}% in 24h.`}
      </p>
      {d.movers.map((m) => (
        <div className="holding" key={m.coinId ?? m.solanaAddress}>
          <span>
            <b>{m.symbol}</b> <span className={m.change24hPct >= 0 ? "up" : "down"}>{pct(m.change24hPct)}</span>{" "}
            <span className="muted">held {usd(m.heldUsd)}</span>
          </span>
          <ExplainButton q={m.coinId ?? m.solanaAddress!} />
        </div>
      ))}
    </div>
  );
}
