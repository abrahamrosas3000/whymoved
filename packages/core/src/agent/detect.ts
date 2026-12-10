import { CoinGeckoClient } from "../coingecko/client.ts";
import type { MarketRow, WalletBalances } from "../coingecko/types.ts";
import { config } from "../config.ts";
import { toNum } from "../evidence.ts";

export interface Mover {
  coinId?: string;
  solanaAddress?: string;
  symbol: string;
  name: string;
  change24hPct: number;
  volume24hUsd?: number;
  /** Why this token was picked up. */
  reason: "wallet" | "solana_market";
  /** For wallet movers: USD value held. */
  heldUsd?: number;
}

/**
 * Tokens held by a Solana wallet that moved more than the threshold in 24h.
 * Uses CoinGecko's onchain wallet balances (Analyst+).
 */
export async function walletMovers(
  cg: CoinGeckoClient,
  wallet: string,
  threshold = config.agent.moveThresholdPct,
): Promise<{ movers: Mover[]; totalUsd?: number; holdings: number }> {
  const { data } = await cg.get<WalletBalances>(`/onchain/wallets/${wallet}/balances`, {
    networks: "solana",
    value_usd_min: 1,
    per_page: 100,
  });
  const a = data.data.attributes;
  const movers: Mover[] = [];
  for (const b of a.balances) {
    const ch = toNum(b.h24_price_change_percentage);
    if (ch === undefined || Math.abs(ch) < threshold) continue;
    // Skip dust and illiquid tokens: their moves are noise.
    if ((toNum(b.total_reserve_in_usd) ?? 0) < 20_000) continue;
    movers.push({
      coinId: b.coingecko_coin_id ?? undefined,
      solanaAddress: b.token_type === "native" ? undefined : b.address,
      symbol: b.symbol.toUpperCase(),
      name: b.name,
      change24hPct: ch,
      reason: "wallet",
      heldUsd: toNum(b.value_usd),
    });
  }
  movers.sort((x, y) => (y.heldUsd ?? 0) - (x.heldUsd ?? 0));
  return { movers, totalUsd: toNum(a.total_value_usd), holdings: a.balances.length };
}

/**
 * Biggest 24h movers in CoinGecko's "Solana Ecosystem" category,
 * filtered for real volume so a thin token's 5000% candle doesn't dominate.
 */
export async function solanaMarketMovers(
  cg: CoinGeckoClient,
  opts: { threshold?: number; minVolumeUsd?: number; limit?: number } = {},
): Promise<Mover[]> {
  const threshold = opts.threshold ?? config.agent.moveThresholdPct;
  const minVol = opts.minVolumeUsd ?? config.agent.minVolumeUsd;
  const rows: MarketRow[] = [];
  for (const page of [1, 2]) {
    const { data } = await cg.get<MarketRow[]>("/coins/markets", {
      vs_currency: "usd",
      category: "solana-ecosystem",
      order: "volume_desc",
      per_page: 250,
      page,
      price_change_percentage: "1h,24h,7d",
    });
    rows.push(...data);
  }
  return rows
    .filter((r) => r.price_change_percentage_24h !== null && Math.abs(r.price_change_percentage_24h) >= threshold)
    .filter((r) => (r.total_volume ?? 0) >= minVol)
    .sort((a, b) => Math.abs(b.price_change_percentage_24h!) - Math.abs(a.price_change_percentage_24h!))
    .slice(0, opts.limit ?? 10)
    .map((r) => ({
      coinId: r.id,
      symbol: r.symbol.toUpperCase(),
      name: r.name,
      change24hPct: r.price_change_percentage_24h!,
      volume24hUsd: r.total_volume ?? undefined,
      reason: "solana_market" as const,
    }));
}
