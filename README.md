# GameScope: a due-diligence agent for Solana game tokens

**Track:** AI Agents · CoinGecko x Superteam *Long Tail* hackathon (1–15 Dec 2026). **Built from scratch during the hackathon, from 1 Dec 2026 onward:** no code existed before it; the first commit is dated 8 Dec 2026 (IST) and every commit in `git log` is from the hackathon window.

Most Web3 game tokens ask you to trust the hype first and check the data later. GameScope flips that: paste a Solana token mint
(or pick one of the Solana tokens in CoinGecko's Gaming category) and an agent pulls CoinGecko onchain and market data, reads the
mint account directly from Solana to cross-check it, compares the token against its Solana gaming peers, and writes a short memo
where **every number carries a citation `[S#]` that links to the exact API call it came from**, with the raw response one click away.
Paste a wallet address (read-only) and the memo adds that wallet's exposure: your balance, its value, and how big it is next to the pool you'd have to exit through.

It is descriptive research: it flags risks and never says buy, sell or hold, and never predicts a price.

> Data by [CoinGecko API](https://www.coingecko.com/en/api?utm_source=gamescope&utm_medium=referral). Independent hackathon project, not endorsed by CoinGecko.

## Screenshots

Captured on 8 Dec 2026 against CoinGecko Pro (hackathon Analyst key), headless Chromium. The key never appears in the UI.

| The memo: every number cited | Pools, Solana gaming peers, trades, top holders |
|---|---|
| ![memo](docs/screenshots/memo.png) | ![panels](docs/screenshots/pools-peers-holders.png) |
| **"raw": the exact response behind a citation** | **GIF: click a citation → its source call → raw response** |
| ![raw](docs/screenshots/raw-response.png) | ![cite to source](docs/screenshots/cite-to-source.gif) |

## What the agent does

1. **Researches** a mint with about 11 calls (verified in Pro mode): onchain token data, token info (GT score, mint/freeze authority, holders, honeypot check), pools, recent trades and 30-day OHLCV for the deepest pool, top holders (Analyst key), CoinGecko coin profile, Gaming category data, and Solana-peer markets.
2. **Verifies** CoinGecko's security fields against the chain: reads the mint account over Solana RPC (`getAccountInfo`) and compares mint authority, freeze authority and supply. Mismatches become flags.
3. **Compares** the token with every Solana token in CoinGecko's `gaming` category: market-cap position, volume/market-cap vs the peer median, 7-day change vs the peer median, nearest peers.
4. **Writes** the memo. The default writer is a deterministic template (no LLM key needed). An optional OpenAI-compatible LLM can write it instead, but its output is **grounding-checked**: every number in it must match a cited fact and advice/prediction phrases are rejected. If the check fails, GameScope falls back to the template and says so.
5. **Says what's missing.** If CoinGecko has no price, pools, holders or candles for a mint, the memo lists it under *Data gaps (missing, not zero)* instead of printing zeros. If a token's CoinGecko market cap is far bigger than this Solana mint's supply × price, it flags that the token likely lives on other chains, and measures liquidity against the Solana supply only.
6. **Shows its work**: a Sources list of every call (URL without the key, provider, time), and a "raw" viewer for each response.

## Setup

Requirements: Node.js 20.12+ (uses `--env-file-if-exists`).

```bash
git clone https://github.com/hannabckp-sys/gamescope.git && cd gamescope
npm install
cp .env.example .env      # then set COINGECKO_API_KEY=<your key> in .env (the only value you need)
npm start                 # prints "GameScope running on http://localhost:3030" and "CoinGecko mode: pro"
npm run smoke             # in a 2nd terminal: end-to-end check of Star Atlas, prints OK
```

Then open http://localhost:3030, pick a token (or paste a mint), and press **Run due diligence**. Without any key the app still starts in a limited dev mode (see below).

`.env.example`:

```bash
COINGECKO_API_KEY=          # hackathon Analyst key -> pro-api.coingecko.com, header x-cg-pro-api-key
COINGECKO_DEMO_API_KEY=     # optional free Demo key -> api.coingecko.com, header x-cg-demo-api-key
SOLANA_RPC_URL=https://solana-rpc.publicnode.com
LLM_API_KEY=                # optional, any OpenAI-compatible API; empty = template writer
LLM_BASE_URL=https://api.openai.com/v1
LLM_MODEL=gpt-4o-mini
PORT=3030
```

**Key modes.** With `COINGECKO_API_KEY` set, every call goes to `https://pro-api.coingecko.com/api/v3` with `x-cg-pro-api-key`.
With only a Demo key, it uses `api.coingecko.com` with `x-cg-demo-api-key`. With no key, it runs a dev mode: keyless CoinGecko REST
for `/coins/*` and CoinGecko's GeckoTerminal public API for the onchain paths (same path shape as `/onchain/...`); the top-holders
endpoint is skipped in that mode. The key is read only on the server and never sent to the browser; the source URLs shown in the UI never contain it.

## How CoinGecko API is used

CoinGecko data is the product: every sentence of the memo is built from these responses, and each one is cited.

| Endpoint | Why |
|---|---|
| `/onchain/networks/solana/tokens/{mint}` | Price, market cap, FDV, total DEX liquidity, 24h DEX volume, total supply, CoinGecko coin id |
| `/onchain/networks/solana/tokens/{mint}/info` | GT score, mint authority, freeze authority, holder count and top-10 distribution, honeypot check, verification |
| `/onchain/networks/solana/tokens/{mint}/pools` | Where the token trades, liquidity per pool, 24h buys/sells/unique traders, oldest pool date |
| `/onchain/networks/solana/pools/{pool}/trades` | Recent trades in the deepest pool: buy share, distinct wallets, largest trade, time span |
| `/onchain/networks/solana/pools/{pool}/ohlcv/day` | 30-day range, change over the window, average daily volume, chart |
| `/onchain/networks/solana/tokens/{mint}/top_holders` | Top 10 holders with share, value and CoinGecko labels (e.g. `LP`). Analyst key; verified live on 8 Dec 2026 for ATLAS, POLIS and AURY |
| `/coins/{id}` | Categories, circulating supply, all-time high and date, CoinGecko rank |
| `/coins/categories` | Gaming (GameFi) category market cap, 24h change and volume, for context |
| `/coins/markets?category=gaming` | The peer set: market cap, volume, 7-day change of every gaming coin |
| `/coins/list?include_platform=true` | Maps gaming coins to Solana mints, so the peer set (and the picker) is "Solana gaming tokens" only |

The gaming category id `gaming` ("Gaming (GameFi)") was verified with `/coins/categories/list`.

## How Solana is used

- **Mint account cross-check (Solana RPC `getAccountInfo`, jsonParsed):** owning program (SPL Token vs Token-2022), mint authority, freeze authority, supply and Token-2022 extensions, read at a specific slot. The agent compares these with CoinGecko's token info and supply and flags any mismatch; Token-2022 control extensions (transfer fee, transfer hook, permanent delegate, default frozen state) are flagged too.
- **Wallet exposure (read-only):** the user pastes any Solana wallet address. GameScope only needs the public key. It reads the wallet's SOL balance (`getBalance`) and its token balance: `getTokenAccountsByOwner` when the RPC allows it, otherwise it derives the wallet's **associated token account** (PDA of owner + token program + mint) and reads it with `getAccountInfo`, which works on free public RPCs. The balance is valued with CoinGecko's onchain price and compared with supply, the deepest pool's liquidity, and 24h DEX volume.
- **Phantom connect (experimental, not tested with the extension):** the "Connect Phantom (experimental)" button fills the wallet field with the connected public key; without the extension it only shows a hint. Pasting an address is the tested path. GameScope never asks for a signature or sends a transaction.
- `getTokenLargestAccounts` is used as an onchain holder-concentration fallback when the RPC supports it.

## Running it publicly (rate limits and key safety)

The CoinGecko key is only read on the server (`COINGECKO_API_KEY`); it is never sent to the browser, never included in any response (a scrubber removes it from everything the server sends or logs), and the server only exposes the GameScope endpoints (`/api/status`, `/api/tokens`, `/api/analyze`, `/api/raw/...`), not a general CoinGecko proxy. Only `GET` is accepted.

Set `PUBLIC_MODE=1` to hide internals and use generic error messages. Defaults (all overridable in `.env`, see `.env.example`):

| Limit | Default |
|---|---|
| Fresh memo runs per visitor (IP) per minute | 10 |
| Fresh memo runs per visitor per day | 100 |
| Fresh memo runs, all visitors, per minute / per day (protects the API plan) | 30 / 600 |
| Concurrent runs | 4 |
| Result cache (repeat views cost no API calls) | 10 minutes |

When a limit is hit the UI shows a friendly message (HTTP 429) instead of an error.

## Guardrails

- No financial advice: descriptive language only, a disclaimer on every memo and page, and an automatic check that rejects LLM output with buy/sell/hold or prediction language.
- No invented numbers: LLM memos must reuse numbers from the cited facts; otherwise the template memo is shown.
- No secrets in the repo: `.env` is git-ignored; only `.env.example` is committed.
- Attribution (per CoinGecko's [attribution guide](https://brand.coingecko.com/resources/attribution-guide)): "Data by CoinGecko API" with a link to coingecko.com/en/api sits next to every panel and memo that shows CoinGecko data, plus a "Powered by CoinGecko API" footer. Solana RPC data is labelled as such, not attributed to CoinGecko.

## Project layout

```
server.js            HTTP server + JSON API (/api/status, /api/tokens, /api/analyze, /api/raw/:report/:source)
src/coingecko.js     CoinGecko client (pro / demo / keyless modes) + source ledger for citations
src/analyze.js       the agent's research step: facts, peers, flags
src/solana.js        Solana RPC reads: mint account, wallet position (ATA derivation), largest accounts
src/memo.js          template memo writer, optional LLM writer, grounding/advice validator
public/              UI (vanilla JS)
scripts/smoke.js     end-to-end smoke test
notes/first-call.md  the first working API calls, as captured
BUILDLOG.md          honest build log
```

## License

MIT
