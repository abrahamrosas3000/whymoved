import "server-only";
import { createHash } from "node:crypto";
import { config, createWhyBot } from "@whymoved/core";
import { services } from "@/lib/server";

/** Public base URL. Render sets RENDER_EXTERNAL_URL on its own; PUBLIC_WEB_URL overrides it. */
export function publicUrl(): string | undefined {
  return (process.env.PUBLIC_WEB_URL || process.env.RENDER_EXTERNAL_URL || "").replace(/\/$/, "") || undefined;
}

/** Secret Telegram echoes back in a header, so only Telegram can post to the webhook. Derived, never stored. */
export function webhookSecret(token: string): string {
  return createHash("sha256").update(`whymoved-webhook:${token}`).digest("hex").slice(0, 48);
}

type BotBundle = ReturnType<typeof createWhyBot> & { username?: string };
const g = globalThis as unknown as { __wmBot?: BotBundle | null };

/** The bot, or null when TELEGRAM_BOT_TOKEN is not set. Shares the web app's DB and CoinGecko client. */
export function telegramBot(): BotBundle | null {
  if (g.__wmBot !== undefined) return g.__wmBot;
  const token = config.telegram.token;
  if (!token) return (g.__wmBot = null);
  const { cg, store } = services();
  g.__wmBot = createWhyBot({ token, cg, store, webUrl: publicUrl() });
  return g.__wmBot;
}

/** The bot's @username for t.me links, looked up once. */
export async function botUsername(): Promise<string | undefined> {
  const b = telegramBot();
  if (!b) return undefined;
  if (b.username) return b.username;
  try {
    await b.bot.init();
    b.username = b.bot.botInfo.username;
  } catch {
    return undefined;
  }
  return b.username;
}
