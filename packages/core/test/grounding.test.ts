import { describe, expect, it } from "vitest";
import { analyze } from "../src/agent/analyze.ts";
import type { Investigation } from "../src/agent/investigate.ts";
import { validateNote } from "../src/agent/validate.ts";
import { templateNote } from "../src/agent/write.ts";
import { Ledger } from "../src/evidence.ts";

function ledgerFixture(overrides: Partial<Record<string, number>> = {}) {
  const L = new Ledger();
  const s = L.addSource({ label: "test", endpoint: "/test" });
  const n = (k: string, d: number) => overrides[k] ?? d;
  L.add(s.id, "price.usd", "price", n("price.usd", 0.01707), "usd");
  L.add(s.id, "price.change_24h_pct", "24h", n("price.change_24h_pct", 52.47), "pct_change");
  L.add(s.id, "volume.24h_usd", "vol", n("volume.24h_usd", 52_480_123), "usd");
  L.add(s.id, "volume.avg_24h_prior7d_usd", "avg", 12_620_000, "usd");
  L.add(s.id, "volume.spike_ratio", "spike", n("volume.spike_ratio", 4.35), "ratio");
  L.add(s.id, "bench.sol.change_24h_pct", "SOL", n("bench.sol.change_24h_pct", 1.47), "pct_change");
  L.add(s.id, "bench.btc.change_24h_pct", "BTC", n("bench.btc.change_24h_pct", 1.78), "pct_change");
  L.add(s.id, "category.gaming.name", "Category", "Gaming Platform", "text");
  L.add(s.id, "category.gaming.change_24h_pct", "cat", n("category.gaming.change_24h_pct", 14.02), "pct_change");
  L.add(s.id, "insights.count_72h", "insights", 1, "count");
  L.add(s.id, "insight.1.title", "Insight", "Portal announces 15.825 million token unlock delay", "text");
  L.add(s.id, "insight.1.posted_at", "at", "2026-12-08T10:00:00Z", "datetime");
  L.add(s.id, "news.count_72h", "news", 0, "count");
  L.add(s.id, "onchain.holders.top10_pct", "top10", 64.12, "pct");
  L.add(s.id, "pools.volume_24h_usd", "dex vol", n("pools.volume_24h_usd", 3_000_000), "usd");
  L.add(s.id, "pools.buys_24h", "buys", 900, "count");
  L.add(s.id, "pools.sells_24h", "sells", 500, "count");
  L.add(s.id, "pools.buy_sell_ratio", "bsr", 1.8, "ratio");
  L.add(s.id, "pool.top.liquidity_usd", "liq", 30_412, "usd");
  L.add(s.id, "pool.top.name", "pool", "PORTAL / SOL (raydium)", "text");
  L.add(s.id, "pools.new_7d.count", "new", 1, "count");
  L.add(s.id, "pools.new.1.name", "new pool", "PORTAL / USDC (meteora)", "text");
  L.add(s.id, "pools.new.1.volume_24h_usd", "new vol", 1_200_000, "usd");
  L.add(s.id, "whales.threshold_usd", "thr", 30_000, "usd");
  L.add(s.id, "whales.count_24h", "count", 12, "count");
  L.add(s.id, "whales.buy_usd_24h", "buy", 800_000, "usd");
  L.add(s.id, "whales.sell_usd_24h", "sell", 200_000, "usd");
  L.add(s.id, "whales.net_usd_24h", "net", 600_000, "usd");
  L.add(s.id, "derived.idiosyncratic_pct", "idio", 51, "pp");
  L.add(s.id, "derived.solana_dex_share_pct", "dex share", n("derived.solana_dex_share_pct", 5.7), "pct");
  return L;
}

const inv = (L: Ledger): Investigation => ({
  target: { name: "Portal", symbol: "PORTAL", coinId: "portal-2" },
  ledger: L,
  gaps: [],
  investigatedAt: "2026-12-09T02:00:00Z",
});

describe("validateNote", () => {
  const facts = ledgerFixture().facts;
  const ok = {
    headline: "PORTAL +52.5% in 24h [F2]",
    summary: "Volume hit $52.48M [F3], 4.35x [F5] the 7-day average of $12.6M [F4]. SOL rose 1.5% [F6].",
    bullets: [{ text: "Top 10 wallets hold 64% [F14] over the past 7 days.", factIds: ["F14"] }],
    caveats: ["The insight mentions 15.825 million tokens [F11]."],
  };

  it("accepts cited, correctly rounded figures", () => {
    expect(validateNote(ok, facts)).toEqual({ ok: true, issues: [] });
  });

  it("rejects an invented number", () => {
    const bad = { ...ok, summary: "Volume hit $80M [F3]." };
    const r = validateNote(bad, facts);
    expect(r.ok).toBe(false);
    expect(r.issues.join()).toContain("$80M");
  });

  it("rejects a computed number that is not a fact", () => {
    const bad = { ...ok, summary: "PORTAL beat SOL by 37.6 points [F2][F6]." };
    expect(validateNote(bad, facts).ok).toBe(false);
  });

  it("rejects citations to unknown facts and uncited bullets", () => {
    const bad = { ...ok, bullets: [{ text: "Something happened [F999].", factIds: [] }] };
    const r = validateNote(bad, facts);
    expect(r.issues.some((i) => i.includes("F999"))).toBe(true);
  });
});

describe("analyze", () => {
  it("calls a market-wide move a market move", () => {
    const L = ledgerFixture({
      "price.change_24h_pct": 9,
      "bench.sol.change_24h_pct": 8,
      "bench.btc.change_24h_pct": 6,
      "category.gaming.change_24h_pct": 1,
      "volume.spike_ratio": 1.1,
      "derived.solana_dex_share_pct": 70,
      "pools.volume_24h_usd": 100,
    });
    // remove catalyst influence
    L.facts.find((f) => f.key === "insights.count_72h")!.value = 0;
    expect(analyze(L).verdict).toBe("market");
  });

  it("discounts onchain signals when volume is mostly off Solana DEXes", () => {
    const a = analyze(ledgerFixture());
    expect(a.venue).toBe("cex");
    expect(a.drivers.find((d) => d.kind === "whale_flow")?.strength ?? 0).toBeLessThan(0.3);
  });
});

describe("templateNote", () => {
  it("always passes its own grounding check", () => {
    for (const dexShare of [5.7, 40, 90]) {
      const L = ledgerFixture({ "derived.solana_dex_share_pct": dexShare });
      const note = templateNote(inv(L), analyze(L));
      const r = validateNote(note, L.facts);
      expect(r.issues).toEqual([]);
    }
  });
});

import { newsMentions } from "../src/agent/investigate.ts";

describe("news relevance", () => {
  it("keeps headlines that name the token and drops tag-only matches", () => {
    const jup = { name: "Jupiter", symbol: "JUP" };
    expect(newsMentions("Jupiter launches Adaptive Swap in beta", jup)).toBe(true);
    expect(newsMentions("$JUP rallies after buyback", jup)).toBe(true);
    expect(newsMentions("Quant (QNT) Up 6.5% as Altcoins Rebound", jup)).toBe(false);
    const portal = { name: "Portal", symbol: "PORTAL" };
    expect(newsMentions("Maryland Declares Cyber Emergency as Benefits Portal Stays Down", portal)).toBe(false);
    expect(newsMentions("PORTAL jumps 50% on Binance volume", portal)).toBe(true);
  });
});
