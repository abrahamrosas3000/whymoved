import { randomUUID } from "node:crypto";
import { CoinGeckoClient } from "../coingecko/client.ts";
import { anchorNote, anchorStatus, anchoringEnabled, canonicalJson, sha256Hex } from "../solana/anchor.ts";
import { analyze } from "./analyze.ts";
import { investigate, resolveTarget, round, type Target } from "./investigate.ts";
import type { Note } from "./note.ts";
import { writeNote } from "./write.ts";

export interface ExplainOptions {
  /** Anchor the note hash on Solana (needs SOLANA_MEMO_KEYPAIR). Default: when configured. */
  anchor?: boolean;
  onProgress?: (step: string) => void;
}

/** Full run: resolve the token, gather evidence, analyze, write, hash, anchor. */
export async function explainMove(cg: CoinGeckoClient, input: string | Target, opts: ExplainOptions = {}): Promise<Note> {
  const progress = opts.onProgress ?? (() => {});

  progress("resolving token");
  const target = typeof input === "string" ? await resolveTarget(cg, input) : input;

  progress(`gathering evidence for ${target.symbol}`);
  const inv = await investigate(cg, target);

  // Derived figures are facts too, so the writer can cite them and the validator accepts them.
  const move = inv.ledger.get("price.change_24h_pct");
  const sol = inv.ledger.get("bench.sol.change_24h_pct");
  if (move && sol && typeof move.value === "number" && typeof sol.value === "number") {
    const s = inv.ledger.addSource({
      label: `WhyMoved calculation from ${move.id} and ${sol.id}`,
      endpoint: `derived: ${move.key} - ${sol.key}`,
    });
    inv.ledger.add(s.id, "derived.idiosyncratic_pct", `${target.symbol} move not shared by SOL (percentage points)`, round(move.value - sol.value, 2), "pp");
  }

  // Where did the volume trade? Solana DEX share of total (all-venue) volume.
  const total = inv.ledger.get("volume.24h_usd");
  const dex = inv.ledger.get("pools.volume_24h_usd");
  if (total && dex && typeof total.value === "number" && typeof dex.value === "number" && total.value > 0) {
    const s = inv.ledger.addSource({
      label: `WhyMoved calculation from ${dex.id} and ${total.id}`,
      endpoint: `derived: ${dex.key} / ${total.key}`,
    });
    inv.ledger.add(s.id, "derived.solana_dex_share_pct", "Share of 24h volume traded on Solana DEXes", round(Math.min(100, (dex.value / total.value) * 100), 1), "pct");
  }

  progress("analyzing signals");
  const analysis = analyze(inv.ledger);

  progress("writing note");
  const written = await writeNote(inv, analysis);

  const id = randomUUID().slice(0, 8);
  const createdAt = new Date().toISOString();
  const facts = inv.ledger.facts;
  const sources = inv.ledger.sources;
  const hash = sha256Hex(canonicalJson({ id, createdAt, target, body: written.body, facts, sources }));

  const note: Note = {
    id,
    createdAt,
    target,
    analysis,
    body: written.body,
    writer: written.writer,
    writerModel: written.writerModel,
    facts,
    sources,
    gaps: [...inv.gaps, ...(written.rejected ? [`Claude note rejected, template used: ${written.rejected.join("; ")}`] : [])],
    hash,
  };

  // Skip quietly when the anchoring wallet has no SOL yet, instead of failing every note.
  if ((opts.anchor ?? anchoringEnabled()) && (opts.anchor || (await anchorStatus()).ready)) {
    progress("anchoring on Solana");
    try {
      note.anchor = await anchorNote(id, hash);
    } catch (err) {
      note.gaps.push(`Solana anchor failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return note;
}

/** Recomputes a note's hash from its stored content (for verification). */
export function noteHash(n: Note): string {
  return sha256Hex(canonicalJson({ id: n.id, createdAt: n.createdAt, target: n.target, body: n.body, facts: n.facts, sources: n.sources }));
}
