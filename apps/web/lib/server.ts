import "server-only";
import { CoinGeckoClient, Store } from "@whymoved/core";

// One client (with its cache) and one DB handle per server process.
const g = globalThis as unknown as { __wm?: { cg: CoinGeckoClient; store: Store } };
export function services() {
  g.__wm ??= { cg: new CoinGeckoClient(), store: new Store() };
  return g.__wm;
}

/** Tiny per-IP rate limit for endpoints that spend API credits. */
const hits = new Map<string, number[]>();
export function rateLimited(ip: string, max = 8, windowMs = 60_000): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < windowMs);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > max;
}
