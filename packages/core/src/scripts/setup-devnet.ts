// Creates (or reuses) a devnet keypair for anchoring note hashes, and funds it with an airdrop.
// Usage: npm run setup:devnet
import { Connection, Keypair, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { config, repoRoot } from "../config.ts";

const path = config.solana.memoKeypairPath || resolve(repoRoot, "keys/memo-devnet.json");
let kp: Keypair;
if (existsSync(path)) {
  kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path, "utf8")) as number[]));
  console.log(`Using existing keypair ${path}`);
} else {
  mkdirSync(dirname(path), { recursive: true });
  kp = Keypair.generate();
  writeFileSync(path, JSON.stringify(Array.from(kp.secretKey)), { mode: 0o600 });
  console.log(`Created keypair ${path} (git-ignored)`);
}
console.log(`Address: ${kp.publicKey.toBase58()}`);

if (config.solana.cluster === "mainnet-beta") {
  console.log("Mainnet: fund this address yourself (each memo costs ~0.000005 SOL).");
  process.exit(0);
}
const connection = new Connection(config.solana.rpcUrl, "confirmed");
const before = await connection.getBalance(kp.publicKey);
if (before >= 0.01 * LAMPORTS_PER_SOL) {
  console.log(`Balance ${before / LAMPORTS_PER_SOL} SOL: enough for thousands of memos.`);
} else {
  try {
    const sig = await connection.requestAirdrop(kp.publicKey, LAMPORTS_PER_SOL / 2);
    await connection.confirmTransaction(sig, "confirmed");
    console.log(`Airdropped. Balance ${(await connection.getBalance(kp.publicKey)) / LAMPORTS_PER_SOL} SOL`);
  } catch (err) {
    console.log(`Airdrop failed (${err instanceof Error ? err.message.slice(0, 120) : err}).`);
    console.log(`Fund it at https://faucet.solana.com with the address above.`);
  }
}
console.log(`\nSet SOLANA_MEMO_KEYPAIR=${path.replace(`${repoRoot}/`, "./")} in .env`);
