import Link from "next/link";
import { fmtPct, fmtUsd, solanaMarketMovers, type Mover } from "@whymoved/core";
import { ExplainButton, ExplainForm } from "@/components/ExplainForm";
import { MyHoldings } from "@/components/MyHoldings";
import { services } from "@/lib/server";
import { botUsername } from "@/lib/telegram";

export const dynamic = "force-dynamic";

const VERDICT: Record<string, string> = {
  market: "market-wide",
  sector: "sector move",
  catalyst: "news",
  onchain: "onchain flows",
  unclear: "unclear",
  quiet: "no real move",
};

export default async function Home() {
  const { cg, store } = services();
  const notes = store.recentNotes(25);
  const [movers, bot] = await Promise.all([
    solanaMarketMovers(cg, { limit: 6 }).catch((): Mover[] => []),
    botUsername(),
  ]);
  return (
    <main className="grid" style={{ gap: 20 }}>
      <section className="panel">
        <h1>Why did it move?</h1>
        <p className="lead">
          Give it a Solana token. WhyMoved checks the market, its sector, CoinGecko Insights and news, Solana DEX pools and large trades,
          then writes a short note where every figure links to the data behind it.
        </p>
        <ExplainForm />
        {bot && (
          <p className="muted" style={{ marginTop: 12, fontSize: 14 }}>
            Also on Telegram:{" "}
            <a href={`https://t.me/${bot}`} target="_blank" rel="noreferrer">
              @{bot}
            </a>{" "}
            answers <code>/why BONK</code> and alerts you when a token in your wallet moves. Its notes land in this same feed.
          </p>
        )}
      </section>

      {movers.length > 0 && (
        <section className="panel">
          <h2>Moving now on Solana</h2>
          <p className="muted" style={{ marginTop: -4, fontSize: 13 }}>
            Solana-ecosystem tokens past ±10% in 24h with real volume, from CoinGecko.
          </p>
          <ul className="movers">
            {movers.map((m) => (
              <li key={m.coinId ?? m.solanaAddress}>
                <span>
                  <b>{m.symbol}</b> <span className={m.change24hPct >= 0 ? "up" : "down"}>{fmtPct(m.change24hPct)}</span>
                  <span className="meta"> · vol {fmtUsd(m.volume24hUsd ?? 0)}</span>
                </span>
                <ExplainButton q={m.coinId ?? m.solanaAddress!} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid two">
        <section className="panel">
          <h2>Recent notes</h2>
          {notes.length === 0 ? (
            <p className="muted">No notes yet. Pick a mover above or explain any token.</p>
          ) : (
            <ul className="feed">
              {notes.map((n) => {
                const move = n.analysis.move24hPct;
                return (
                  <li key={n.id}>
                    <Link href={`/note/${n.id}`}>
                      <b>{n.target.symbol}</b>{" "}
                      {move !== undefined && <span className={move >= 0 ? "up" : "down"}>{fmtPct(move)}</span>}{" "}
                      <span className="pill">{VERDICT[n.analysis.verdict] ?? n.analysis.verdict}</span>
                    </Link>
                    <div className="meta">
                      {n.body.headline.replace(/\s*\[F\d+\]/g, "")} · {new Date(n.createdAt).toUTCString().slice(5, 22)} UTC
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="panel">
          <h2>Your wallet</h2>
          <MyHoldings />
        </section>
      </div>
    </main>
  );
}
