import Link from "next/link";
import { fmtPct } from "@whymoved/core";
import { ExplainForm } from "@/components/ExplainForm";
import { MyHoldings } from "@/components/MyHoldings";
import { services } from "@/lib/server";

export const dynamic = "force-dynamic";

const VERDICT: Record<string, string> = {
  market: "market-wide",
  sector: "sector move",
  catalyst: "news",
  onchain: "onchain flows",
  unclear: "unclear",
  quiet: "no real move",
};

export default function Home() {
  const notes = services().store.recentNotes(25);
  return (
    <main className="grid" style={{ gap: 20 }}>
      <section className="panel">
        <h1>Why did it move?</h1>
        <p className="lead">
          Give it a Solana token. WhyMoved checks the market, its sector, CoinGecko Insights and news, Solana DEX pools and large trades,
          then writes a short note where every figure links to the data behind it.
        </p>
        <ExplainForm />
      </section>

      <div className="grid two">
        <section className="panel">
          <h2>Recent notes</h2>
          {notes.length === 0 ? (
            <p className="muted">No notes yet. Explain a token above, or run the worker to fill this feed.</p>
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
