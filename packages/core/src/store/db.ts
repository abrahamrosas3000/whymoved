import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { config } from "../config.ts";
import type { Note } from "../agent/note.ts";

export interface Watch {
  chatId: string; // Telegram chat id, or "web:<wallet>" for web-only watchers
  wallet: string;
  createdAt: string;
}

export class Store {
  private db: DatabaseSync;

  constructor(path = config.dbPath) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS notes (
        id TEXT PRIMARY KEY,
        coin_key TEXT NOT NULL,
        symbol TEXT NOT NULL,
        created_at TEXT NOT NULL,
        verdict TEXT NOT NULL,
        move_pct REAL,
        json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS notes_coin ON notes (coin_key, created_at);
      CREATE INDEX IF NOT EXISTS notes_created ON notes (created_at);
      CREATE TABLE IF NOT EXISTS watches (
        chat_id TEXT NOT NULL,
        wallet TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (chat_id, wallet)
      );
      CREATE TABLE IF NOT EXISTS deliveries (
        chat_id TEXT NOT NULL,
        note_id TEXT NOT NULL,
        PRIMARY KEY (chat_id, note_id)
      );
    `);
  }

  saveNote(note: Note): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO notes (id, coin_key, symbol, created_at, verdict, move_pct, json) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        note.id,
        coinKey(note.target),
        note.target.symbol,
        note.createdAt,
        note.analysis.verdict,
        note.analysis.move24hPct ?? null,
        JSON.stringify(note),
      );
  }

  getNote(id: string): Note | undefined {
    const row = this.db.prepare(`SELECT json FROM notes WHERE id = ?`).get(id) as { json: string } | undefined;
    return row ? (JSON.parse(row.json) as Note) : undefined;
  }

  recentNotes(limit = 50): Note[] {
    const rows = this.db.prepare(`SELECT json FROM notes ORDER BY created_at DESC LIMIT ?`).all(limit) as Array<{ json: string }>;
    return rows.map((r) => JSON.parse(r.json) as Note);
  }

  /** Latest note for a coin newer than `sinceIso`, used to avoid re-explaining the same move. */
  latestNoteFor(target: Note["target"], sinceIso: string): Note | undefined {
    const row = this.db
      .prepare(`SELECT json FROM notes WHERE coin_key = ? AND created_at >= ? ORDER BY created_at DESC LIMIT 1`)
      .get(coinKey(target), sinceIso) as { json: string } | undefined;
    return row ? (JSON.parse(row.json) as Note) : undefined;
  }

  addWatch(chatId: string, wallet: string): void {
    this.db.prepare(`INSERT OR IGNORE INTO watches (chat_id, wallet, created_at) VALUES (?, ?, ?)`).run(chatId, wallet, new Date().toISOString());
  }

  removeWatch(chatId: string, wallet?: string): number {
    const r = wallet
      ? this.db.prepare(`DELETE FROM watches WHERE chat_id = ? AND wallet = ?`).run(chatId, wallet)
      : this.db.prepare(`DELETE FROM watches WHERE chat_id = ?`).run(chatId);
    return Number(r.changes);
  }

  watches(chatId?: string): Watch[] {
    const rows = (
      chatId
        ? this.db.prepare(`SELECT chat_id, wallet, created_at FROM watches WHERE chat_id = ?`).all(chatId)
        : this.db.prepare(`SELECT chat_id, wallet, created_at FROM watches`).all()
    ) as Array<{ chat_id: string; wallet: string; created_at: string }>;
    return rows.map((r) => ({ chatId: r.chat_id, wallet: r.wallet, createdAt: r.created_at }));
  }

  /** Returns true the first time a note is marked delivered to a chat. */
  markDelivered(chatId: string, noteId: string): boolean {
    const r = this.db.prepare(`INSERT OR IGNORE INTO deliveries (chat_id, note_id) VALUES (?, ?)`).run(chatId, noteId);
    return Number(r.changes) > 0;
  }
}

function coinKey(t: Note["target"]): string {
  return t.coinId ?? `solana:${t.solanaAddress}`;
}
