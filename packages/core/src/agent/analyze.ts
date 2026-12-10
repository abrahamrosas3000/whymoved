import type { Ledger } from "../evidence.ts";

export type DriverKind =
  | "market" // the whole market / SOL moved
  | "sector" // the token's category moved together
  | "catalyst" // news or CoinGecko Insights in the window
  | "new_pool" // fresh liquidity venue on Solana
  | "whale_flow" // large trades net in the direction of the move
  | "order_flow" // buy/sell transaction imbalance
  | "volume"; // unusual volume (confirms conviction, rarely the cause alone)

export interface Driver {
  kind: DriverKind;
  /** 0..1, how much of the move this plausibly accounts for. Heuristic, not a probability. */
  strength: number;
  /** Fact ids that support this driver. */
  factIds: string[];
}

export interface RiskFlag {
  kind: "holder_concentration" | "mint_authority" | "freeze_authority" | "low_trust_score" | "thin_liquidity";
  factIds: string[];
}

export type Verdict = "market" | "sector" | "catalyst" | "onchain" | "unclear" | "quiet";

export interface Analysis {
  direction: "up" | "down" | "flat";
  move24hPct?: number;
  /** Move not explained by SOL: token 24h change minus SOL 24h change. */
  idiosyncraticPct?: number;
  drivers: Driver[]; // sorted by strength, strongest first
  risks: RiskFlag[];
  verdict: Verdict;
  confidence: "low" | "medium" | "high";
  /** Where the 24h volume traded: mostly centralized exchanges, mostly Solana DEXes, or both. */
  venue?: "cex" | "solana_dex" | "mixed";
}

const CAUSES: DriverKind[] = ["market", "sector", "catalyst", "new_pool", "whale_flow", "order_flow"];
/** Below this absolute 24h change there is nothing to explain. */
export const QUIET_PCT = 3;

export function analyze(ledger: Ledger): Analysis {
  const id = (key: string) => ledger.get(key)?.id;
  const ids = (...keys: string[]) => keys.map(id).filter((x): x is string => Boolean(x));

  const move = ledger.num("price.change_24h_pct");
  const sign = move === undefined ? 0 : Math.sign(move);
  const direction = move === undefined || Math.abs(move) < 1 ? "flat" : move > 0 ? "up" : "down";
  const sol = ledger.num("bench.sol.change_24h_pct");
  const btc = ledger.num("bench.btc.change_24h_pct");
  const drivers: Driver[] = [];

  // Share of the move a benchmark accounts for, when it points the same way.
  const share = (bench: number | undefined) =>
    move === undefined || bench === undefined || Math.abs(move) < 0.5 || Math.sign(bench) !== sign
      ? 0
      : clamp(bench / move, 0, 1);

  // Market-wide move
  const mkt = Math.max(share(sol), share(btc));
  if (mkt > 0.15 && Math.abs(sol ?? 0) >= 2) {
    drivers.push({ kind: "market", strength: mkt, factIds: ids("price.change_24h_pct", "bench.sol.change_24h_pct", "bench.btc.change_24h_pct") });
  }

  // Sector move: the category moving most in the same direction.
  const cats = ledger.byPrefix("category.").filter((f) => f.key.endsWith(".change_24h_pct"));
  const bestCat = cats
    .map((f) => ({ f, s: share(f.value as number) }))
    .filter((c) => Math.abs(c.f.value as number) >= 3)
    .sort((a, b) => b.s - a.s)[0];
  if (bestCat && bestCat.s > 0.15) {
    const nameId = id(bestCat.f.key.replace(".change_24h_pct", ".name"));
    drivers.push({ kind: "sector", strength: bestCat.s, factIds: [bestCat.f.id, ...(nameId ? [nameId] : []), ...ids("price.change_24h_pct")] });
  }

  // Catalysts: insights weigh more than generic news (they are coin-specific by design).
  const insights = ledger.num("insights.count_72h") ?? 0;
  const news = ledger.num("news.count_72h") ?? 0;
  if (insights + news > 0) {
    const factIds = [
      ...ledger.byPrefix("insight.").filter((f) => /\.(title|posted_at)$/.test(f.key)).map((f) => f.id),
      ...ledger.byPrefix("news.").filter((f) => /\.(title|posted_at)$/.test(f.key)).map((f) => f.id),
    ];
    drivers.push({ kind: "catalyst", strength: clamp(0.35 + 0.2 * insights + 0.1 * news, 0, 0.9), factIds });
  }

  // New Solana pools carrying real volume.
  const newPools = ledger.num("pools.new_7d.count") ?? 0;
  const poolVol = ledger.num("pools.volume_24h_usd") ?? 0;
  if (newPools > 0 && poolVol > 0) {
    const newVol = ledger
      .byPrefix("pools.new.")
      .filter((f) => f.key.endsWith(".volume_24h_usd"))
      .reduce((a, f) => a + (f.value as number), 0);
    const s = newVol / poolVol;
    if (s >= 0.1) {
      drivers.push({
        kind: "new_pool",
        strength: clamp(s, 0.2, 0.8),
        factIds: [...ids("pools.new_7d.count", "pools.volume_24h_usd"), ...ledger.byPrefix("pools.new.").map((f) => f.id)],
      });
    }
  }

  // Whale flow in the direction of the move.
  const net = ledger.num("whales.net_usd_24h");
  if (net !== undefined && sign !== 0 && Math.sign(net) === sign && poolVol > 0) {
    const s = Math.abs(net) / poolVol;
    if (s >= 0.03) {
      drivers.push({
        kind: "whale_flow",
        strength: clamp(s * 3, 0.2, 0.8),
        factIds: ids("whales.net_usd_24h", "whales.buy_usd_24h", "whales.sell_usd_24h", "whales.count_24h", "whales.threshold_usd", "pools.volume_24h_usd"),
      });
    }
  }

  // Order-flow imbalance.
  const bsr = ledger.num("pools.buy_sell_ratio");
  if (bsr !== undefined && ((sign > 0 && bsr >= 1.2) || (sign < 0 && bsr <= 0.83))) {
    // ln(2) ~ 0.69: a 2:1 imbalance is a strong signal on its own.
    drivers.push({
      kind: "order_flow",
      strength: clamp(Math.abs(Math.log(bsr)) / 1.2, 0.1, 0.8),
      factIds: ids("pools.buy_sell_ratio", "pools.buys_24h", "pools.sells_24h", "whales.count_24h", "whales.threshold_usd"),
    });
  }

  // Unusual volume.
  const spike = ledger.num("volume.spike_ratio");
  if (spike !== undefined && spike >= 1.8) {
    drivers.push({ kind: "volume", strength: clamp((spike - 1) / 4, 0.1, 0.6), factIds: ids("volume.spike_ratio", "volume.24h_usd", "volume.avg_24h_prior7d_usd") });
  }

  // If almost nothing traded on Solana DEXes, onchain flows can't explain the move.
  const dexShare = ledger.num("derived.solana_dex_share_pct");
  const venue = dexShare === undefined ? undefined : dexShare < 10 ? "cex" : dexShare > 60 ? "solana_dex" : "mixed";
  if (venue === "cex") {
    for (const d of drivers) if (d.kind === "whale_flow" || d.kind === "order_flow" || d.kind === "new_pool") d.strength *= 0.3;
  }

  drivers.sort((a, b) => b.strength - a.strength);

  const risks: RiskFlag[] = [];
  const top10 = ledger.num("onchain.holders.top10_pct");
  if (top10 !== undefined && top10 >= 50) risks.push({ kind: "holder_concentration", factIds: ids("onchain.holders.top10_pct") });
  if (ledger.get("onchain.mint_authority")?.value === "yes") risks.push({ kind: "mint_authority", factIds: ids("onchain.mint_authority") });
  if (ledger.get("onchain.freeze_authority")?.value === "yes") risks.push({ kind: "freeze_authority", factIds: ids("onchain.freeze_authority") });
  const gt = ledger.num("onchain.gt_score");
  if (gt !== undefined && gt < 50) risks.push({ kind: "low_trust_score", factIds: ids("onchain.gt_score") });
  const liq = ledger.num("pool.top.liquidity_usd");
  if (liq !== undefined && liq < 100_000) risks.push({ kind: "thin_liquidity", factIds: ids("pool.top.liquidity_usd", "pool.top.name") });

  const cause = drivers.find((d) => CAUSES.includes(d.kind));
  let verdict: Verdict = "unclear";
  if (move !== undefined && Math.abs(move) < QUIET_PCT) {
    verdict = "quiet";
  } else if (cause && cause.strength >= 0.35) {
    verdict = cause.kind === "new_pool" || cause.kind === "whale_flow" || cause.kind === "order_flow" ? "onchain" : (cause.kind as Verdict);
  }
  const supporting = drivers.filter((d) => d.strength >= 0.3).length;
  const confidence = verdict === "unclear" || verdict === "quiet" ? "low" : (cause?.strength ?? 0) >= 0.6 && supporting >= 2 ? "high" : "medium";

  return {
    direction,
    move24hPct: move,
    idiosyncraticPct: move !== undefined && sol !== undefined ? Math.round((move - sol) * 100) / 100 : undefined,
    drivers,
    risks,
    verdict,
    confidence,
    venue,
  };
}

function clamp(n: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, n));
}
