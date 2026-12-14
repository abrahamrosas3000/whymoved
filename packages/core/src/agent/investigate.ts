import { CoinGeckoClient, docsUrlFor, isNotFound } from "../coingecko/client.ts";
import type {
  CategoryMarket,
  CoinDetail,
  Insight,
  MarketChart,
  NewsItem,
  OnchainPool,
  OnchainTokenInfo,
  OnchainTrade,
  SearchResult,
  TickersResponse,
  SimplePrice,
} from "../coingecko/types.ts";
import { Ledger, toNum } from "../evidence.ts";
import { isSolanaAddress } from "../solana/address.ts";

export interface Target {
  coinId?: string;
  name: string;
  symbol: string;
  solanaAddress?: string;
  image?: string;
}

export interface Investigation {
  target: Target;
  ledger: Ledger;
  /** Non-fatal problems (an endpoint failed, data missing). Shown to the reader. */
  gaps: string[];
  investigatedAt: string;
}

const NEWS_WINDOW_H = 72;

// Coin names that are also everyday words ("Portal", "Render") match unrelated
// headlines, so for those only the ticker counts as a mention.
const COMMON_WORD_NAMES = new Set(["portal", "render", "maker", "compound", "graph", "chain", "link", "step", "drift", "gas", "sun", "ray", "port", "space", "zeta", "hive", "status", "civic", "origin"]);

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** True when a headline plainly names the token, so tag-only matches are not treated as catalysts. */
export function newsMentions(title: string, target: { name: string; symbol: string }): boolean {
  const sym = target.symbol.toUpperCase();
  if (sym.length >= 2 && new RegExp(`(^|[^A-Za-z0-9])\\$?${escapeRe(sym)}([^A-Za-z0-9]|$)`).test(title)) return true;
  const name = target.name.trim();
  if (!name || COMMON_WORD_NAMES.has(name.toLowerCase())) return false;
  return new RegExp(`(^|[^A-Za-z0-9])${escapeRe(name)}([^A-Za-z0-9]|$)`, "i").test(title);
}
const NEW_POOL_WINDOW_D = 7;
// Very broad categories explain little; prefer specific ones (smaller market cap).
const MAX_CATEGORIES = 4;

/** Resolves user input (CoinGecko id, ticker or Solana mint address) to a target. */
export async function resolveTarget(cg: CoinGeckoClient, input: string): Promise<Target> {
  const q = input.trim();
  if (isSolanaAddress(q)) {
    try {
      const { data } = await cg.get<CoinDetail>(`/coins/solana/contract/${q}`);
      return fromCoin(data, q);
    } catch (err) {
      if (!isNotFound(err)) throw err;
      // Not listed on CoinGecko: fall back to the onchain (GeckoTerminal) token.
      const { data } = await cg.get<OnchainTokenInfo>(`/onchain/networks/solana/tokens/${q}/info`);
      const a = data.data.attributes;
      return { name: a.name, symbol: a.symbol.toUpperCase(), solanaAddress: q, coinId: a.coingecko_coin_id ?? undefined };
    }
  }

  // Try it as an exact CoinGecko id first, then as a ticker / name search.
  try {
    const { data } = await cg.get<CoinDetail>(`/coins/${encodeURIComponent(q.toLowerCase())}`, COIN_PARAMS);
    return fromCoin(data);
  } catch (err) {
    if (!isNotFound(err)) throw err;
  }
  const { data: search } = await cg.get<SearchResult>("/search", { query: q });
  const sym = q.replace(/^\$/, "").toLowerCase();
  const ranked = [...search.coins].sort((a, b) => (a.market_cap_rank ?? 1e9) - (b.market_cap_rank ?? 1e9));
  const match = ranked.find((c) => c.symbol.toLowerCase() === sym) ?? ranked[0];
  if (!match) throw new Error(`No CoinGecko coin found for "${input}"`);
  const { data } = await cg.get<CoinDetail>(`/coins/${match.id}`, COIN_PARAMS);
  return fromCoin(data);
}

const COIN_PARAMS = {
  localization: false,
  tickers: false,
  community_data: false,
  developer_data: false,
  market_data: true,
} as const;

function fromCoin(c: CoinDetail, address?: string): Target {
  return {
    coinId: c.id,
    name: c.name,
    symbol: c.symbol.toUpperCase(),
    solanaAddress: address ?? c.platforms?.solana ?? undefined,
    image: c.image?.small,
  };
}

/**
 * Gathers everything that could explain a move and records it in a ledger.
 * Each step is independent: a failure becomes a "gap", never an invented value.
 */
export async function investigate(cg: CoinGeckoClient, target: Target, now = new Date()): Promise<Investigation> {
  const ledger = new Ledger();
  const gaps: string[] = [];

  const src = (label: string, endpoint: string, webUrl?: string) =>
    ledger.addSource({ label, endpoint, docsUrl: docsUrlFor(endpoint.split("?")[0]!), webUrl });

  const step = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (err) {
      gaps.push(`${name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  let categoryNames: string[] = [];
  const cgPage = target.coinId ? `https://www.coingecko.com/en/coins/${target.coinId}` : undefined;
  const gtPage = target.solanaAddress
    ? `https://www.geckoterminal.com/solana/tokens/${target.solanaAddress}`
    : undefined;

  // 1) Price action, market data and categories (aggregated across all venues).
  await step("Coin market data", async () => {
    if (!target.coinId) throw new Error("token is not listed on CoinGecko; using onchain data only");
    const { data, endpoint } = await cg.get<CoinDetail>(`/coins/${target.coinId}`, COIN_PARAMS);
    const s = src(`Coin data: ${data.name}`, endpoint, cgPage);
    const md = data.market_data ?? {};
    ledger.add(s.id, "price.usd", `${target.symbol} price`, md.current_price?.usd, "usd");
    ledger.add(s.id, "price.change_1h_pct", `${target.symbol} 1h change`, md.price_change_percentage_1h_in_currency?.usd, "pct_change");
    ledger.add(s.id, "price.change_24h_pct", `${target.symbol} 24h change`, md.price_change_percentage_24h, "pct_change");
    ledger.add(s.id, "price.change_7d_pct", `${target.symbol} 7d change`, md.price_change_percentage_7d, "pct_change");
    ledger.add(s.id, "market.cap_usd", `${target.symbol} market cap`, md.market_cap?.usd || undefined, "usd");
    ledger.add(s.id, "market.rank", `${target.symbol} market cap rank`, data.market_cap_rank ?? undefined, "count");
    ledger.add(s.id, "volume.24h_usd", `${target.symbol} 24h trading volume`, md.total_volume?.usd, "usd");
    categoryNames = data.categories ?? [];
  });

  // 2) Volume vs its own recent baseline: was this move traded unusually hard?
  await step("Volume baseline", async () => {
    if (!target.coinId) return;
    const { data, endpoint } = await cg.get<MarketChart>(`/coins/${target.coinId}/market_chart`, {
      vs_currency: "usd",
      days: 8,
    });
    const vols = data.total_volumes;
    const latest = vols.at(-1);
    if (!latest || vols.length < 48) throw new Error("not enough volume history");
    // total_volumes holds rolling 24h volume; sample it once per day for the prior 7 days.
    const prior: number[] = [];
    for (let d = 1; d <= 7; d++) {
      const t = latest[0] - d * 86_400_000;
      const point = closest(vols, t);
      if (point && Math.abs(point[0] - t) < 3 * 3_600_000) prior.push(point[1]);
    }
    if (prior.length < 4) throw new Error("not enough daily volume samples");
    const avg = prior.reduce((a, b) => a + b, 0) / prior.length;
    const s = src(`Price & volume history (8d): ${target.symbol}`, endpoint, cgPage);
    ledger.add(s.id, "volume.avg_24h_prior7d_usd", `${target.symbol} average daily volume, prior 7 days`, round(avg, 0), "usd");
    ledger.add(s.id, "volume.spike_ratio", `${target.symbol} 24h volume vs 7-day average`, round(latest[1] / avg, 2), "ratio");
  });

  // 2b) Where did it trade? Volume by exchange (CEX and DEX), to name the venue behind the move.
  await step("Exchange breakdown", async () => {
    if (!target.coinId) return;
    const { data, endpoint } = await cg.get<TickersResponse>(`/coins/${target.coinId}/tickers`, {
      order: "volume_desc",
      depth: false,
    });
    const byExchange = new Map<string, number>();
    for (const t of data.tickers) {
      if (t.is_anomaly || t.is_stale) continue;
      const v = t.converted_volume?.usd ?? 0;
      if (v > 0) byExchange.set(t.market.name, (byExchange.get(t.market.name) ?? 0) + v);
    }
    const total = [...byExchange.values()].reduce((a, b) => a + b, 0);
    if (total <= 0) return;
    const ranked = [...byExchange.entries()].sort((a, b) => b[1] - a[1]);
    const s = src(`Markets by exchange: ${target.symbol}`, endpoint, cgPage ? `${cgPage}#markets` : undefined);
    ledger.add(s.id, "venues.exchange_count", "Exchanges with recent volume", byExchange.size, "count");
    ranked.slice(0, 2).forEach(([name, v], i) => {
      ledger.add(s.id, `venues.top${i + 1}.name`, i === 0 ? "Exchange with the most 24h volume" : "Second exchange by 24h volume", name, "text");
      ledger.add(s.id, `venues.top${i + 1}.share_pct`, `${name} share of 24h volume`, round((v / total) * 100, 1), "pct");
    });
  });

  // 3) Market benchmarks: did everything move, or just this token?
  await step("Market benchmarks", async () => {
    const { data, endpoint } = await cg.get<SimplePrice>("/simple/price", {
      ids: "bitcoin,solana",
      vs_currencies: "usd",
      include_24hr_change: true,
    });
    const s = src("Benchmarks: BTC and SOL", endpoint, "https://www.coingecko.com/en/coins/solana");
    ledger.add(s.id, "bench.sol.change_24h_pct", "SOL 24h change", data.solana?.usd_24h_change, "pct_change");
    ledger.add(s.id, "bench.btc.change_24h_pct", "BTC 24h change", data.bitcoin?.usd_24h_change, "pct_change");
  });

  // 4) Sector: how did the token's categories move?
  await step("Category moves", async () => {
    if (categoryNames.length === 0) return;
    const { data, endpoint } = await cg.get<CategoryMarket[]>("/coins/categories", {});
    const wanted = new Set(categoryNames.map((n) => n.toLowerCase()));
    const cats = data
      .filter((c) => wanted.has(c.name.toLowerCase()) && c.market_cap_change_24h !== null && (c.market_cap ?? 0) > 1_000_000)
      .sort((a, b) => (a.market_cap ?? 0) - (b.market_cap ?? 0))
      .slice(0, MAX_CATEGORIES);
    if (cats.length === 0) return;
    const s = src("Category market data (24h)", endpoint, "https://www.coingecko.com/en/categories");
    for (const c of cats) {
      ledger.add(s.id, `category.${c.id}.name`, `Category`, c.name, "text");
      ledger.add(s.id, `category.${c.id}.change_24h_pct`, `${c.name} market cap 24h change`, c.market_cap_change_24h, "pct_change");
    }
  });

  // 5) Catalysts: CoinGecko AI Coin Insights and news in the last 72h.
  await step("Coin Insights", async () => {
    if (!target.coinId) return;
    const { data, endpoint } = await cg.get<Insight[]>("/insights", { coin_id: target.coinId, per_page: 10 });
    const recent = data.filter((i) => hoursBetween(i.posted_at, now) <= NEWS_WINDOW_H).slice(0, 4);
    const s = src(`CoinGecko Insights: ${target.symbol}`, endpoint, cgPage);
    ledger.add(s.id, "insights.count_72h", "Coin Insights in the last 72h", recent.length, "count");
    recent.forEach((i, n) => {
      ledger.add(s.id, `insight.${n + 1}.title`, "Insight", i.title, "text");
      ledger.add(s.id, `insight.${n + 1}.summary`, "Insight summary", i.description, "text");
      ledger.add(s.id, `insight.${n + 1}.posted_at`, "Insight posted at", i.posted_at, "datetime");
    });
  });

  await step("News", async () => {
    if (!target.coinId) return;
    const { data, endpoint } = await cg.get<NewsItem[]>("/news", { coin_id: target.coinId, type: "news", per_page: 10 });
    const inWindow = data.filter((i) => hoursBetween(i.posted_at, now) <= NEWS_WINDOW_H);
    const recent = inWindow.filter((i) => newsMentions(i.title, target)).slice(0, 4);
    const s = src(`CoinGecko News: ${target.symbol}`, endpoint, cgPage ? `${cgPage}#news` : undefined);
    ledger.add(s.id, "news.count_72h", "News articles in the last 72h that name the token", recent.length, "count");
    if (inWindow.length > recent.length) {
      ledger.add(s.id, "news.filtered_72h", "Tagged articles dropped because the headline does not name the token", inWindow.length - recent.length, "count");
    }
    recent.forEach((i, n) => {
      ledger.add(s.id, `news.${n + 1}.title`, `News (${i.source_name ?? i.author ?? "source"})`, i.title, "text");
      ledger.add(s.id, `news.${n + 1}.url`, "News link", i.url, "text");
      ledger.add(s.id, `news.${n + 1}.posted_at`, "News posted at", i.posted_at, "datetime");
    });
  });

  // 6) Solana onchain: holders, pools (incl. new ones), large trades.
  if (target.solanaAddress) {
    const addr = target.solanaAddress;

    await step("Onchain token info", async () => {
      const { data, endpoint } = await cg.get<OnchainTokenInfo>(`/onchain/networks/solana/tokens/${addr}/info`);
      const a = data.data.attributes;
      const s = src(`Solana token info: ${target.symbol}`, endpoint, gtPage);
      ledger.add(s.id, "onchain.holders.count", "Holder count", a.holders?.count ?? undefined, "count");
      ledger.add(s.id, "onchain.holders.top10_pct", "Share of supply held by top 10 wallets", toNum(a.holders?.distribution_percentage?.top_10), "pct");
      ledger.add(s.id, "onchain.gt_score", "GeckoTerminal trust score (0-100)", a.gt_score === null ? undefined : round(a.gt_score, 1), "count");
      ledger.add(s.id, "onchain.mint_authority", "Mint authority still enabled", a.mint_authority ?? undefined, "text");
      ledger.add(s.id, "onchain.freeze_authority", "Freeze authority still enabled", a.freeze_authority ?? undefined, "text");
    });

    await step("Solana pools", async () => {
      const { data, endpoint } = await cg.get<{ data: OnchainPool[] }>(`/onchain/networks/solana/tokens/${addr}/pools`, { page: 1 });
      const pools = data.data;
      if (pools.length === 0) return;
      const s = src(`Solana DEX pools: ${target.symbol}`, endpoint, gtPage);
      const vol = (p: OnchainPool) => toNum(p.attributes.volume_usd?.h24) ?? 0;
      const total = pools.reduce((a, p) => a + vol(p), 0);
      ledger.add(s.id, "pools.count", "Solana pools found (top by liquidity)", pools.length, "count");
      ledger.add(s.id, "pools.volume_24h_usd", "24h DEX volume across those Solana pools", round(total, 0), "usd");

      let buys = 0;
      let sells = 0;
      for (const p of pools) {
        buys += p.attributes.transactions?.h24?.buys ?? 0;
        sells += p.attributes.transactions?.h24?.sells ?? 0;
      }
      ledger.add(s.id, "pools.buys_24h", "Buy transactions in 24h (Solana pools)", buys, "count");
      ledger.add(s.id, "pools.sells_24h", "Sell transactions in 24h (Solana pools)", sells, "count");
      if (sells > 0) ledger.add(s.id, "pools.buy_sell_ratio", "Buy/sell transaction ratio (24h)", round(buys / sells, 2), "ratio");

      const top = [...pools].sort((a, b) => vol(b) - vol(a))[0]!;
      ledger.add(s.id, "pool.top.name", "Most traded Solana pool", `${top.attributes.name} (${top.relationships?.dex?.data?.id ?? "dex"})`, "text");
      ledger.add(s.id, "pool.top.volume_24h_usd", "Most traded pool: 24h volume", round(vol(top), 0), "usd");
      ledger.add(s.id, "pool.top.liquidity_usd", "Most traded pool: liquidity", round(toNum(top.attributes.reserve_in_usd) ?? NaN, 0), "usd");

      const fresh = pools.filter(
        (p) => p.attributes.pool_created_at && hoursBetween(p.attributes.pool_created_at, now) <= NEW_POOL_WINDOW_D * 24,
      );
      ledger.add(s.id, "pools.new_7d.count", "Pools created in the last 7 days", fresh.length, "count");
      fresh.slice(0, 3).forEach((p, n) => {
        ledger.add(s.id, `pools.new.${n + 1}.name`, "New pool", `${p.attributes.name} (${p.relationships?.dex?.data?.id ?? "dex"})`, "text");
        ledger.add(s.id, `pools.new.${n + 1}.created_at`, "New pool created at", p.attributes.pool_created_at!, "datetime");
        ledger.add(s.id, `pools.new.${n + 1}.volume_24h_usd`, "New pool 24h volume", round(vol(p), 0), "usd");
      });
    });

    await step("Large trades", async () => {
      // Scale "large" to the token's Solana DEX activity: at least $5k, or 1% of DEX volume.
      const dailyVol = ledger.num("pools.volume_24h_usd") ?? 0;
      const threshold = Math.max(5_000, Math.round(dailyVol * 0.01));
      const { data, endpoint } = await cg.get<{ data: OnchainTrade[] }>(`/onchain/networks/solana/tokens/${addr}/trades`, {
        trade_volume_in_usd_greater_than: threshold,
      });
      const recent = data.data.filter(
        (t) => !t.attributes.is_anomalous && hoursBetween(t.attributes.block_timestamp, now) <= 24,
      );
      const s = src(`Large Solana trades (>$${threshold.toLocaleString("en-US")}, 24h): ${target.symbol}`, endpoint, gtPage);
      let buyUsd = 0;
      let sellUsd = 0;
      for (const t of recent) {
        const v = toNum(t.attributes.volume_in_usd) ?? 0;
        if (t.attributes.kind === "buy") buyUsd += v;
        else sellUsd += v;
      }
      ledger.add(s.id, "whales.threshold_usd", "Large-trade threshold", threshold, "usd");
      ledger.add(s.id, "whales.count_24h", "Large trades in 24h", recent.length, "count");
      ledger.add(s.id, "whales.buy_usd_24h", "Large buys in 24h (USD)", round(buyUsd, 0), "usd");
      ledger.add(s.id, "whales.sell_usd_24h", "Large sells in 24h (USD)", round(sellUsd, 0), "usd");
      ledger.add(s.id, "whales.net_usd_24h", "Net large-trade flow in 24h (buys minus sells)", round(buyUsd - sellUsd, 0), "usd");
    });
  }

  return { target, ledger, gaps, investigatedAt: now.toISOString() };
}

function closest(series: Array<[number, number]>, t: number): [number, number] | undefined {
  let best: [number, number] | undefined;
  for (const p of series) if (!best || Math.abs(p[0] - t) < Math.abs(best[0] - t)) best = p;
  return best;
}

function hoursBetween(iso: string, now: Date): number {
  return (now.getTime() - new Date(iso).getTime()) / 3_600_000;
}

export function round(n: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}
