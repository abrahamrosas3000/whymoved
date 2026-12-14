# Demo video script (≤ 3 minutes)

Record the screen at 1080p. Narrate in English; keep each part to its time.
Before recording: open https://whymoved.onrender.com once so it is warm, have Phantom (or any Solana wallet) installed with a few tokens, and have Telegram open on the bot.

## 0:00–0:20 · The problem
**Screen:** the home page.
**Say:** "A token in your wallet jumps 40%. Why? Crypto Twitter gives you guesses. WhyMoved gives you an answer where every number is cited to CoinGecko data, and you can check it."

## 0:20–1:10 · Explain a move
**Screen:** in "Moving now on Solana", click **Why?** on the biggest mover. When the note opens, scroll slowly.
**Say:**
- "It pulls about ten CoinGecko endpoints: price and volume against the token's own 7-day baseline, SOL and BTC, its categories, Coin Insights and news, which exchanges carried the volume, and Solana onchain data: holders, pools, new pools and large trades."
- "Code decides the most likely driver. Then the note is written only from those facts."
- Click one `F` badge. "Every figure links to its fact, and every fact to the exact API call, the CoinGecko page and the docs."
- Point at the verdict pills. "If the data doesn't explain the move, it says so instead of inventing a reason."

## 1:10–1:40 · Grounding
**Screen:** scroll to **Facts**, **Sources**, **Data gaps**.
**Say:** "A validator rejects any note with a number that isn't in the data, a bullet without a citation, or a citation that doesn't exist. Failed calls are listed as gaps, never filled in."

## 1:40–2:05 · Your wallet (Solana)
**Screen:** click **Connect wallet**, choose Phantom. The "Your wallet" panel lists holdings and movers; click **Why?** on one.
**Say:** "Connect a Solana wallet. WhyMoved only reads the public address, never asks to sign, and explains the moves in *your* holdings using CoinGecko's onchain wallet data."

## 2:05–2:35 · Telegram, same app
**Screen:** in Telegram send `/why JUP`. Show the reply, tap **Full note & sources** to open the web page. Then send `/watch <your wallet>`.
**Say:** "The bot runs inside the same app. Ask in Telegram and the note lands in the web feed with its sources. Watch a wallet and you get an alert with the explanation when a holding moves."

## 2:35–2:55 · Proof on Solana
**Screen:** on a note, the **Proof** section, click **Verify**.
**Say:** "Each note is hashed, and the hash can be written to Solana with the Memo program. Verify recomputes the hash and compares it with the chain, so nobody can quietly edit a note later."
*(If anchoring isn't funded, say: "the hash is ready to anchor with the Memo program; Verify checks the content hash.")*

## 2:55–3:00 · Close
**Screen:** home page with the CoinGecko attribution in the footer.
**Say:** "WhyMoved: grounded answers to 'why did it move?'. Data provided by CoinGecko. Code on GitHub."
