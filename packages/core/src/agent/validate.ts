import type { Fact } from "../evidence.ts";
import type { NoteBody } from "./note.ts";

export interface ValidationResult {
  ok: boolean;
  issues: string[];
}

const CITATION = /\[(F\d+)\]/g;
// A number, optionally with thousands separators/decimals, and an optional magnitude suffix.
const NUMBER = /(?<![\w.])[-+]?\$?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s?(k|m|b|bn|million|billion|thousand)?(?![\w])/gi;
// Numbers that describe time windows or ranks rather than market figures.
const BENIGN_AFTER = /^\s?(-?\s?(h|hr|hrs|hour|hours|d|day|days|week|weeks|m|min|minutes)\b)/i;
const BENIGN_BEFORE = /(top|past|last|over|within)\s*$/i;

/**
 * Checks that a note is grounded:
 *  1. every citation [Fn] refers to a known fact,
 *  2. every bullet cites at least one fact,
 *  3. every number in the prose matches a fact value (allowing for rounding and K/M/B),
 *     or appears verbatim inside a cited text fact (e.g. a figure quoted in an insight).
 */
export function validateNote(body: NoteBody, facts: Fact[]): ValidationResult {
  const issues: string[] = [];
  const byId = new Map(facts.map((f) => [f.id, f]));

  const texts: Array<[string, string]> = [
    ["headline", body.headline],
    ["summary", body.summary],
    ...body.bullets.map((b, i) => [`bullet ${i + 1}`, b.text] as [string, string]),
    ...body.caveats.map((c, i) => [`caveat ${i + 1}`, c] as [string, string]),
  ];

  for (const [where, text] of texts) {
    for (const m of text.matchAll(CITATION)) {
      if (!byId.has(m[1]!)) issues.push(`${where}: cites unknown fact ${m[1]}`);
    }
  }
  body.bullets.forEach((b, i) => {
    const cited = new Set([...b.factIds, ...[...b.text.matchAll(CITATION)].map((m) => m[1]!)]);
    if (cited.size === 0) issues.push(`bullet ${i + 1}: cites no facts`);
    for (const id of b.factIds) if (!byId.has(id)) issues.push(`bullet ${i + 1}: factIds has unknown ${id}`);
  });

  const numericFacts = facts.filter((f): f is Fact & { value: number } => typeof f.value === "number");
  const textFacts = facts.filter((f) => typeof f.value === "string").map((f) => String(f.value).toLowerCase());

  for (const [where, raw] of texts) {
    const text = raw.replace(CITATION, " ");
    for (const m of text.matchAll(NUMBER)) {
      const token = m[0].trim();
      const before = text.slice(0, m.index);
      const after = text.slice(m.index! + m[0].length);
      if (BENIGN_AFTER.test(after) && !m[3] && !token.includes("$")) continue;
      if (BENIGN_BEFORE.test(before) && !token.includes("$") && Number(m[1]!.replace(/,/g, "")) <= 100) continue;
      const value = parseToken(m);
      if (numericFacts.some((f) => matches(value, f.value, Boolean(m[3])))) continue;
      const bare = (m[1]! + (m[2] ?? "")).toLowerCase();
      if (textFacts.some((t) => t.includes(bare))) continue;
      issues.push(`${where}: number "${token}" does not match any fact`);
    }
  }

  return { ok: issues.length === 0, issues };
}

function parseToken(m: RegExpMatchArray): number {
  const base = Number((m[1]! + (m[2] ?? "")).replace(/,/g, ""));
  const suffix = (m[3] ?? "").toLowerCase();
  const mult =
    suffix === "k" || suffix === "thousand" ? 1e3 : suffix === "m" || suffix === "million" ? 1e6 : suffix === "b" || suffix === "bn" || suffix === "billion" ? 1e9 : 1;
  return base * mult;
}

/** True if `shown` is a reasonable rendering of fact value `v`. */
export function matches(shown: number, v: number, hadSuffix: boolean): boolean {
  const a = Math.abs(v);
  if (shown === a) return true;
  // Rounded to 0-4 decimals ("17.017" shown as "17", "17.0" or "17.02").
  for (let d = 0; d <= 4; d++) if (Number(a.toFixed(d)) === shown) return true;
  // Within 0.5% (covers K/M/B abbreviations, "$1.37M" for 1373997, significant-digit prices).
  if (a > 0 && Math.abs(shown - a) / a <= 0.005) return true;
  // Abbreviated with one decimal or none ("$1.4M" for 1373997): allow the rounding the suffix implies.
  if (hadSuffix) {
    for (const unit of [1e3, 1e6, 1e9]) {
      for (let d = 0; d <= 2; d++) {
        if (Math.abs(Number((a / unit).toFixed(d)) * unit - shown) <= shown * 1e-9) return true;
      }
    }
  }
  return false;
}
