import { Connection, Keypair, PublicKey, Transaction, TransactionInstruction, sendAndConfirmTransaction } from "@solana/web3.js";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { config } from "../config.ts";

export const MEMO_PROGRAM_ID = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
const PREFIX = "whymoved:v1";

/** Deterministic JSON (sorted keys) so the same note always hashes the same. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

export function sha256Hex(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

export function memoText(noteId: string, hash: string): string {
  return `${PREFIX}:${noteId}:${hash}`;
}

export function explorerTxUrl(signature: string, cluster = config.solana.cluster): string {
  return `https://explorer.solana.com/tx/${signature}${cluster === "mainnet-beta" ? "" : `?cluster=${cluster}`}`;
}

export function anchoringEnabled(): boolean {
  return Boolean(config.solana.memoKeypairPath && existsSync(config.solana.memoKeypairPath));
}

function loadKeypair(path: string): Keypair {
  const secret = JSON.parse(readFileSync(path, "utf8")) as number[];
  return Keypair.fromSecretKey(Uint8Array.from(secret));
}

/**
 * Writes "whymoved:v1:<noteId>:<sha256>" to Solana with the Memo program.
 * Anyone can later recompute the note's hash and compare it with the memo,
 * proving the note (and every figure in it) was not edited after publication.
 */
export async function anchorNote(noteId: string, hash: string): Promise<{ cluster: string; signature: string; explorerUrl: string }> {
  if (!anchoringEnabled()) throw new Error("SOLANA_MEMO_KEYPAIR is not set or the file does not exist");
  const payer = loadKeypair(config.solana.memoKeypairPath);
  const connection = new Connection(config.solana.rpcUrl, "confirmed");
  const ix = new TransactionInstruction({
    programId: MEMO_PROGRAM_ID,
    keys: [{ pubkey: payer.publicKey, isSigner: true, isWritable: false }],
    data: Buffer.from(memoText(noteId, hash), "utf8"),
  });
  const signature = await sendAndConfirmTransaction(connection, new Transaction().add(ix), [payer]);
  return { cluster: config.solana.cluster, signature, explorerUrl: explorerTxUrl(signature) };
}

/** Reads a transaction and checks that its memo matches the expected note hash. */
export async function verifyAnchor(signature: string, noteId: string, expectedHash: string): Promise<boolean> {
  const connection = new Connection(config.solana.rpcUrl, "confirmed");
  const tx = await connection.getParsedTransaction(signature, { maxSupportedTransactionVersion: 0 });
  const logs = tx?.meta?.logMessages ?? [];
  const wanted = memoText(noteId, expectedHash);
  return logs.some((l) => l.includes(wanted));
}
