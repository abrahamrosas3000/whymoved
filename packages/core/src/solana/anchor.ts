import { ComputeBudgetProgram, Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, Transaction, TransactionInstruction } from "@solana/web3.js";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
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
  const path = config.solana.memoKeypairPath;
  return Boolean(path && (existsSync(path) || config.solana.memoAutoCreate));
}

let cachedPayer: Keypair | undefined;
function payer(): Keypair {
  if (cachedPayer) return cachedPayer;
  const path = config.solana.memoKeypairPath;
  if (!path) throw new Error("SOLANA_MEMO_KEYPAIR is not set");
  if (!existsSync(path)) {
    if (!config.solana.memoAutoCreate) throw new Error(`Keypair file not found: ${path}`);
    // Generated on the server's own disk; the secret is never printed or sent anywhere.
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(Array.from(Keypair.generate().secretKey)), { mode: 0o600 });
  }
  cachedPayer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path, "utf8")) as number[]));
  return cachedPayer;
}

/** A memo transaction costs the 5,000-lamport base fee plus a small priority fee. Keep enough for that. */
const MIN_LAMPORTS = 10_000;
/** The Memo program logs the memo and checks signers; ~100 bytes needs well over 20k units. */
const MEMO_CU_LIMIT = 100_000;
let statusCache: { at: number; value: AnchorStatus } | undefined;

export interface AnchorStatus {
  enabled: boolean;
  cluster: string;
  address?: string;
  balanceSol?: number;
  /** Funded and ready to record notes. */
  ready: boolean;
  /** Rough number of notes the balance still pays for. */
  notesLeft?: number;
}

export async function anchorStatus(): Promise<AnchorStatus> {
  const cluster = config.solana.cluster;
  if (!anchoringEnabled()) return { enabled: false, cluster, ready: false };
  if (statusCache && Date.now() - statusCache.at < 60_000) return statusCache.value;
  const kp = payer();
  let value: AnchorStatus = { enabled: true, cluster, address: kp.publicKey.toBase58(), ready: false };
  try {
    const lamports = await new Connection(config.solana.rpcUrl, "confirmed").getBalance(kp.publicKey);
    const perNote = 5_000 + Math.ceil((MEMO_CU_LIMIT * config.solana.priorityMicroLamports) / 1_000_000);
    value = { ...value, balanceSol: lamports / LAMPORTS_PER_SOL, ready: lamports >= MIN_LAMPORTS, notesLeft: Math.floor(lamports / perNote) };
  } catch {
    /* RPC unreachable: report not ready */
  }
  statusCache = { at: Date.now(), value };
  return value;
}

const withTimeout = <T>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error("confirmation timeout")), ms))]);

/**
 * Writes "whymoved:v1:<noteId>:<sha256>" to Solana with the Memo program.
 * Anyone can later recompute the note's hash and compare it with the memo,
 * proving the note (and every figure in it) was not edited after publication.
 * Cost on mainnet: about 0.0000052 SOL per note (the memo uses ~45k compute units).
 */
export async function anchorNote(noteId: string, hash: string): Promise<{ cluster: string; signature: string; explorerUrl: string }> {
  const kp = payer();
  const connection = new Connection(config.solana.rpcUrl, "confirmed");
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const tx = new Transaction({ feePayer: kp.publicKey, blockhash, lastValidBlockHeight }).add(
    ComputeBudgetProgram.setComputeUnitLimit({ units: MEMO_CU_LIMIT }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: config.solana.priorityMicroLamports }),
    new TransactionInstruction({
      programId: MEMO_PROGRAM_ID,
      keys: [{ pubkey: kp.publicKey, isSigner: true, isWritable: false }],
      data: Buffer.from(memoText(noteId, hash), "utf8"),
    }),
  );
  tx.sign(kp);
  const signature = await connection.sendRawTransaction(tx.serialize(), { maxRetries: 5 });
  try {
    const res = await withTimeout(connection.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, "confirmed"), 20_000);
    if (res.value.err) throw new Error(`transaction failed: ${JSON.stringify(res.value.err)}`);
  } catch (err) {
    // A slow confirmation still usually lands; keep the signature so Verify can check it later.
    if (!(err instanceof Error && err.message === "confirmation timeout")) throw err;
  }
  statusCache = undefined;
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
