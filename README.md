# SwapDrill

**A token rallied 963%. Would a sale ten times as large return ten times as much?** In one real check, the larger quote came back **23.90 USDC short** of that assumption. SwapDrill lets Solana newcomers test this for themselves without risking money.

[Try the recorded example](https://swapdrill.cuddly-drake-0740.chatgpt.site/#example) · [Play Daily 5](https://swapdrill.cuddly-drake-0740.chatgpt.site/) · [Compare live JUP quotes](https://swapdrill.cuddly-drake-0740.chatgpt.site/#jup) · [Watch the 92-second demo](https://67-liu.github.io/swapdrill/)

Built for the [Superteam × CoinGecko Long Tail Hackathon, Consumer Apps](https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data/). No wallet, deposit or trade is required.

## One real example

On **14 December 2026**, CoinGecko reported a **+963.07%** 24-hour move for a Solana $Punch pool with around $50,173 in reserves. After the reveal, we checked two hypothetical sales of that mint on Jupiter.

| Time (UTC) | Sale sized at CoinGecko’s reference price | Jupiter quote |
| --- | ---: | ---: |
| 03:00:19 | $100 | 98.192889 USDC |
| 03:00:22 | $1,000 | 958.033600 USDC |

Scaling the first quote by ten gives 981.928890 USDC. The second quote was **23.895290 USDC lower**, about **2.43% less per token**. Size, fees, route selection and market movements between requests can all change the rate. These historical quotes were never executed. The unscored example replays this observation, while the live checker always requests new quotes.

| CoinGecko snapshot after the two decisions | Two independent Jupiter quotes for that mint |
| --- | --- |
| ![Pool price move and the amount represented by one percent of reserves](docs/02-decision.png) | ![Original timestamped $100 and $1,000 quotes and the calculated difference](docs/03-quote.png) |

## Try it

1. **Daily 5** gives you five anonymous Solana pools. Swipe, tap or use the arrow keys to guess a past price move. Answer a separate question about the evidence. Only then does the server reveal the token, its move and the reasoning.
2. **Pre-Swap Check** carries the revealed mint and your chosen sale size into a fresh inspection. Choose **Compare** to check two routes, then return to the same round. You can also start with JUP or paste a mint.
3. **Training report** scores price and risk separately. Open a missed answer for feedback. A focused set contains three distinct questions on that skill. Get all three right to clear it from **Skills to revisit**. Only skill names are added to the local review list. You can come back to them on this browser after a reload.
4. **Share a score** with a PNG or a verification link. A guest receipt works on its own. Wallet signing is optional.

| Read the clues | Review missed skills |
| --- | --- |
| ![Daily 5 before the name is revealed](docs/01-daily.png) | ![Training report with scores and a recommended practice set](docs/04-training.png) |

The [narrated demo](docs/swapdrill-demo.mp4) was recorded on the public app on December 14. It opens with the historical case, requests two live JUP quotes at 0:32, plays Daily 5 at 0:45 and revisits a missed skill at 1:13. [English captions](docs/swapdrill-en.vtt) and a [transcript](https://67-liu.github.io/swapdrill/) are available. Each deployment stores its own daily draw. Tokens, prices, routes and coverage change over time.

## Optional usability study

[English](https://swapdrill.cuddly-drake-0740.chatgpt.site/?test=en) · [中文](https://swapdrill.cuddly-drake-0740.chatgpt.site/?test=zh)

Participants try a recorded case and request a pair of live quotes. When they finish or get stuck, they can review their active time and which results appeared, then answer four questions. This works without a wallet. Only consenting submissions reach the separate study table. Public reporting requires a second opt-in. Team sessions and automated checks are excluded. Responses are self-reported and do not establish unique users or retention. The hosted Worker accepts responses. A local build without D1 declines to save them.

## How CoinGecko API is used

[Powered by CoinGecko API](https://www.coingecko.com/en/api). All market requests run on the server. Paths below are relative to `/onchain/networks/solana` on the configured CoinGecko v3 base.

| Endpoint | What the player sees |
| --- | --- |
| `/trending_pools` and `/new_pools` with `include=base_token,dex` | A pool's reserves, age, activity, FDV, price change, trade mix and volume trend. The name and mint stay hidden until grading. |
| `/pools/{address}/ohlcv/hour` | Up to 24 hourly closes in the reveal. Missing candles leave a gap in coverage. |
| `/tokens/{mint}?include=top_pools` | The USD reference price sizes each sale. Only the leading pool’s reserves count toward its depth. Token-wide reserves are labeled separately if pool depth is missing. |
| `/tokens/{mint}/info` and `/tokens/{mint}/top_holders` | Holder count, GeckoTerminal score, links and the combined share of up to ten reported addresses after filtering known LP, vault and burn addresses. Optional data can be unavailable. |

Daily pools need at least $1,000 in liquidity, FDV up to $100 million, at least five trades and an absolute reported move of at least 10%. The server filters for usable data, deduplicates mints and includes both directions. This deliberately samples movers. A pool younger than 24 hours has only a partial history. The first successful daily draw is saved for the UTC date. Practice resamples from the feeds, so a mint may return.

Market lookups use a five-minute cache. An unavailable feed produces an error or an explicit unknown. The app never substitutes fictional pools. The daily snapshot stays fixed while a new inspection can show more recent data.

## How Solana is used

- [Solana mainnet RPC](https://solana.com/developers/docs/rpc/http/getaccountinfo) supplies parsed mint accounts. SwapDrill checks the owning token program, decimals, mint and freeze authorities, plus reported Token-2022 transfer fees, transfer hooks, non-transferability and permanent delegates.
- [Jupiter Swap](https://developers.jup.ag/docs/swap/order-and-execute) returns indicative token-to-USDC quotes. The server omits the taker and returns only quote data. No transaction is built by the app, signed or submitted. The two reads are spaced for [keyless API access](https://developers.jup.ag/). Changing size cancels the previous comparison. A $100 selection is paired with $1,000. Other sizes are compared against $100.
- Phantom or Solflare can sign a human-readable score message. The verification API authenticates the server receipt and checks any supplied Ed25519 signature. The score URL uses a fragment. Share it only if you are comfortable sharing the included score and optional public address.

**How to read the numbers.** Reserve share is sale size divided by pool reserves. It measures relative size only. To compare quoted rates, multiply the smaller USDC output by the ratio of actual token inputs after rounding to mint units, then subtract that estimate from the larger USDC output. Missing quotes stay unknown. Different reference prices, incompatible sizes and stale pairs suppress the comparison. Refresh after 30 seconds.

**Limits.** Trade counts cannot establish dollar flow. A wallet may represent many people. A route can change or disappear. The checks are educational signals, never a prediction, fraud determination, audit or guarantee of execution.

## Setup

Use Node.js 24.3+ on the 24.x line. To try the recorded lesson locally **without API keys**, run `npm ci` and `npm run dev`, then open [the local example](http://localhost:3000/#example). The live feeds require configuration and will be unavailable behind the lesson until a key is set.

For the full live build, from a fresh checkout run

```sh
npm ci
cp .env.example .env.local
```

In PowerShell use `Copy-Item .env.example .env.local` and `npm.cmd` if the npm script shim is blocked. Set the variables below in `.env.local` and keep it private.

| Variable | Setup |
| --- | --- |
| `COINGECKO_API_KEY` | Required. Use your own key with access to the on-chain endpoints. |
| `COINGECKO_API_BASE` | `https://pro-api.coingecko.com/api/v3` for Pro or Analyst, or `https://api.coingecko.com/api/v3` for Demo. Access varies by plan. |
| `SOLANA_RPC_URL` | Mainnet RPC available to your server. The default public endpoint can throttle hosted traffic. |
| `SWAPDRILL_SCORE_SECRET` | Set a random secret of at least 32 characters in production. An omitted local secret expires with the process. |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Optional shared Next.js storage. Set both and a stable score secret for multiple instances. |
| `JUPITER_API_KEY` | Optional for the order request, subject to Jupiter's keyless limits. |
| `NEXT_PUBLIC_SOLANA_RPC_URL` | Optional public wallet adapter URL. Never place credentials in a public variable. |

```sh
npm run dev
```

Open [localhost:3000](http://localhost:3000). The production Next.js build uses `npm run build` followed by `npm start`. Build-time font fetching and the live APIs need network access.

## Verification

```sh
npm test
npm run typecheck
npm run lint
npm run build
# Optional. Start the production server separately before the following command.
node tests/live.mjs http://localhost:3000
```

The offline suite uses isolated fixtures. The live check uses the supplied deployment, creates disposable drills, checks anonymous assets, locks and verifies a score with a temporary Ed25519 key, then requests two real JUP quotes. It can consume API quota. It sends no funds.

## Server design

- `GET /api/daily-challenge` and `GET /api/practice?focus=liquidity` return a run ID and five rounds containing just IDs, clues and questions. Focus values include `liquidity`, `holders`, `contract`, `flow` and `age`.
- `POST /api/answer` takes `runId`, `roundId`, `guess` (UP or DOWN) and zero-based `choice`. It grades one round in sequence. Identical retries are idempotent. The fifth result includes an HMAC receipt. Sessions last one hour.
- `POST /api/verify` accepts the receipt token and optional address/signature pair. It verifies a completed run. Replaying a set is allowed.
- `GET /api/inspect?mint=…` and `GET /api/quote?mint=…&usd=1000` perform read-only lookups. Quote sizes are integer dollar amounts from 100 through 25,000.

Local development uses a bounded in-memory run store. Multi-instance Next.js can use Redis with conditional writes. The public build uses a Cloudflare Worker with a D1 binding named `DB`. To build that variant run `npm ci --prefix deploy` after the root install, then `npm run build:worker`. Apply the schema in [deploy/drizzle](deploy/drizzle) and configure the server secrets on the host. The adapter embeds only the two rendered pages and public static assets alongside seven API handlers. The Worker needs Node.js compatibility. GitHub Pages serves the demo video only.

## Built during the December 2026 hackathon

The project started with a token guessing game and a basic inspector. The competition version adds the SwapDrill identity, two independent decisions per round, five-skill feedback, targeted practice with a local review list, server-side grading, public score verification, Token-2022 checks, a two-size Jupiter comparison, a recorded example, responsive layouts and the deployed Worker with persistent daily draws. The recording demonstrates the guest workflow. No user-growth or trading outcome claims are made.
