import { notFound } from "next/navigation";
import { fmtFact, fmtPct, usedIds } from "@whymoved/core";
import { Cited } from "@/components/Cited";
import { VerifyButton } from "@/components/VerifyButton";
import { services } from "@/lib/server";
import { botUsername } from "@/lib/telegram";

export const dynamic = "force-dynamic";

export default async function NotePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const note = services().store.getNote(id);
  if (!note) notFound();

  const bot = await botUsername();
  const used = usedIds(note);
  const sources = new Map(note.sources.map((s) => [s.id, s]));
  const move = note.analysis.move24hPct;

  return (
    <main className="grid" style={{ gap: 20 }}>
      <article className="panel">
        <div className="muted" style={{ fontSize: 13, marginBottom: 6 }}>
          {note.target.name} ({note.target.symbol}) ·{" "}
          {move !== undefined && <span className={move >= 0 ? "up" : "down"}>{fmtPct(move)} 24h</span>} ·{" "}
          {new Date(note.createdAt).toUTCString()}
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
            {note.body.caveats.map((c, i) => (
              <li key={i}>
                <Cited text={c} />
              </li>
            ))}
          </ul>
        )}
        <p style={{ marginTop: 16 }}>
          <span className="pill verdict">verdict: {note.analysis.verdict}</span>{" "}
          <span className="pill">confidence: {note.analysis.confidence}</span>{" "}
          {note.analysis.venue && <span className="pill">volume venue: {note.analysis.venue.replace("_", " ")}</span>}{" "}
          <span className="pill">written by {note.writer === "claude" ? `Claude (${note.writerModel ?? "model"})` : "template"}</span>
        </p>
        {bot && (
          <p style={{ marginTop: 12, fontSize: 14 }}>
            <a href={`https://t.me/${bot}?start=note_${note.id}`} target="_blank" rel="noreferrer">
              Open in Telegram
            </a>
            <span className="muted"> · send <code>/watch &lt;wallet&gt;</code> there to get notes like this when your tokens move</span>
          </p>
        )}
      </article>

      <section className="panel">
        <h2>Proof</h2>
        <div className="proof">
          <span>
            sha256 <span className="hash mono">{note.hash}</span>
          </span>
          {note.anchor ? (
            <a href={note.anchor.explorerUrl} target="_blank" rel="noreferrer">
              Memo on Solana {note.anchor.cluster} ↗
            </a>
          ) : (
            <span className="muted">not anchored on Solana</span>
          )}
          <VerifyButton id={note.id} />
        </div>
      </section>

      <section className="panel">
        <h2>Facts ({note.facts.length})</h2>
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
              const s = sources.get(f.sourceId);
              const value = fmtFact(f);
              const isUrl = typeof f.value === "string" && /^https?:\/\//.test(f.value);
              return (
                <tr key={f.id} id={f.id} className={used.has(f.id) ? "used" : undefined}>
                  <td className="mono">{f.id}</td>
                  <td>{f.label}</td>
                  <td>{isUrl ? <a href={value} target="_blank" rel="noreferrer">link ↗</a> : value}</td>
                  <td>
                    <a href={`#${f.sourceId}`} className="mono">
                      {f.sourceId}
                    </a>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <section className="panel">
        <h2>Sources</h2>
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
                <td className="muted" style={{ fontSize: 12 }}>
                  {new Date(s.fetchedAt).toISOString().slice(11, 19)} UTC
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {note.gaps.length > 0 && (
          <>
            <h2 style={{ marginTop: 20 }}>Data gaps</h2>
            <ul className="caveats">
              {note.gaps.map((g, i) => (
                <li key={i}>{g}</li>
              ))}
            </ul>
          </>
        )}
      </section>
    </main>
  );
}
