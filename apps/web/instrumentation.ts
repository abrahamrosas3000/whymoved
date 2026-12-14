// Runs once when the server starts. With TELEGRAM_BOT_TOKEN set, it points the
// Telegram webhook at this deployment and starts wallet-alert scans, so the bot
// and the website share one process, one database and one feed of notes.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (!process.env.TELEGRAM_BOT_TOKEN) return;
  const { startTelegram } = await import("./lib/telegram-start");
  await startTelegram().catch((e) => console.error("[telegram] startup failed:", e instanceof Error ? e.message : e));
}
