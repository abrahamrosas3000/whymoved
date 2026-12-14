import type { CoinGeckoClient } from "../coingecko/client.ts";
import type { Store } from "../store/db.ts";
import { resolveTarget } from "./investigate.ts";
import type { Note } from "./note.ts";
import { explainMove } from "./pipeline.ts";

/** At most this many investigations run at once per process (web + bot share it). */
const MAX_CONCURRENT = 3;
let running = 0;
const queue: Array<() => void> = [];

async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= MAX_CONCURRENT) await new Promise<void>((r) => queue.push(r));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    queue.shift()?.();
  }
}

export class BusyError extends Error {
  override name = "BusyError";
}
export const isBusy = (err: unknown): err is Error => err instanceof Error && err.name === "BusyError";

/**
 * Explain a token, reusing a note for the same token made in the last `reuseMinutes`.
 * Shared by the web API and the Telegram bot so both write to (and read from) one feed.
 */
export async function explainCached(
  cg: CoinGeckoClient,
  store: Store,
  query: string,
  opts: { reuseMinutes?: number; maxQueue?: number } = {},
): Promise<{ note: Note; reused: boolean }> {
  const target = await resolveTarget(cg, query);
  const since = new Date(Date.now() - (opts.reuseMinutes ?? 10) * 60_000).toISOString();
  const cached = store.latestNoteFor(target, since);
  if (cached) return { note: cached, reused: true };
  if (queue.length >= (opts.maxQueue ?? 10)) throw new BusyError("Busy right now, try again in a minute.");
  return withSlot(async () => {
    const again = store.latestNoteFor(target, since);
    if (again) return { note: again, reused: true };
    const note = await explainMove(cg, target);
    store.saveNote(note);
    return { note, reused: false };
  });
}
