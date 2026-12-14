import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { config } from "../config.ts";
import type { Fact, Ledger } from "../evidence.ts";
import type { Analysis, Driver } from "./analyze.ts";
import { fmtFact } from "./format.ts";
import type { Investigation } from "./investigate.ts";
import { NoteBodySchema, type NoteBody } from "./note.ts";
import { validateNote } from "./validate.ts";

export interface Written {
  body: NoteBody;
  writer: "claude" | "template";
  writerModel?: string;
  /** Validation problems that made us fall back to the template, if any. */
  rejected?: string[];
}

/** Claude when a key is configured; the deterministic template otherwise or if Claude's note fails validation. */
export async function writeNote(inv: Investigation, analysis: Analysis): Promise<Written> {
  const template = templateNote(inv, analysis);
  if (!config.anthropic.apiKey) return { body: template, writer: "template" };

  try {
    const res = await claudeNote(inv, analysis);
    if (res.ok) return { body: res.body, writer: "claude", writerModel: res.model };
    return { body: template, writer: "template", rejected: res.issues };
  } catch (err) {
    return { body: template, writer: "template", rejected: [`Claude call failed: ${err instanceof Error ? err.message : String(err)}`] };
  }
}

// ---------------------------------------------------------------- template

const VERDICT_PHRASE: Record<Analysis["verdict"], string> = {
  market: "moving with the broader market",
  sector: "part of a sector-wide move",
  catalyst: "coincides with recent news",
  onchain: "driven by Solana onchain flows",
  unclear: "no single clear driver in the data",
  quiet: "no significant move",
};

export function templateNote(inv: Investigation, a: Analysis): NoteBody {
  const L = inv.ledger;
  const sym = inv.target.symbol;
  const c = (key: string) => cite(L, key);
  const v = (key: string) => val(L, key);

  const move = L.get("price.change_24h_pct");
  const moveTxt = move ? `${fmtFact(move)} in 24h ${c("price.change_24h_pct")}` : "moved";
  const spike = L.get("volume.spike_ratio");
  const headline =
    a.verdict === "unclear" && spike && (spike.value as number) >= 1.8
      ? `${sym} ${moveTxt} on ${fmtFact(spike)} its usual volume ${c("volume.spike_ratio")}; no single clear cause`
      : `${sym} ${moveTxt}: ${VERDICT_PHRASE[a.verdict]}`;

  const sentences: string[] = [];
  if (L.get("derived.idiosyncratic_pct") && L.get("bench.sol.change_24h_pct")) {
    sentences.push(
      `SOL moved ${v("bench.sol.change_24h_pct")} ${c("bench.sol.change_24h_pct")} over the same window, so ${v("derived.idiosyncratic_pct")} ${c("derived.idiosyncratic_pct")} of ${sym}'s move was its own.`,
    );
  }
  if (a.venue === "cex" && L.get("derived.solana_dex_share_pct")) {
    const top = L.get("venues.top1.name");
    sentences.push(
      `Only ${v("derived.solana_dex_share_pct")} ${c("derived.solana_dex_share_pct")} of the 24h volume traded on Solana DEXes, so the move happened mostly on centralized exchanges` +
        (top && L.get("venues.top1.share_pct")
          ? `, led by ${top.value} with ${v("venues.top1.share_pct")} of volume ${c("venues.top1.name")}${c("venues.top1.share_pct")}.`
          : "."),
    );
  } else if (a.venue === "solana_dex" && L.get("derived.solana_dex_share_pct")) {
    sentences.push(`${v("derived.solana_dex_share_pct")} ${c("derived.solana_dex_share_pct")} of the 24h volume traded on Solana DEXes, so onchain flows are the main venue.`);
  }
  const top = a.drivers[0];
  if (top) sentences.push(`The strongest signal is ${DRIVER_NAME[top.kind]}.`);
  else sentences.push("None of the signals checked (market, sector, news, pools, large trades) clearly lines up with the move.");

  const bullets = a.drivers.slice(0, 6).map((d) => driverBullet(L, d)).filter((b): b is NoteBody["bullets"][number] => b !== null);
  if (bullets.length === 0 && move) {
    bullets.push({ text: `${sym} changed ${fmtFact(move)} in 24h ${c("price.change_24h_pct")}.`, factIds: [move.id] });
  }

  const caveats: string[] = a.risks.map((r) => riskText(L, r.kind));
  if (inv.gaps.length) caveats.push(`Some data could not be fetched: ${inv.gaps.map((g) => g.split(":")[0]).join(", ")}.`);
  caveats.push("These are signals that coincide with the move, not proof of cause.");

  return { headline, summary: sentences.join(" "), bullets, caveats };
}

const DRIVER_NAME: Record<Driver["kind"], string> = {
  market: "the broader market move",
  sector: "a move across its category",
  catalyst: "recent news and CoinGecko Insights",
  new_pool: "new Solana liquidity pools",
  whale_flow: "large-trade flow on Solana DEXes",
  order_flow: "a buy/sell imbalance on Solana DEXes",
  volume: "unusually high trading volume",
};

function driverBullet(L: Ledger, d: Driver): NoteBody["bullets"][number] | null {
  const c = (key: string) => cite(L, key);
  const v = (key: string) => val(L, key);
  const has = (...keys: string[]) => keys.every((k) => L.get(k));
  let text: string | null = null;

  switch (d.kind) {
    case "market":
      if (has("bench.sol.change_24h_pct", "bench.btc.change_24h_pct"))
        text = `Market backdrop: SOL ${v("bench.sol.change_24h_pct")} ${c("bench.sol.change_24h_pct")} and BTC ${v("bench.btc.change_24h_pct")} ${c("bench.btc.change_24h_pct")} in 24h.`;
      break;
    case "sector": {
      const f = L.facts.find((x) => x.id === d.factIds[0]);
      const name = f ? L.get(f.key.replace(".change_24h_pct", ".name")) : undefined;
      if (f && name) text = `Sector: the ${name.value} category's market cap changed ${fmtFact(f)} in 24h [${f.id}][${name.id}].`;
      break;
    }
    case "catalyst": {
      const items = [
        ...L.byPrefix("insight.").filter((x) => x.key.endsWith(".title")),
        ...L.byPrefix("news.").filter((x) => x.key.endsWith(".title")),
      ].slice(0, 2);
      if (items.length) text = `Recent coverage: ${items.map((x) => `"${x.value}" [${x.id}]`).join("; ")}.`;
      break;
    }
    case "new_pool":
      if (has("pools.new_7d.count", "pools.new.1.name", "pools.new.1.volume_24h_usd"))
        text = `New venues: ${v("pools.new_7d.count")} Solana pool(s) created in the last 7 days ${c("pools.new_7d.count")}, including ${v("pools.new.1.name")} ${c("pools.new.1.name")} with ${v("pools.new.1.volume_24h_usd")} of 24h volume ${c("pools.new.1.volume_24h_usd")}.`;
      break;
    case "whale_flow":
      if (has("whales.net_usd_24h", "whales.buy_usd_24h", "whales.sell_usd_24h", "whales.threshold_usd"))
        text = `Large trades: trades above ${v("whales.threshold_usd")} ${c("whales.threshold_usd")} netted ${v("whales.net_usd_24h")} ${c("whales.net_usd_24h")} (${v("whales.buy_usd_24h")} bought ${c("whales.buy_usd_24h")}, ${v("whales.sell_usd_24h")} sold ${c("whales.sell_usd_24h")}).`;
      break;
    case "order_flow":
      if (has("pools.buy_sell_ratio", "pools.buys_24h", "pools.sells_24h")) {
        text = `Order flow: ${v("pools.buys_24h")} buys vs ${v("pools.sells_24h")} sells in 24h ${c("pools.buys_24h")}${c("pools.sells_24h")}, a ${v("pools.buy_sell_ratio")} ratio ${c("pools.buy_sell_ratio")}`;
        if (L.num("whales.count_24h") === 0 && L.get("whales.threshold_usd")) {
          text += `, with no trade above ${v("whales.threshold_usd")} ${c("whales.threshold_usd")}${c("whales.count_24h")}: broad, small-ticket activity rather than a few large wallets.`;
        } else text += ".";
      }
      break;
    case "volume":
      if (has("volume.24h_usd", "volume.spike_ratio"))
        text = `Volume: ${v("volume.24h_usd")} traded in 24h ${c("volume.24h_usd")}, ${v("volume.spike_ratio")} its 7-day daily average ${c("volume.spike_ratio")}.`;
      break;
  }
  return text ? { text, factIds: d.factIds } : null;
}

function riskText(L: Ledger, kind: Analysis["risks"][number]["kind"]): string {
  const c = (key: string) => cite(L, key);
  const v = (key: string) => val(L, key);
  switch (kind) {
    case "holder_concentration":
      return `Concentrated supply: the top 10 wallets hold ${v("onchain.holders.top10_pct")} ${c("onchain.holders.top10_pct")}, so a few holders can move the price.`;
    case "mint_authority":
      return `Mint authority is still enabled ${c("onchain.mint_authority")}: supply can be increased.`;
    case "freeze_authority":
      return `Freeze authority is still enabled ${c("onchain.freeze_authority")}: token accounts can be frozen.`;
    case "low_trust_score":
      return `Low GeckoTerminal trust score of ${v("onchain.gt_score")} ${c("onchain.gt_score")}.`;
    case "thin_liquidity":
      return `Thin liquidity: the most traded pool holds ${v("pool.top.liquidity_usd")} ${c("pool.top.liquidity_usd")}, so modest orders move the price.`;
  }
}

function cite(L: Ledger, key: string): string {
  const f = L.get(key);
  return f ? `[${f.id}]` : "";
}

function val(L: Ledger, key: string): string {
  const f = L.get(key);
  if (!f) return "n/a";
  // Percentages read better unsigned inside sentences that already say "changed".
  return fmtFact(f);
}

// ---------------------------------------------------------------- Claude

const SYSTEM = `You are WhyMoved, an analyst that explains why a crypto token moved, for people who hold or trade Solana tokens.

You receive a ledger of facts, each with an id like F12, gathered from the CoinGecko API a moment ago, plus a heuristic analysis of which signals line up with the move.

Rules, all mandatory:
- Use only the facts provided. Do not add outside knowledge, prices, events, or reasons that are not in the facts.
- Every figure you write must be a value from a fact (rounding is fine) and must be followed by its citation, e.g. "SOL rose 4.2% [F7]".
- Do not compute new numbers (no sums, differences or percentages of your own). If a comparison matters, state both cited figures.
- Text facts (insight and news titles/summaries) may be paraphrased; cite them.
- Prefer the explanation the evidence supports most. If signals conflict or are weak, say the cause is unclear. Correlation is not proof: say "coincides with" rather than "caused" unless a fact states the cause.
- Mention risk flags (holder concentration, mint/freeze authority, thin liquidity) in caveats when present.
- Plain, specific English. No hype, no advice to buy or sell.`;

async function claudeNote(
  inv: Investigation,
  analysis: Analysis,
): Promise<{ ok: true; body: NoteBody; model: string } | { ok: false; issues: string[] }> {
  const client = new Anthropic({ apiKey: config.anthropic.apiKey });
  const sources = new Map(inv.ledger.sources.map((s) => [s.id, s.label]));
  const facts = inv.ledger.facts.map((f: Fact) => ({
    id: f.id,
    label: f.label,
    value: f.value,
    display: fmtFact(f),
    unit: f.unit,
    source: sources.get(f.sourceId),
  }));

  const userContent = [
    `Token: ${inv.target.name} (${inv.target.symbol})${inv.target.solanaAddress ? `, Solana mint ${inv.target.solanaAddress}` : ""}.`,
    `Investigated at ${inv.investigatedAt}.`,
    `\nFacts:\n${JSON.stringify(facts, null, 1)}`,
    `\nHeuristic analysis (signals, strongest first; strength is 0-1, not a probability):\n${JSON.stringify(
      { verdict: analysis.verdict, confidence: analysis.confidence, drivers: analysis.drivers, risks: analysis.risks },
      null,
      1,
    )}`,
    inv.gaps.length ? `\nData that could not be fetched: ${inv.gaps.join("; ")}` : "",
    `\nWrite the note.`,
  ].join("\n");

  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: userContent }];
  let lastIssues: string[] = [];

  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await client.beta.messages.parse({
      model: config.anthropic.model,
      max_tokens: 16000,
      system: SYSTEM,
      messages,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: betaZodOutputFormat(NoteBodySchema) },
    });

    if (response.stop_reason === "refusal") return { ok: false, issues: ["Claude declined to write this note"] };
    const body = response.parsed_output;
    if (!body) return { ok: false, issues: [`Claude returned no parseable note (stop_reason ${response.stop_reason})`] };

    const check = validateNote(body, inv.ledger.facts);
    if (check.ok) return { ok: true, body, model: response.model };

    lastIssues = check.issues;
    // One repair round: show Claude exactly which figures were not grounded.
    messages.push({ role: "assistant", content: response.content });
    messages.push({
      role: "user",
      content: `The note failed the grounding check:\n- ${check.issues.join("\n- ")}\nRewrite it so every number is a cited fact value. Remove any figure you cannot cite.`,
    });
  }
  return { ok: false, issues: lastIssues };
}
