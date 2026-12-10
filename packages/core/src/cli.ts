import { CoinGeckoClient } from "./coingecko/client.ts";
import { solanaMarketMovers, walletMovers } from "./agent/detect.ts";
import { fmtPct, fmtUsd } from "./agent/format.ts";
import { explainMove } from "./agent/pipeline.ts";
import { renderPlain } from "./render.ts";
import { isSolanaAddress } from "./solana/address.ts";
import { Store } from "./store/db.ts";

const USAGE = `WhyMoved CLI

  why <coin-id | ticker | solana-mint> [--json] [--no-anchor]   explain a token's 24h move
  movers [--threshold 10]                                       biggest Solana-ecosystem movers now
  wallet <solana-wallet> [--explain]                            movers among a wallet's holdings
`;

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const flags = new Set(rest.filter((a) => a.startsWith("--")));
  const args = rest.filter((a) => !a.startsWith("--"));
  const cg = new CoinGeckoClient();

  switch (cmd) {
    case "why": {
      const input = args.join(" ").trim();
      if (!input) return fail(USAGE);
      const note = await explainMove(cg, input, {
        anchor: flags.has("--no-anchor") ? false : undefined,
        onProgress: (s) => process.stderr.write(`· ${s}\n`),
      });
      new Store().saveNote(note);
      console.log(flags.has("--json") ? JSON.stringify(note, null, 2) : renderPlain(note));
      return;
    }
    case "movers": {
      const t = numFlag(rest, "--threshold");
      const movers = await solanaMarketMovers(cg, { threshold: t });
      if (movers.length === 0) return console.log("No Solana-ecosystem token moved past the threshold with enough volume.");
      for (const m of movers) {
        console.log(`${m.symbol.padEnd(10)} ${fmtPct(m.change24hPct).padStart(8)}  vol ${fmtUsd(m.volume24hUsd ?? 0).padStart(9)}  ${m.coinId}`);
      }
      console.log("\nData provided by CoinGecko");
      return;
    }
    case "wallet": {
      const wallet = args[0];
      if (!wallet || !isSolanaAddress(wallet)) return fail("Give a valid Solana wallet address.");
      const { movers, totalUsd, holdings } = await walletMovers(cg, wallet);
      console.log(`Wallet holds ${holdings} tokens worth ${fmtUsd(totalUsd ?? 0)}. Movers: ${movers.length}`);
      for (const m of movers) console.log(`  ${m.symbol.padEnd(10)} ${fmtPct(m.change24hPct).padStart(8)}  held ${fmtUsd(m.heldUsd ?? 0)}`);
      if (flags.has("--explain")) {
        const store = new Store();
        for (const m of movers.slice(0, 3)) {
          const note = await explainMove(cg, m.coinId ?? m.solanaAddress!, { onProgress: (s) => process.stderr.write(`· ${s}\n`) });
          store.saveNote(note);
          console.log(`\n${"─".repeat(60)}\n${renderPlain(note, { facts: false })}`);
        }
      }
      return;
    }
    default:
      return fail(USAGE);
  }
}

function numFlag(argv: string[], name: string): number | undefined {
  const i = argv.indexOf(name);
  const v = i >= 0 ? Number(argv[i + 1]) : NaN;
  return Number.isFinite(v) ? v : undefined;
}

function fail(msg: string) {
  console.error(msg);
  process.exitCode = 1;
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
