import Link from "next/link";
import { fmtPct, fmtUsd, solanaMarketMovers, type Mover } from "@whymoved/core";
import { ExplainButton, ExplainForm } from "@/components/ExplainForm";
import { MyHoldings } from "@/components/MyHoldings";
import { services } from "@/lib/server";
import { VERDICT } from "@/lib/labels";
import { botUsername } from "@/lib/telegram";

export const dynamic = "force-dynamic";


const clean = (s: string) => s.replace(/\s*\[F\d+\]/g, "");
const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (m < 60) return `${Math.max(m, 1)}m ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)}h ago`;
  return `${Math.round(m / 1440)}d ago`;
};

export default async function Home() {
  const { cg, store } = services();
  const notes = store.recentNotes(12);
  const [movers, bot] = await Promise.all([solanaMarketMovers(cg, { limit: 6 }).catch((): Mover[] => []), botUsername()]);

  return (
    <main>
      <section className="hero">
        <div>
          <div className="label">Solana · AI agent · CoinGecko data</div>
          <h1>
            Your token moved.
            <br />
            <span className="grad">Here&apos;s why.</span>
          </h1>
          <p className="lead">Type a Solana token. Get a short, plain answer where every number links to the CoinGecko data behind it, with proof on Solana.</p>
          <div className="search">
            <ExplainForm examples={["BONK", "JUP", "WIF", "RAY"]} />
          </div>
        </div>
        <div className="hero-art">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.svg" alt="" />
        </div>
      </section>

      <div className="stats">
        <div>
          <b>~12</b>
          <span>CoinGecko calls per answer</span>
        </div>
        <div>
          <b>100%</b>
          <span>of figures cited and checked</span>
        </div>
        <div>
          <b>~2 s</b>
          <span>to investigate a move</span>
        </div>
        <div>
          <b>0.000005</b>
          <span>SOL to record an answer on Solana</span>
        </div>
      </div>

      {movers.length > 0 && (
        <section className="section">
          <div className="section-head">
            <span className="label">Live movers</span>
            <h2>Moving right now</h2>
            <span className="sub">Solana tokens past ±10% in 24h, from CoinGecko</span>
          </div>
          <ul className="movers">
            {movers.map((m) => (
              <li key={m.coinId ?? m.solanaAddress} className={`mover ${m.change24hPct >= 0 ? "is-up" : "is-down"}`}>
                <span className="sym">{m.symbol}</span>
                <span className={`chg ${m.change24hPct >= 0 ? "up" : "down"}`}>{fmtPct(m.change24hPct)}</span>
                <span className="vol">{fmtUsd(m.volume24hUsd ?? 0)} volume</span>
                <ExplainButton q={m.coinId ?? m.solanaAddress!} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="section grid two">
        <div>
          <div className="section-head">
            <span className="label">Feed</span>
            <h2>Latest answers</h2>
          </div>
          {notes.length === 0 ? (
            <p className="muted">No answers yet. Pick a mover above.</p>
          ) : (
            <ul className="feed">
              {notes.map((n) => {
                const move = n.analysis.move24hPct ?? 0;
                const dir = move >= 0 ? "is-up" : "is-down";
                return (
                  <li key={n.id}>
                    <Link href={`/note/${n.id}`} className="card">
                      <span className={`avatar ${dir}${n.target.symbol.length > 3 ? " long" : ""}`}>{n.target.symbol.slice(0, 5)}</span>
                      <span>
                        <span className="head">{clean(n.body.headline)}</span>
                        <span className="meta">
                          <span className={`tag ${n.analysis.verdict}`}>{VERDICT[n.analysis.verdict] ?? n.analysis.verdict}</span> · {ago(n.createdAt)}
                          {n.anchor ? " · ⛓ on Solana" : ""}
                        </span>
                      </span>
                      <span className={`chg ${move >= 0 ? "up" : "down"}`}>{fmtPct(move)}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div>
          <div className="section-head">
            <span className="label">Connect</span>
            <h2>Your wallet</h2>
          </div>
          <div className="panel">
            <MyHoldings />
          </div>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <span className="label">How it works</span>
          <h2>From a move to a proven answer</h2>
        </div>
        <div className="steps">
          <div className="step">
            <b>Gathers the evidence</b>
            <p>About ten CoinGecko calls: price and volume, SOL and BTC, its sector, news, exchanges, Solana pools and big trades.</p>
          </div>
          <div className="step">
            <b>Finds the driver</b>
            <p>Code weighs the signals and picks the most likely cause, or says plainly that nothing in the data explains it.</p>
          </div>
          <div className="step">
            <b>Writes, checks, proves</b>
            <p>Every figure is cited and checked against the data. The note&apos;s fingerprint is recorded on Solana.</p>
          </div>
        </div>
      </section>

      {bot && (
        <section className="section">
          <div className="cta">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.svg" alt="" />
            <div className="txt">
              <b>Get alerts in Telegram</b>
              <p>
                Ask <code>/why BONK</code> or send <code>/watch</code> with your wallet. Same answers, same feed as this site.
              </p>
            </div>
            <a className="btn" href={`https://t.me/${bot}`} target="_blank" rel="noreferrer">
              Open @{bot}
            </a>
          </div>
        </section>
      )}
    </main>
  );
}
