import { config as loadDotenv } from "dotenv";
import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";

/** The monorepo root (the package.json with "workspaces"), so paths work from any workspace. */
function findRepoRoot(start = process.cwd()): string {
  let dir = start;
  for (;;) {
    const pkg = resolve(dir, "package.json");
    if (existsSync(pkg)) {
      try {
        if (JSON.parse(readFileSync(pkg, "utf8")).workspaces) return dir;
      } catch {
        /* keep walking */
      }
    }
    const up = dirname(dir);
    if (up === dir) return start;
    dir = up;
  }
}

export const repoRoot = findRepoRoot();
const envFile = resolve(repoRoot, ".env");
if (existsSync(envFile)) loadDotenv({ path: envFile, quiet: true });

const fromRoot = (p: string) => (p && !isAbsolute(p) && p !== ":memory:" ? resolve(repoRoot, p) : p);

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new Error(`${name} must be a number, got "${raw}"`);
  return n;
}

function str(name: string, fallback = ""): string {
  const raw = process.env[name];
  return raw === undefined || raw === "" ? fallback : raw;
}

export type CoinGeckoPlan = "pro" | "demo";

export const config = {
  coingecko: {
    apiKey: str("COINGECKO_API_KEY"),
    plan: (str("COINGECKO_PLAN", "pro") === "demo" ? "demo" : "pro") as CoinGeckoPlan,
  },
  anthropic: {
    apiKey: str("ANTHROPIC_API_KEY"),
    model: str("WHYMOVED_MODEL", "claude-opus-5-5"),
  },
  telegram: {
    token: str("TELEGRAM_BOT_TOKEN"),
  },
  solana: {
    cluster: str("SOLANA_CLUSTER", "devnet"),
    rpcUrl: str("SOLANA_RPC_URL", str("SOLANA_CLUSTER", "devnet") === "mainnet-beta" ? "https://api.mainnet-beta.solana.com" : "https://api.devnet.solana.com"),
    memoKeypairPath: fromRoot(str("SOLANA_MEMO_KEYPAIR")),
    /** Create the anchoring keypair on first start if the file is missing (it never leaves the server's disk). */
    memoAutoCreate: str("SOLANA_MEMO_AUTOCREATE") === "1",
    /** Priority fee in micro-lamports per compute unit; the memo is given 100k units, so 2000 adds ~200 lamports. */
    priorityMicroLamports: num("SOLANA_PRIORITY_MICROLAMPORTS", 2000),
  },
  agent: {
    moveThresholdPct: num("MOVE_THRESHOLD_PCT", 10),
    minVolumeUsd: num("MIN_VOLUME_USD", 250_000),
    workerIntervalMin: num("WORKER_INTERVAL_MIN", 15),
  },
  dbPath: fromRoot(str("DB_PATH", "data/whymoved.db")),
};

export type Config = typeof config;
