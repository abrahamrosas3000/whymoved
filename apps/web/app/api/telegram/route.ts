import { webhookCallback } from "grammy";
import { config } from "@whymoved/core";
import { telegramBot, webhookSecret } from "@/lib/telegram";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Telegram posts each bot update here. The handlers acknowledge fast and do the
// slow investigation afterwards, then send the note with a link back to this site.
export async function POST(req: Request) {
  const b = telegramBot();
  if (!b || !config.telegram.token) return new Response("Telegram bot not configured", { status: 404 });
  const secret = webhookSecret(config.telegram.token);
  if (req.headers.get("x-telegram-bot-api-secret-token") !== secret) return new Response("Unauthorized", { status: 401 });
  const handle = webhookCallback(b.bot, "std/http", { secretToken: secret });
  return handle(req);
}
