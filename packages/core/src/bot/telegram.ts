// Standalone bot (long polling), for running locally without the web app.
// In production the same bot runs inside the web app via webhook: see apps/web/instrumentation.ts.
import { CoinGeckoClient } from "../coingecko/client.ts";
import { config } from "../config.ts";
import { Store } from "../store/db.ts";
import { createWhyBot } from "./bot.ts";

if (!config.telegram.token) {
  console.error("TELEGRAM_BOT_TOKEN is not set. Create a bot with @BotFather and put the token in .env.");
  process.exit(1);
}

const { bot, scanAndNotify, setCommands } = createWhyBot({
  token: config.telegram.token,
  cg: new CoinGeckoClient(),
  store: new Store(),
  webUrl: process.env.PUBLIC_WEB_URL || undefined,
});

// Long polling and a webhook cannot both be active. This removes the web app's webhook;
// it is registered again the next time the web app starts.
await bot.api.deleteWebhook();
await setCommands();
setInterval(() => void scanAndNotify().catch((e) => console.error("[scan]", e)), config.agent.workerIntervalMin * 60_000);
console.log("WhyMoved bot running (long polling). Ctrl+C to stop.");
await bot.start();
