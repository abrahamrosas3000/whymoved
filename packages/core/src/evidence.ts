/**
 * The evidence ledger is what keeps WhyMoved grounded.
 *
 * Every API call made while investigating a move is recorded as a Source, and
 * every number the agent may use is recorded as a Fact pointing at the Source
 * it came from. The writer (Claude or the template) may only cite facts by id,
 * and the validator rejects any number in the final note that is not a fact.
 */

export interface Source {
  id: string; // "S1", "S2", ...
  label: string; // human label, e.g. "Coin data: jupiter-exchange-solana"
  endpoint: string; // API path + query, never includes the API key
  docsUrl?: string; // CoinGecko docs page for that endpoint
  webUrl?: string; // public page a reader can open to check the figure
  fetchedAt: string; // ISO timestamp
}

/** pct = a level (e.g. 64% of supply); pct_change = a signed change; pp = percentage points. */
export type FactUnit = "usd" | "pct" | "pct_change" | "pp" | "count" | "ratio" | "text" | "datetime";

export interface Fact {
  id: string; // "F1", "F2", ...
  key: string; // machine key, e.g. "price.change_24h_pct"
  label: string; // human label
  value: number | string;
  unit: FactUnit;
  sourceId: string;
}

export class Ledger {
  readonly sources: Source[] = [];
  readonly facts: Fact[] = [];

  addSource(s: Omit<Source, "id" | "fetchedAt"> & { fetchedAt?: string }): Source {
    const source: Source = {
      ...s,
      id: `S${this.sources.length + 1}`,
      fetchedAt: s.fetchedAt ?? new Date().toISOString(),
    };
    this.sources.push(source);
    return source;
  }

  /** Records a fact. Null/undefined/NaN values are skipped (returns undefined). */
  add(
    sourceId: string,
    key: string,
    label: string,
    value: number | string | null | undefined,
    unit: FactUnit,
  ): Fact | undefined {
    if (value === null || value === undefined) return undefined;
    if (typeof value === "number" && !Number.isFinite(value)) return undefined;
    if (!this.sources.some((s) => s.id === sourceId)) {
      throw new Error(`Unknown source ${sourceId} for fact ${key}`);
    }
    const fact: Fact = { id: `F${this.facts.length + 1}`, key, label, value, unit, sourceId };
    this.facts.push(fact);
    return fact;
  }

  get(key: string): Fact | undefined {
    return this.facts.find((f) => f.key === key);
  }

  num(key: string): number | undefined {
    const f = this.get(key);
    return typeof f?.value === "number" ? f.value : undefined;
  }

  byPrefix(prefix: string): Fact[] {
    return this.facts.filter((f) => f.key.startsWith(prefix));
  }

  toJSON() {
    return { sources: this.sources, facts: this.facts };
  }
}

/** Parses CoinGecko's stringly-typed decimals ("12.34") into numbers. */
export function toNum(v: unknown): number | undefined {
  if (v === null || v === undefined || v === "") return undefined;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : undefined;
}
