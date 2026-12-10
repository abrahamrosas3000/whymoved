import { pathToFileURL } from "node:url";
import { CoinGeckoClient } from "./coingecko/client.ts";
import { config } from "./config.ts";
import { solanaMarketMovers, walletMovers, type Mover } from "./agent/detect.ts";
import type { Note } from "./agent/note.ts";
import { explainMove } from "./agent/pipeline.ts";
import { Store } from "./store/db.ts";

/** Re-use a note for the same token if it is newer than this. */
const REUSE_HOURS = 6;
const MAX_PER_WALLET = 3;

export interface ScanResult {
  /** chatId -> new notes to deliver */
  deliveries: Map<string, Note[]>;
  marketNotes: Note[];
}

/**
 * One scan: for every watched wallet, explain holdings that moved past the threshold;
 * also explain the top Solana-ecosystem movers so the public feed stays fresh.
 */
export async function runScan(cg: CoinGeckoClient, store: Store, opts: { marketLimit?: number; log?: (s: string) => void } = {}): Promise<ScanResult> {
  const log = opts.log ?? ((s: string) => console.log(`[scan] ${s}`));
  const deliveries = new Map<string, Note[]>();
  const since = new Date(Date.now() - REUSE_HOURS * 3_600_000).toISOString();

  const explainOnce = async (m: Mover): Promise<Note | undefined> => {
    const target = { coinId: m.coinId, solanaAddress: m.solanaAddress, symbol: m.symbol, name: m.name };
    const cached = store.latestNoteFor(target, since);
    if (cached) return cached;
    try {
      const note = await explainMove(cg, m.coinId ?? m.solanaAddress!);
      store.saveNote(note);
      log(`explained ${note.target.symbol}: ${note.body.headline}`);
      return note;
    } catch (err) {
      log(`failed to explain ${m.symbol}: ${err instanceof Error ? err.message : String(err)}`);
      return undefined;
    }
  };

  const byWallet = new Map<string, string[]>();
  for (const w of store.watches()) byWallet.set(w.wallet, [...(byWallet.get(w.wallet) ?? []), w.chatId]);

  for (const [wallet, chats] of byWallet) {
    try {
      const { movers } = await walletMovers(cg, wallet);
      for (const m of movers.slice(0, MAX_PER_WALLET)) {
        const note = await explainOnce(m);
        if (!note) continue;
        for (const chat of chats) {
          if (store.markDelivered(chat, note.id)) deliveries.set(chat, [...(deliveries.get(chat) ?? []), note]);
        }
      }
    } catch (err) {
      log(`wallet ${wallet.slice(0, 6)}…: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const marketNotes: Note[] = [];
  const limit = opts.marketLimit ?? 5;
  if (limit > 0) {
    for (const m of await solanaMarketMovers(cg, { limit })) {
      const note = await explainOnce(m);
      if (note) marketNotes.push(note);
    }
  }
  return { deliveries, marketNotes };
}

// Standalone worker (no Telegram): keeps the web feed fresh.
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const cg = new CoinGeckoClient();
  const store = new Store();
  const tick = async () => {
    const r = await runScan(cg, store);
    console.log(`[scan] done: ${r.marketNotes.length} market notes, ${r.deliveries.size} chats with new notes`);
  };
  await tick();
  setInterval(() => void tick().catch((e) => console.error(e)), config.agent.workerIntervalMin * 60_000);
}
