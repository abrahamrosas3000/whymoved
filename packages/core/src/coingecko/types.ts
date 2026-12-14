// Minimal shapes of the CoinGecko responses WhyMoved reads.
// Only fields we use are typed; everything is optional where the API may omit it.

export interface CoinDetail {
  id: string;
  symbol: string;
  name: string;
  categories?: string[];
  platforms?: Record<string, string | null>;
  image?: { small?: string; large?: string };
  market_cap_rank?: number | null;
  market_data?: {
    current_price?: { usd?: number };
    market_cap?: { usd?: number };
    total_volume?: { usd?: number };
    price_change_percentage_24h?: number | null;
    price_change_percentage_7d?: number | null;
    price_change_percentage_1h_in_currency?: { usd?: number };
  };
}

export interface MarketChart {
  prices: Array<[number, number]>;
  total_volumes: Array<[number, number]>;
}

export interface CategoryMarket {
  id: string;
  name: string;
  market_cap: number | null;
  market_cap_change_24h: number | null;
  volume_24h: number | null;
}

export interface Insight {
  title: string;
  description: string;
  related_coin_ids: string[];
  posted_at: string;
}

export interface NewsItem {
  title: string;
  url: string;
  source_name?: string;
  author?: string;
  posted_at: string;
  type: string;
  related_coin_ids: string[];
}

export interface SimplePrice {
  [id: string]: { usd?: number; usd_24h_change?: number };
}

export interface SearchResult {
  coins: Array<{ id: string; name: string; symbol: string; market_cap_rank: number | null }>;
}

export interface MarketRow {
  id: string;
  symbol: string;
  name: string;
  image?: string;
  current_price: number | null;
  market_cap: number | null;
  market_cap_rank: number | null;
  total_volume: number | null;
  price_change_percentage_24h: number | null;
  price_change_percentage_1h_in_currency?: number | null;
  price_change_percentage_7d_in_currency?: number | null;
}

type Windowed<T> = Partial<Record<"m5" | "m15" | "m30" | "h1" | "h6" | "h24", T>>;

export interface OnchainPool {
  id: string;
  attributes: {
    address: string;
    name: string;
    pool_created_at: string | null;
    reserve_in_usd: string | null;
    base_token_price_usd: string | null;
    price_change_percentage?: Windowed<string>;
    volume_usd?: Windowed<string>;
    transactions?: Windowed<{ buys: number; sells: number; buyers?: number; sellers?: number }>;
  };
  relationships?: {
    base_token?: { data?: { id: string } };
    quote_token?: { data?: { id: string } };
    dex?: { data?: { id: string } };
  };
}

export interface OnchainTokenInfo {
  data: {
    attributes: {
      address: string;
      name: string;
      symbol: string;
      coingecko_coin_id: string | null;
      gt_score: number | null;
      holders?: {
        count: number | null;
        distribution_percentage?: { top_10?: string; "11_20"?: string; "21_40"?: string; rest?: string };
      } | null;
      mint_authority: string | null;
      freeze_authority: string | null;
      is_honeypot?: string | null;
    };
  };
}

export interface OnchainTrade {
  attributes: {
    block_timestamp: string;
    tx_hash: string;
    kind: "buy" | "sell";
    volume_in_usd: string;
    pool_address: string;
    pool_dex?: string;
    is_anomalous?: boolean;
  };
}

export interface WalletBalances {
  data: {
    attributes: {
      wallet_address: string;
      total_value_usd: string;
      balances: Array<{
        network: string;
        address: string;
        token_type: string;
        name: string;
        symbol: string;
        coingecko_coin_id: string | null;
        balance: string;
        price_usd: string | null;
        value_usd: string | null;
        h24_price_change_percentage: string | null;
        total_reserve_in_usd: string | null;
      }>;
    };
  };
}

export interface TickersResponse {
  tickers: Array<{
    base: string;
    target: string;
    market: { name: string; identifier: string };
    converted_volume?: { usd?: number };
    is_anomaly?: boolean;
    is_stale?: boolean;
  }>;
}
