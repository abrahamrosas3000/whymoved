import { Bot, GrammyError } from "grammy";
import { CoinGeckoClient } from "../coingecko/client.ts";
import { config } from "../config.ts";
import { solanaMarketMovers, walletMovers } from "../agent/detect.ts";
import { fmtPct, fmtUsd } from "../agent/format.ts";
import { explainMove } from "../agent/pipeline.ts";
import { renderTelegram } from "../render.ts";
import { isSolanaAddress } from "../solana/address.ts";
import { Store } from "../store/db.ts";
import { runScan } from "../worker.ts";

if (!config.telegram.token) {
  console.error("TELEGRAM_BOT_TOKEN is not set. Create a bot with @BotFather and put the token in .env.");
  process.exit(1);
}

const WEB_URL = process.env.PUBLIC_WEB_URL || undefined;
const bot = new Bot(config.telegram.token);
const cg = new CoinGeckoClient();
const store = new Store();

const HELP = [
  "<b>WhyMoved</b> explains why a Solana token moved, citing every figure to CoinGecko data.",
  "",
  "/why &lt;ticker | coingecko-id | mint&gt; — explain a token's 24h move",
  "/watch &lt;solana-wallet&gt; — alert me when a token I hold moves",
  "/unwatch [wallet] — stop alerts",
  "/wallet — my watched wallets and their movers",
  "/movers — biggest Solana-ecosystem movers right now",
  "",
  "<i>Data provided by CoinGecko. Not financial advice.</i>",
].join("\n");

const send = (chatId: string | number, html: string) =>
  bot.api.sendMessage(chatId, html, { parse_mode: "HTML", link_preview_options: { is_disabled: true } });

bot.command(["start", "help"], (ctx) => ctx.reply(HELP, { parse_mode: "HTML" }));

bot.command("why", async (ctx) => {
  const q = ctx.match.trim();
  if (!q) return ctx.reply("Usage: /why BONK  (or a CoinGecko id, or a Solana mint address)");
  const wait = await ctx.reply(`Looking into ${q}…`);
  try {
    const note = await explainMove(cg, q);
    store.saveNote(note);
    await send(ctx.chat.id, renderTelegram(note, WEB_URL));
  } catch (err) {
    await ctx.reply(`Couldn't explain ${q}: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    await ctx.api.deleteMessage(ctx.chat.id, wait.message_id).catch(() => {});
  }
});

bot.command("watch", async (ctx) => {
  const wallet = ctx.match.trim();
  if (!isSolanaAddress(wallet)) return ctx.reply("Send a Solana wallet address: /watch <address>");
  try {
    const { movers, holdings, totalUsd } = await walletMovers(cg, wallet);
    store.addWatch(String(ctx.chat.id), wallet);
    const lines = [
      `Watching <code>${wallet.slice(0, 4)}…${wallet.slice(-4)}</code>: ${holdings} tokens, ${fmtUsd(totalUsd ?? 0)}.`,
      `I'll alert you when one moves more than ${config.agent.moveThresholdPct}% in 24h.`,
    ];
    if (movers.length) lines.push("", "Moving now:", ...movers.map((m) => `• ${m.symbol} ${fmtPct(m.change24hPct)} (held ${fmtUsd(m.heldUsd ?? 0)})`), "", "Use /why <ticker> for an explanation.");
    await send(ctx.chat.id, lines.join("\n"));
  } catch (err) {
    await ctx.reply(`Couldn't read that wallet: ${err instanceof Error ? err.message : String(err)}`);
  }
});

bot.command("unwatch", (ctx) => {
  const wallet = ctx.match.trim() || undefined;
  const n = store.removeWatch(String(ctx.chat.id), wallet);
  return ctx.reply(n ? `Stopped watching ${n} wallet(s).` : "Nothing to remove.");
});

bot.command("wallet", async (ctx) => {
  const ws = store.watches(String(ctx.chat.id));
  if (!ws.length) return ctx.reply("No wallets watched. Use /watch <address>.");
  const lines: string[] = [];
  for (const w of ws) {
    const { movers } = await walletMovers(cg, w.wallet);
    lines.push(`<code>${w.wallet.slice(0, 4)}…${w.wallet.slice(-4)}</code>: ${movers.length ? movers.map((m) => `${m.symbol} ${fmtPct(m.change24hPct)}`).join(", ") : "no big movers"}`);
  }
  await send(ctx.chat.id, lines.join("\n"));
});

bot.command("movers", async (ctx) => {
  const movers = await solanaMarketMovers(cg, { limit: 8 });
  if (!movers.length) return ctx.reply("No Solana-ecosystem token moved past the threshold with enough volume.");
  const lines = movers.map((m) => `• <b>${m.symbol}</b> ${fmtPct(m.change24hPct)} · vol ${fmtUsd(m.volume24hUsd ?? 0)}`);
  await send(ctx.chat.id, ["<b>Top Solana movers (24h)</b>", ...lines, "", "/why &lt;ticker&gt; to explain one.", "<i>Data provided by CoinGecko</i>"].join("\n"));
});

bot.catch((err) => console.error("[bot]", err.error instanceof GrammyError ? err.error.description : err.error));

async function scanAndNotify() {
  const { deliveries } = await runScan(cg, store, { marketLimit: 0 });
  for (const [chatId, notes] of deliveries) {
    for (const n of notes) await send(chatId, `🔔 A token you hold moved\n\n${renderTelegram(n, WEB_URL)}`).catch((e) => console.error(e));
  }
}

await bot.api.setMyCommands([
  { command: "why", description: "Explain a token's 24h move" },
  { command: "watch", description: "Alert me on my wallet's movers" },
  { command: "movers", description: "Top Solana movers now" },
  { command: "wallet", description: "My watched wallets" },
  { command: "unwatch", description: "Stop alerts" },
]);
setInterval(() => void scanAndNotify().catch((e) => console.error("[scan]", e)), config.agent.workerIntervalMin * 60_000);
console.log("WhyMoved bot running. Ctrl+C to stop.");
await bot.start();
