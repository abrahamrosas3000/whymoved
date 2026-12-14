import { config } from "@whymoved/core";
import { publicUrl, telegramBot, webhookSecret } from "./telegram";

export async function startTelegram() {
  const b = telegramBot();
  const url = publicUrl();
  if (!b || !config.telegram.token) return;
  if (!url?.startsWith("https://")) {
    console.warn("[telegram] No public https URL (set PUBLIC_WEB_URL); webhook not registered.");
    return;
  }
  await b.bot.api.setWebhook(`${url}/api/telegram`, {
    secret_token: webhookSecret(config.telegram.token),
    allowed_updates: ["message"],
    drop_pending_updates: false,
  });
  await b.setCommands();
  await b.bot.api.setChatMenuButton({ menu_button: { type: "commands" } }).catch(() => {});
  const every = config.agent.workerIntervalMin * 60_000;
  setInterval(() => void b.scanAndNotify().catch((e) => console.error("[scan]", e)), every).unref();
  console.log(`[telegram] webhook set to ${url}/api/telegram; wallet alerts every ${config.agent.workerIntervalMin} min`);
}
