# SwapDrill

**A token can rally and still be hard to sell.** SwapDrill gives Solana newcomers a way to practice that distinction before putting any money at risk.

[Play Daily 5](https://swapdrill.cuddly-drake-0740.chatgpt.site/) · [Watch the 83-second demo](https://67-liu.github.io/swapdrill/) · [Download the MP4](docs/swapdrill-demo.mp4)

Built for the [Superteam × CoinGecko Long Tail Hackathon, Consumer Apps](https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data/). No wallet, deposit or trade is required.

## Try it

1. **Daily 5** gives you five anonymous Solana pools. Swipe, tap or use the arrow keys to guess a past price move. Answer a separate question about the evidence. Only then does the server reveal the token, its move and the reasoning.
2. **Pre-Swap Check** follows the revealed mint or accepts a mint you supply. Try JUP, set a hypothetical sale size, then request a fresh USDC quote. You can return to the drill without losing your place.
3. **Training report** scores price and risk separately. Expand any answer for feedback. A missed skill gets three distinct questions in the next five-round set.
4. **Share a score** with a PNG or a verification link. A guest receipt works on its own. Wallet signing is optional.

| Read the clues | Make a second decision |
| --- | --- |
| ![Daily 5 with real market clues before the name is revealed](docs/01-daily.png) | ![A separate risk question based on pool age](docs/02-decision.png) |
| **Check a sale size** | **Review missed skills** |
| ![Jupiter USDC quote and a separate reserve model](docs/03-quote.png) | ![Training report with scores and a recommended practice set](docs/04-training.png) |

Screenshots and the narrated demo use real market snapshots from December 13, 2026. Prices, examples, routes and coverage change over time.

## How CoinGecko API is used

[Powered by CoinGecko API](https://www.coingecko.com/en/api). All market requests run on the server. Paths below are relative to `/onchain/networks/solana` on the configured CoinGecko v3 base.

| Endpoint | What the player sees |
| --- | --- |
| `/trending_pools` and `/new_pools` with `include=base_token,dex` | A pool's reserves, age, activity, FDV, price change, trade mix and volume trend. The name and mint stay hidden until grading. |
| `/pools/{address}/ohlcv/hour` | Up to 24 hourly closes in the reveal. Missing candles leave a gap in coverage. |
| `/tokens/{mint}?include=top_pools` | A fresh inspection of the leading pool, with token-level reserves as a labeled fallback. The USD price sizes a hypothetical sale. |
| `/tokens/{mint}/info` and `/tokens/{mint}/top_holders` | Holder count, GeckoTerminal score, links and the combined share of up to ten reported addresses after filtering known LP, vault and burn addresses. Optional data can be unavailable. |

Daily pools need at least $1,000 in liquidity, FDV up to $100 million, at least five trades and an absolute reported move of at least 10%. The server filters for usable data, deduplicates mints and includes both directions. This deliberately samples movers. A pool younger than 24 hours has only a partial history. The first successful daily draw is saved for the UTC date. Practice resamples from the feeds, so a mint may return.

Market lookups use a five-minute cache. An unavailable feed produces an error or an explicit unknown. The app never substitutes fictional pools. The daily snapshot stays fixed while a new inspection can show more recent data.

## How Solana is used

- [Solana mainnet RPC](https://solana.com/developers/docs/rpc/http/getaccountinfo) supplies parsed mint accounts. SwapDrill checks the owning token program, decimals, mint and freeze authorities, plus reported Token-2022 transfer fees, transfer hooks, non-transferability and permanent delegates.
- [Jupiter Swap](https://developers.jup.ag/docs/swap/order-and-execute) gives an indicative token-to-USDC quote using raw units derived from the CoinGecko price. The server omits the taker and returns only quote data. No transaction is built by the app, signed or submitted. Changing size clears the old result.
- Phantom or Solflare can sign a human-readable score message. The verification API authenticates the server receipt and checks any supplied Ed25519 signature. The score URL uses a fragment. Share it only if you are comfortable sharing the included score and optional public address.

**Limits.** Trade counts cannot establish dollar flow. A wallet may represent many people. The reserve model uses sale size divided by reserves plus sale size and ignores pool curves, fees and routing. A route can change or disappear. The checks are educational signals, never a prediction, fraud determination, audit or guarantee of execution.

## Setup

Use Node.js 24.3+ on the 24.x line, or another version supported by the package engines. From a fresh checkout run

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

The offline suite uses isolated fixtures. The live check uses the supplied deployment, creates disposable drills, checks anonymous assets, locks and verifies a score with a temporary Ed25519 key, then requests a real JUP quote. It can consume API quota. It sends no funds.

## Server design

- `GET /api/daily-challenge` and `GET /api/practice?focus=liquidity` return a run ID and five rounds containing just IDs, clues and questions. Focus values include `liquidity`, `holders`, `contract`, `flow` and `age`.
- `POST /api/answer` takes `runId`, `roundId`, `guess` (UP or DOWN) and zero-based `choice`. It grades one round in sequence. Identical retries are idempotent. The fifth result includes an HMAC receipt. Sessions last one hour.
- `POST /api/verify` accepts the receipt token and optional address/signature pair. It verifies a completed run. Replaying a set is allowed.
- `GET /api/inspect?mint=…` and `GET /api/quote?mint=…&usd=1000` perform read-only lookups. Quote sizes are integer dollar amounts from 100 through 25,000.

Local development uses a bounded in-memory run store. Multi-instance Next.js can use Redis with conditional writes. The public build uses a Cloudflare Worker with a D1 binding named `DB`. To build that variant run `npm ci --prefix deploy` after the root install, then `npm run build:worker`. Apply the schema in [deploy/drizzle](deploy/drizzle) and configure the server secrets on the host. The adapter embeds only the two rendered pages and public static assets alongside the same six API handlers. The Worker needs Node.js compatibility. GitHub Pages serves the demo video only.

## Built during the December 2026 hackathon

The project started with a token guessing game and a basic inspector. The competition version adds the SwapDrill identity, two independent decisions per round, five-skill feedback, targeted practice, server-side grading, public score verification, Token-2022 checks, a size-specific Jupiter quote, responsive layouts and the deployed Worker with persistent daily draws. The recording demonstrates the guest workflow. No user-growth or trading outcome claims are made.
