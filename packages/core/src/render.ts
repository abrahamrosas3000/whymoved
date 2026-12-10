import { fmtFact } from "./agent/format.ts";
import type { Note } from "./agent/note.ts";

const ATTRIBUTION = "Data provided by CoinGecko (https://www.coingecko.com/en/api)";

/** Plain-text rendering for the CLI, with the full fact table. */
export function renderPlain(note: Note, opts: { facts?: boolean } = {}): string {
  const b = note.body;
  const out: string[] = [];
  out.push(`${b.headline}`, "", b.summary, "");
  for (const x of b.bullets) out.push(`  • ${x.text}`);
  if (b.caveats.length) {
    out.push("", "Caveats:");
    for (const c of b.caveats) out.push(`  - ${c}`);
  }
  out.push("", `Verdict: ${note.analysis.verdict} (confidence: ${note.analysis.confidence}) · writer: ${note.writer}${note.writerModel ? ` (${note.writerModel})` : ""}`);
  if (opts.facts !== false) {
    out.push("", "Facts:");
    const src = new Map(note.sources.map((s) => [s.id, s]));
    for (const f of note.facts) out.push(`  [${f.id}] ${f.label}: ${trunc(fmtFact(f), 90)}  (${f.sourceId})`);
    out.push("", "Sources:");
    for (const s of src.values()) out.push(`  (${s.id}) ${s.label} — ${s.endpoint}`);
  }
  if (note.gaps.length) out.push("", "Gaps:", ...note.gaps.map((g) => `  ! ${g}`));
  out.push("", `Note ${note.id} · sha256 ${note.hash}`);
  if (note.anchor) out.push(`Anchored on Solana ${note.anchor.cluster}: ${note.anchor.explorerUrl}`);
  out.push(ATTRIBUTION);
  return out.join("\n");
}

/** Telegram HTML rendering: short, with citations kept and a link to the full note. */
export function renderTelegram(note: Note, webUrl?: string): string {
  const b = note.body;
  const lines: string[] = [];
  lines.push(`<b>${esc(b.headline)}</b>`, "", esc(b.summary), "");
  for (const x of b.bullets.slice(0, 5)) lines.push(`• ${esc(x.text)}`);
  if (b.caveats.length) lines.push("", `<i>${esc(b.caveats.slice(0, 2).join(" "))}</i>`);
  const factLines = note.facts
    .filter((f) => usedIds(note).has(f.id))
    .slice(0, 12)
    .map((f) => `[${f.id}] ${esc(f.label)}: ${esc(trunc(fmtFact(f), 60))}`);
  if (factLines.length) lines.push("", "<b>Cited facts</b>", ...factLines);
  const links: string[] = [];
  if (webUrl) links.push(`<a href="${webUrl.replace(/\/$/, "")}/note/${note.id}">Full note &amp; sources</a>`);
  if (note.anchor) links.push(`<a href="${note.anchor.explorerUrl}">Solana proof</a>`);
  if (links.length) lines.push("", links.join(" · "));
  lines.push(`<i>Data provided by <a href="https://www.coingecko.com/en/api">CoinGecko</a></i>`);
  return lines.join("\n");
}

export function usedIds(note: Note): Set<string> {
  const ids = new Set<string>();
  const texts = [note.body.headline, note.body.summary, ...note.body.bullets.map((b) => b.text), ...note.body.caveats];
  for (const t of texts) for (const m of t.matchAll(/\[(F\d+)\]/g)) ids.add(m[1]!);
  for (const b of note.body.bullets) for (const id of b.factIds) ids.add(id);
  return ids;
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function trunc(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}
