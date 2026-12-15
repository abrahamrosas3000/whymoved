# WhyMoved

**A grounded "why did it move?" agent for Solana tokens, built on CoinGecko data.**

When a token you hold jumps or dumps, WhyMoved investigates and writes a short note explaining the most likely reason. Every figure in the note is cited to a fact (`[F12]`), every fact links to the CoinGecko API call it came from, and a validator rejects any note containing a number that isn't in the data. Each note's hash can be anchored on Solana, so anyone can verify it wasn't edited afterwards.

> Built for the CoinGecko × Superteam hackathon, **Long Tail: AI Agents** track. New project, built from 1 Dec 2026.

**Live app:** https://whymoved.onrender.com · **Telegram:** [@whymoved_sol_bot](https://t.me/whymoved_sol_bot), run by the same deployment (see [Telegram](#telegram-bot-same-app-same-notes)).

![Home](docs/home.png)

**Demo video (1:40):** [`docs/whymoved-demo.mp4`](docs/whymoved-demo.mp4), a narrated recording of the live app.

## What's original here

WhyMoved was written from scratch for this hackathon (no template or Builder Kit recipe code). What it adds beyond "ask an LLM about a token":

- **Evidence ledger + validator:** every API response becomes a source, every number a fact; notes that cite unknown facts or contain numbers not in the data are rejected.
- **Deterministic attribution:** code separates market, sector, news, venue (CEX vs Solana DEX, and which exchange) and onchain flows before any text is written, and says "no clear driver" when that is the honest answer.
- **Proof on Solana:** each answer's hash is recorded with the Memo program for ~0.000005 SOL and can be re-verified.
- **One agent, two surfaces:** the Telegram bot runs inside the web app via webhook, sharing notes, the feed and wallet alerts.

## What it does

1. **Detects** moves: tokens in your connected Solana wallet that moved more than a threshold (default 10%) in 24h, plus the biggest movers in the Solana ecosystem.
2. **Investigates** each move, recording every API response as a *source* and every usable number as a *fact*:
   - Price action, market cap and volume vs its own 7-day baseline
   - Market backdrop (SOL, BTC)
   - How the token's **categories** moved (was it the whole sector?)
   - **CoinGecko AI Coin Insights** and **news** from the last 72h
   - Solana onchain: holder concentration, mint/freeze authority, GeckoTerminal trust score, DEX pools (including **pools created in the last 7 days**), buy/sell imbalance, and **large trades**
   - Where the volume traded: Solana DEXes vs centralized exchanges, and which exchange led
3. **Analyzes** the signals deterministically: which driver accounts for the most of the move (market, sector, catalyst, onchain flows), plus risk flags. Moves under 3% are called what they are: not a move.
4. **Writes** the note with Claude, constrained to the fact ledger, or with a deterministic template when no Claude key is set.
5. **Validates** the note: every citation must exist, every bullet must cite, every number must match a fact (allowing for rounding and K/M/B). A failing Claude note gets one repair round, then falls back to the template. Notes are never published with an unverifiable figure.
6. **Delivers** it on the web and in Telegram (one app, one feed of notes), and **anchors** its sha256 on Solana with the Memo program.

![A note](docs/note.png)

Each `F12` badge jumps to the fact, which links to its source endpoint, the CoinGecko page and the docs:

![Facts and sources](docs/facts.png)

## Quick start

Requires Node.js 22.13+ and a CoinGecko **paid** API key (Analyst or higher: several endpoints below are Analyst+).

```bash
git clone <this repo> && cd whymoved
npm install
cp .env.example .env        # then put your COINGECKO_API_KEY in .env
```

Explain a token from the terminal:

```bash
npm run why -- BONK
npm run why -- jupiter-exchange-solana
npm run why -- JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN   # a Solana mint works too
npm run movers                                               # biggest Solana-ecosystem movers now
```

Run the web app at http://localhost:3000:

```bash
npm run web
```

Optional pieces:

| Feature | Setup |
|---|---|
| Claude-written notes | Set `ANTHROPIC_API_KEY` in `.env` (model: `WHYMOVED_MODEL`, default `claude-opus-5-5`). Without it, notes come from the template. |
| Telegram bot + wallet alerts | Create a bot with @BotFather and set `TELEGRAM_BOT_TOKEN`. Deployed, it runs inside the web app (below). Locally, `npm run bot` runs it with long polling. |
| Solana anchoring | Mainnet: set `SOLANA_CLUSTER=mainnet-beta`, `SOLANA_MEMO_KEYPAIR=<path>` and `SOLANA_MEMO_AUTOCREATE=1`, then fund the address shown in the footer. Devnet: `npm run setup:devnet` and the faucet. |
| Background feed | `npm run worker` explains top movers and watched wallets every `WORKER_INTERVAL_MIN` minutes. |

Tests: `npm test`. Typecheck: `npm run typecheck`.

> Behind an HTTP proxy, Node's built-in `fetch` needs `NODE_USE_ENV_PROXY=1` to honor `HTTPS_PROXY`.

## Telegram bot: same app, same notes

The bot is not a separate product. When the web app starts with `TELEGRAM_BOT_TOKEN` set, it registers a Telegram webhook at `/api/telegram` (protected by a secret header derived from the token), so the bot and the website share one process, one database and one feed:

- `/why BONK` in Telegram writes a note that also appears in the web feed, and the reply links to its page with full sources and the Solana proof.
- Each note page has **Open in Telegram** (`t.me/<bot>?start=note_<id>`), which opens that note in the chat.
- `/watch <wallet>` stores the wallet and the app scans it every `WORKER_INTERVAL_MIN` minutes, sending an alert with the note when a holding moves past the threshold.
- Asking for the same token twice within 10 minutes, from either place, reuses the note instead of spending API calls again.

The public URL comes from `PUBLIC_WEB_URL`, or `RENDER_EXTERNAL_URL` on Render. Running `npm run bot` locally with the same token removes the webhook; it is set again when the web app restarts.

## Deploy (Render)

One Web Service with a persistent disk:

| Setting | Value |
|---|---|
| Build command | `npm install && npm run build -w @whymoved/web` |
| Start command | `npm run start -w @whymoved/web` |
| Health check path | `/` |
| Disk | mount at `/var/data` |
| Environment | `COINGECKO_API_KEY`, `DB_PATH=/var/data/whymoved.db`, `NODE_VERSION=22`, optional `TELEGRAM_BOT_TOKEN`, `ANTHROPIC_API_KEY` |
| Solana recording | `SOLANA_CLUSTER=mainnet-beta`, `SOLANA_MEMO_KEYPAIR=/var/data/memo-keypair.json`, `SOLANA_MEMO_AUTOCREATE=1` |

The web API rate-limits each IP, caps concurrent investigations, and validates input; the app sends standard security headers.

## How CoinGecko API is used

CoinGecko data is the whole product: every sentence in a note comes from these endpoints.

| Purpose | Endpoint |
|---|---|
| Resolve a ticker / id / Solana mint | `/search`, `/coins/{id}`, `/coins/solana/contract/{address}` |
| Price, market cap, volume, categories | `/coins/{id}` |
| Volume vs 7-day baseline | `/coins/{id}/market_chart` |
| Market backdrop | `/simple/price` (SOL, BTC) |
| Sector moves | `/coins/categories` |
| Which exchanges carried the volume | `/coins/{id}/tickers` |
| Catalysts | `/insights` (AI Coin Insights, Analyst+), `/news` (Analyst+) |
| Detect Solana-ecosystem movers | `/coins/markets?category=solana-ecosystem` |
| Detect movers in a user's wallet | `/onchain/wallets/{address}/balances` (Analyst+) |
| Holders, authorities, trust score | `/onchain/networks/solana/tokens/{address}/info` |
| Solana DEX pools, new pools, buy/sell flow | `/onchain/networks/solana/tokens/{address}/pools` |
| Large trades | `/onchain/networks/solana/tokens/{address}/trades` (Analyst+) |

The client (`packages/core/src/coingecko/client.ts`) sends the key in a header (never in the URL, so logged endpoints are key-free), retries 429/5xx with backoff, caches identical calls for 60s, and limits concurrency. A typical investigation makes ~10 calls and takes about 2 seconds.

CoinGecko data is attributed as "Data by CoinGecko API" wherever it is shown: the web footer, every Telegram message and the CLI output.

## How Solana is used

- **Wallet connection:** connect any Wallet Standard wallet (Phantom, Solflare, Backpack…) on the web. WhyMoved reads only the public address (it never asks to sign) and explains the moves in *your* holdings. In Telegram, `/watch <wallet>` does the same with alerts.
- **Solana onchain data:** holder concentration, mint and freeze authority, Solana DEX pools, new pools, buy/sell transaction counts and large trades all come from CoinGecko's onchain API on the `solana` network.
- **Every answer recorded on Solana mainnet:** each note is hashed (sha256 over canonical JSON of the note, its facts and sources) and the hash is written to Solana with the **Memo program** (`whymoved:v1:<noteId>:<hash>`), one transaction per answer. The **Verify** button recomputes the hash from the stored note and checks it against the onchain memo, so nobody (including us) can quietly edit an answer.
- **Cheap by design:** a memo transaction pays the 5,000-lamport base fee plus a ~200-lamport priority fee (100k compute-unit limit at 2,000 micro-lamports), about **0.0000052 SOL per answer**: 0.05 SOL records roughly 10,000 answers. Repeated questions within 10 minutes reuse the same note, so they cost nothing.
- **No secret in config:** with `SOLANA_MEMO_AUTOCREATE=1` the server creates its recording keypair on its own disk (file mode 600) on first start. The public address appears in the site footer and at `/api/anchor`; send it a little SOL and recording starts. Until then notes are still hashed, just not recorded.

## Architecture

```
packages/core            the agent (TypeScript, no framework)
  coingecko/client.ts    typed CoinGecko client: header auth, retries, cache, concurrency
  evidence.ts            Ledger of Sources and Facts: the grounding backbone
  agent/investigate.ts   gathers evidence into the ledger (failures become "gaps", never guesses)
  agent/analyze.ts       deterministic driver scoring, verdict, risk flags
  agent/write.ts         Claude writer (structured output) + deterministic template
  agent/validate.ts      rejects uncited bullets, unknown citations and ungrounded numbers
  agent/detect.ts        wallet movers and Solana-ecosystem movers
  agent/pipeline.ts      resolve → investigate → analyze → write → hash → anchor
  solana/anchor.ts       Memo-program anchoring and verification
  store/db.ts            SQLite (node:sqlite): notes, watches, deliveries
  agent/service.ts       shared explain-with-reuse and concurrency cap (web + bot)
  bot/bot.ts             Telegram handlers + wallet-alert scan
  bot/telegram.ts        local long-polling runner
  worker.ts              background scanner
apps/web                 Next.js app: explain form, movers, wallet holdings, notes with clickable citations
  app/api/telegram       Telegram webhook (the bot runs inside the web app)
  instrumentation.ts     registers the webhook and starts wallet alerts on boot
```

### Why the notes can be trusted

- Claude only sees the fact ledger and is told to cite every figure and compute nothing new. Derived figures (move minus SOL's move, Solana DEX share of volume) are computed in code and added to the ledger as facts with their own source.
- `validateNote` checks the output. Unit tests (`packages/core/test/grounding.test.ts`) cover invented numbers, computed-but-uncited numbers and unknown citations, and assert that the template always passes.
- If any data call fails, the note says so under "Data gaps" instead of filling in.

## Limitations

- Heuristic attribution: the notes say "coincides with", not "caused by". Many large moves happen on centralized exchanges, where onchain data can't explain them; the note says so.
- News is matched by coin and kept only when the headline names the token (tag-only matches are counted and dropped). Claude reads Insights and news; the template only lists them.

## License

MIT
