import Link from "next/link";
import { notFound } from "next/navigation";
import { fmtFact, fmtPct, usedIds } from "@whymoved/core";
import { Cited } from "@/components/Cited";
import { OpenOnHash } from "@/components/OpenOnHash";
import { VerifyButton } from "@/components/VerifyButton";
import { VERDICT } from "@/lib/labels";
import { services } from "@/lib/server";
import { botUsername } from "@/lib/telegram";

export const dynamic = "force-dynamic";

export default async function NotePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const note = services().store.getNote(id);
  if (!note) notFound();

  const bot = await botUsername();
  const used = usedIds(note);
  const move = note.analysis.move24hPct;
  const dir = (move ?? 0) >= 0 ? "is-up" : "is-down";
  const sourceLabel = new Map(note.sources.map((s) => [s.id, s.label]));

  return (
    <main>
      <OpenOnHash />
      <Link href="/" className="back">
        ← All answers
      </Link>

      <article className="note-hero">
        <div className="note-top">
          <span className={`avatar ${dir}${note.target.symbol.length > 3 ? " long" : ""}`}>{note.target.symbol.slice(0, 5)}</span>
          <div>
            <div className="name">
              {note.target.name} <span className="muted">{note.target.symbol}</span>
            </div>
            <div className="when">{new Date(note.createdAt).toUTCString().replace(" GMT", " UTC")}</div>
          </div>
          {move !== undefined && (
            <div className={`bigmove ${move >= 0 ? "up" : "down"}`}>
              {fmtPct(move)}
              <small>last 24h</small>
            </div>
          )}
        </div>

        <h1>
          <Cited text={note.body.headline} />
        </h1>
        <p className="note-summary">
          <Cited text={note.body.summary} />
        </p>
        <ul className="bullets">
          {note.body.bullets.map((b, i) => (
            <li key={i}>
              <Cited text={b.text} />
            </li>
          ))}
        </ul>
        {note.body.caveats.length > 0 && (
          <ul className="caveats">
            <li className="caveats-title">Keep in mind</li>
            {note.body.caveats.map((c, i) => (
              <li key={i}>
                <Cited text={c} />
              </li>
            ))}
          </ul>
        )}

        <div className="tags">
          <span className={`tag ${note.analysis.verdict}`}>{VERDICT[note.analysis.verdict] ?? note.analysis.verdict}</span>
          <span className="tag">{note.analysis.confidence} confidence</span>
          {note.analysis.venue && <span className="tag">traded on {note.analysis.venue === "cex" ? "centralized exchanges" : note.analysis.venue === "solana_dex" ? "Solana DEXes" : "both"}</span>}
          <span className="tag">written by {note.writer === "claude" ? "Claude" : "template"}</span>
          {note.anchor && <span className="tag onchain">⛓ recorded on Solana</span>}
        </div>

        <div className="note-actions">
          {bot && (
            <a className="btn" href={`https://t.me/${bot}?start=note_${note.id}`} target="_blank" rel="noreferrer">
              Open in Telegram
            </a>
          )}
          {note.anchor && (
            <a href={note.anchor.explorerUrl} target="_blank" rel="noreferrer">
              View on Solana Explorer ↗
            </a>
          )}
        </div>
      </article>

      <details className="more">
        <summary>
          <span>
            Proof on Solana
            <span className="muted">{note.anchor ? `recorded on ${note.anchor.cluster}` : "fingerprint only"}</span>
          </span>
        </summary>
        <div className="inner">
          <p className="muted" style={{ marginTop: 0, fontSize: 14 }}>
            The note, its facts and sources are hashed. {note.anchor ? "That hash was written to Solana with the Memo program." : ""} Verify recomputes it to prove nothing was edited.
          </p>
          <div className="proof">
            <span className="hash mono">sha256 {note.hash}</span>
            <VerifyButton id={note.id} />
          </div>
        </div>
      </details>

      <details className="more">
        <summary>
          <span>
            Every fact behind this answer<span className="muted">{note.facts.length} facts · {note.sources.length} CoinGecko calls</span>
          </span>
        </summary>
        <div className="inner">
          <table className="facts">
            <thead>
              <tr>
                <th>id</th>
                <th>fact</th>
                <th>value</th>
                <th>source</th>
              </tr>
            </thead>
            <tbody>
              {note.facts.map((f) => {
                const value = fmtFact(f);
                const isUrl = typeof f.value === "string" && /^https?:\/\//.test(f.value);
                return (
                  <tr key={f.id} id={f.id} className={used.has(f.id) ? "used" : undefined}>
                    <td className="mono">{f.id}</td>
                    <td>{f.label}</td>
                    <td>{isUrl ? <a href={value} target="_blank" rel="noreferrer">link ↗</a> : value}</td>
                    <td>
                      <a href={`#${f.sourceId}`} className="mono" title={sourceLabel.get(f.sourceId)}>
                        {f.sourceId}
                      </a>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>

      <details className="more">
        <summary>
          <span>
            Sources<span className="muted">CoinGecko endpoints, pages and docs</span>
          </span>
        </summary>
        <div className="inner">
          <table className="facts">
            <tbody>
              {note.sources.map((s) => (
                <tr key={s.id} id={s.id}>
                  <td className="mono">{s.id}</td>
                  <td>
                    {s.label}
                    <div className="mono muted" style={{ fontSize: 12, wordBreak: "break-all" }}>
                      {s.endpoint}
                    </div>
                  </td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    {s.webUrl && (
                      <a href={s.webUrl} target="_blank" rel="noreferrer">
                        page ↗
                      </a>
                    )}{" "}
                    {s.docsUrl && (
                      <a href={s.docsUrl} target="_blank" rel="noreferrer">
                        docs ↗
                      </a>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {note.gaps.length > 0 && (
            <>
              <p style={{ fontWeight: 600, marginBottom: 4 }}>Data gaps</p>
              <ul className="muted" style={{ fontSize: 14, marginTop: 0 }}>
                {note.gaps.map((g, i) => (
                  <li key={i}>{g}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      </details>
    </main>
  );
}
