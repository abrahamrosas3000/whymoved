import { config } from "../config.ts";

const BASES = {
  pro: "https://pro-api.coingecko.com/api/v3",
  demo: "https://api.coingecko.com/api/v3",
} as const;

const KEY_HEADER = {
  pro: "x-cg-pro-api-key",
  demo: "x-cg-demo-api-key",
} as const;

export class CoinGeckoError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly endpoint: string,
  ) {
    super(message);
    this.name = "CoinGeckoError";
    // Keep instanceof working when the class is down-leveled or bundled twice.
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** True for a CoinGecko "not found" error. Duck-typed: bundlers can break instanceof. */
export function isNotFound(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { status?: unknown }).status === 404;
}

type Params = Record<string, string | number | boolean | undefined>;

export interface CoinGeckoClientOptions {
  apiKey?: string;
  plan?: "pro" | "demo";
  /** Max concurrent requests. Analyst allows 500 req/min; stay polite. */
  concurrency?: number;
  /** In-memory cache TTL in ms for identical GETs. */
  cacheTtlMs?: number;
  fetchImpl?: typeof fetch;
}

/**
 * Thin, typed-at-call-site CoinGecko client.
 * - Sends the key in a header (never in the URL), so logged endpoints are key-free.
 * - Retries 429/5xx with backoff, caches identical GETs briefly, limits concurrency.
 */
export class CoinGeckoClient {
  readonly plan: "pro" | "demo";
  private readonly apiKey: string;
  private readonly base: string;
  private readonly cache = new Map<string, { at: number; data: unknown }>();
  private readonly cacheTtlMs: number;
  private readonly fetchImpl: typeof fetch;
  private active = 0;
  private readonly queue: Array<() => void> = [];
  private readonly concurrency: number;

  constructor(opts: CoinGeckoClientOptions = {}) {
    this.plan = opts.plan ?? config.coingecko.plan;
    this.apiKey = opts.apiKey ?? config.coingecko.apiKey;
    this.base = BASES[this.plan];
    this.cacheTtlMs = opts.cacheTtlMs ?? 60_000;
    this.concurrency = opts.concurrency ?? 6;
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  /** Builds "path?query" with params sorted, for stable cache keys and readable sources. */
  static endpoint(path: string, params: Params = {}): string {
    const qs = Object.entries(params)
      .filter(([, v]) => v !== undefined && v !== "")
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
      .join("&");
    return qs ? `${path}?${qs}` : path;
  }

  async get<T>(path: string, params: Params = {}): Promise<{ data: T; endpoint: string }> {
    const endpoint = CoinGeckoClient.endpoint(path, params);
    const hit = this.cache.get(endpoint);
    if (hit && Date.now() - hit.at < this.cacheTtlMs) return { data: hit.data as T, endpoint };

    const data = await this.withSlot(() => this.fetchWithRetry<T>(endpoint));
    this.cache.set(endpoint, { at: Date.now(), data });
    return { data, endpoint };
  }

  private async fetchWithRetry<T>(endpoint: string, attempt = 0): Promise<T> {
    const headers: Record<string, string> = { accept: "application/json" };
    // When the key is injected by a proxy (e.g. cloud sandboxes) the env var may be a placeholder.
    if (this.apiKey) headers[KEY_HEADER[this.plan]] = this.apiKey;

    let res: Response;
    try {
      res = await this.fetchImpl(`${this.base}${endpoint}`, { headers });
    } catch (err) {
      if (attempt < 3) {
        await sleep(500 * 2 ** attempt);
        return this.fetchWithRetry<T>(endpoint, attempt + 1);
      }
      throw new CoinGeckoError(`Network error calling ${endpoint}: ${String(err)}`, 0, endpoint);
    }

    if (res.status === 429 || res.status >= 500) {
      if (attempt < 4) {
        const retryAfter = Number(res.headers.get("retry-after"));
        await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 750 * 2 ** attempt);
        return this.fetchWithRetry<T>(endpoint, attempt + 1);
      }
    }
    if (!res.ok) {
      const body = (await res.text()).slice(0, 300);
      throw new CoinGeckoError(`CoinGecko ${res.status} on ${endpoint}: ${body}`, res.status, endpoint);
    }
    return (await res.json()) as T;
  }

  private async withSlot<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.concurrency) {
      await new Promise<void>((resolve) => this.queue.push(resolve));
    }
    this.active++;
    try {
      return await fn();
    } finally {
      this.active--;
      this.queue.shift()?.();
    }
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Docs page for an endpoint path, used to make sources clickable. */
export function docsUrlFor(path: string): string | undefined {
  const table: Array<[RegExp, string]> = [
    [/^\/coins\/top_gainers_losers/, "coins-top-gainers-losers"],
    [/^\/coins\/markets/, "coins-markets"],
    [/^\/coins\/categories$/, "coins-categories"],
    [/^\/coins\/[^/]+\/contract\//, "coins-contract-address"],
    [/^\/coins\/[^/]+\/market_chart/, "coins-id-market-chart"],
    [/^\/coins\/[^/]+\/tickers/, "coins-id-tickers"],
    [/^\/coins\/[^/]+$/, "coins-id"],
    [/^\/simple\/price/, "simple-price"],
    [/^\/insights/, "insights"],
    [/^\/news/, "news"],
    [/^\/search$/, "search-data"],
    [/^\/onchain\/networks\/[^/]+\/tokens\/[^/]+\/info/, "token-info-contract-address"],
    [/^\/onchain\/networks\/[^/]+\/tokens\/[^/]+\/pools/, "top-pools-contract-address"],
    [/^\/onchain\/networks\/[^/]+\/tokens\/[^/]+\/trades/, "token-trades-contract-address"],
    [/^\/onchain\/networks\/[^/]+\/tokens\/[^/]+\/top_holders/, "top-token-holders-token-address"],
    [/^\/onchain\/networks\/[^/]+\/trending_pools/, "trending-pools-network"],
    [/^\/onchain\/networks\/[^/]+\/new_pools/, "latest-pools-network"],
    [/^\/onchain\/wallets\/[^/]+\/balances/, "wallet-token-balances"],
  ];
  const hit = table.find(([re]) => re.test(path));
  return hit ? `https://docs.coingecko.com/reference/${hit[1]}` : undefined;
}
