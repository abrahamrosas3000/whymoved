import { Bot, GrammyError } from "grammy";
import type { CoinGeckoClient } from "../coingecko/client.ts";
import { config } from "../config.ts";
import { solanaMarketMovers, walletMovers } from "../agent/detect.ts";
import { fmtPct, fmtUsd } from "../agent/format.ts";
import { explainCached, isBusy } from "../agent/service.ts";
import { renderTelegram } from "../render.ts";
import { isSolanaAddress } from "../solana/address.ts";
import type { Store } from "../store/db.ts";
import { runScan } from "../worker.ts";

export interface WhyBotOptions {
  token: string;
  cg: CoinGeckoClient;
  store: Store;
  /** Public URL of the web app; replies link to /note/<id> there. */
  webUrl?: string;
}

export const BOT_COMMANDS = [
  { command: "why", description: "Explain a token's 24h move" },
  { command: "watch", description: "Alert me on my wallet's movers" },
  { command: "movers", description: "Top Solana movers now" },
  { command: "wallet", description: "My watched wallets" },
  { command: "unwatch", description: "Stop alerts" },
];

const short = (w: string) => `${w.slice(0, 4)}…${w.slice(-4)}`;
const errText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * The WhyMoved Telegram bot. The same handlers run under long polling (CLI) or
 * behind a webhook inside the web app, sharing its database and notes.
 */
export function createWhyBot({ token, cg, store, webUrl }: WhyBotOptions) {
  const bot = new Bot(token);
  const web = webUrl?.replace(/\/$/, "");
  const send = (chatId: string | number, html: string) =>
    bot.api.sendMessage(chatId, html, { parse_mode: "HTML", link_preview_options: { is_disabled: true } });

  const help = [
    "<b>WhyMoved</b> explains why a Solana token moved, citing every figure to CoinGecko data.",
    "",
    "/why &lt;ticker | coingecko-id | mint&gt; — explain a token's 24h move",
    "/watch &lt;solana-wallet&gt; — alert me when a token I hold moves",
    "/unwatch [wallet] — stop alerts",
    "/wallet — my watched wallets and their movers",
    "/movers — biggest Solana-ecosystem movers right now",
    ...(web ? ["", `Every note is also on the web with its sources: ${web}`] : []),
    "",
    "<i>Data provided by CoinGecko. Not financial advice.</i>",
  ].join("\n");

  // Investigations take a few seconds (longer with Claude), so they run after the
  // update is acknowledged; a webhook must answer Telegram quickly.
  const explainInBackground = (chatId: number, q: string, waitId: number) => {
    void (async () => {
      try {
        const { note } = await explainCached(cg, store, q);
        await send(chatId, renderTelegram(note, web));
      } catch (err) {
        await send(chatId, isBusy(err) ? err.message : `Couldn't explain ${q}: ${errText(err)}`).catch(() => {});
      } finally {
        await bot.api.deleteMessage(chatId, waitId).catch(() => {});
      }
    })();
  };

  bot.command(["start", "help"], async (ctx) => {
    // Deep link from the web: t.me/<bot>?start=note_<id> opens that note here.
    const m = /^note_([A-Za-z0-9_-]{4,40})$/.exec(ctx.match.trim());
    const note = m ? store.getNote(m[1]!) : undefined;
    if (note) return send(ctx.chat.id, renderTelegram(note, web));
    return ctx.reply(help, { parse_mode: "HTML", link_preview_options: { is_disabled: true } });
  });

  bot.command("why", async (ctx) => {
    const q = ctx.match.trim().slice(0, 64);
    if (!q) return ctx.reply("Usage: /why BONK  (or a CoinGecko id, or a Solana mint address)");
    const wait = await ctx.reply(`Looking into ${q}…`);
    explainInBackground(ctx.chat.id, q, wait.message_id);
  });

  bot.command("watch", async (ctx) => {
    const wallet = ctx.match.trim();
    if (!isSolanaAddress(wallet)) return ctx.reply("Send a Solana wallet address: /watch <address>");
    try {
      const { movers, holdings, totalUsd } = await walletMovers(cg, wallet);
      store.addWatch(String(ctx.chat.id), wallet);
      const lines = [
        `Watching <code>${short(wallet)}</code>: ${holdings} tokens, ${fmtUsd(totalUsd ?? 0)}.`,
        `I'll alert you when one moves more than ${config.agent.moveThresholdPct}% in 24h.`,
      ];
      if (movers.length) lines.push("", "Moving now:", ...movers.map((m) => `• ${m.symbol} ${fmtPct(m.change24hPct)} (held ${fmtUsd(m.heldUsd ?? 0)})`), "", "Use /why &lt;ticker&gt; for an explanation.");
      await send(ctx.chat.id, lines.join("\n"));
    } catch (err) {
      await ctx.reply(`Couldn't read that wallet: ${errText(err)}`);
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
      lines.push(`<code>${short(w.wallet)}</code>: ${movers.length ? movers.map((m) => `${m.symbol} ${fmtPct(m.change24hPct)}`).join(", ") : "no big movers"}`);
    }
    await send(ctx.chat.id, lines.join("\n"));
  });

  bot.command("movers", async (ctx) => {
    const movers = await solanaMarketMovers(cg, { limit: 8 });
    if (!movers.length) return ctx.reply("No Solana-ecosystem token moved past the threshold with enough volume.");
    const lines = movers.map((m) => `• <b>${m.symbol}</b> ${fmtPct(m.change24hPct)} · vol ${fmtUsd(m.volume24hUsd ?? 0)}`);
    const tail = web ? `Live feed: ${web}` : "";
    await send(ctx.chat.id, ["<b>Top Solana movers (24h)</b>", ...lines, "", "/why &lt;ticker&gt; to explain one.", tail, "<i>Data provided by CoinGecko</i>"].filter(Boolean).join("\n"));
  });

  bot.catch((err) => console.error("[bot]", err.error instanceof GrammyError ? err.error.description : err.error));

  /** Explain watched wallets' movers and push alerts. Market feed stays off to bound API and LLM spend. */
  async function scanAndNotify() {
    const { deliveries } = await runScan(cg, store, { marketLimit: 0 });
    for (const [chatId, notes] of deliveries) {
      for (const n of notes) await send(chatId, `🔔 A token you hold moved\n\n${renderTelegram(n, web)}`).catch((e) => console.error("[bot]", e));
    }
  }

  return { bot, scanAndNotify, setCommands: () => bot.api.setMyCommands(BOT_COMMANDS) };
}
