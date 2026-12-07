# Build log

Honest notes, newest last. Times in IST.

## Day 1 — 8 Dec 2026 (00:30–01:00 IST)

**Plan.** AI Agents track. A due-diligence agent for Solana game tokens where every number in the memo cites the API call behind it,
plus a real Solana integration: read the mint account onchain to check CoinGecko's security fields, and read a connected wallet's position.

**What worked**
- Found the gaming category id with `/coins/categories/list`: `gaming` = "Gaming (GameFi)" (there are 20+ gaming sub-categories too).
- Built the token universe from data instead of a hand-written list: `/coins/markets?category=gaming` (250 coins) ∩ `/coins/list?include_platform=true` → **57 gaming coins have a Solana mint** (Star Atlas, POLIS, Aurory, STEPN GMT, …).
- First full memo: Star Atlas (ATLAS). 10 API calls, 56 citations, 9 flags, ~6 s.
- CoinGecko said ATLAS mint authority "yes", freeze "no". The chain agreed at the same minute (mint authority set, freeze null). Supply matched within 0.01%.
- Aurory (AURY): mint authority revoked, freeze authority set, top 10 holders 81.1%. Both CoinGecko and the chain agree.
- Wallet exposure works on a free RPC by deriving the associated token account (tested on a public wallet that traded AURY: 323.29 AURY ≈ $4.87).

**Problems hit and fixes**
- The builder kit's first curl (`/onchain/simple/.../token_price/...`) returns **401 without a key**. CoinGecko's `/onchain/*` REST paths need a Demo or Pro key. Fix: a keyless dev mode that uses CoinGecko's GeckoTerminal public API (same path shape) until the Analyst key arrives; switching is one env var.
- `top_holders` and token-level `trades` are 401 on the public API. Fix: use pool-level trades (works everywhere), and only call top holders with a key.
- `api.mainnet-beta.solana.com` rate-limited me (429) within a few calls. Fix: default to `solana-rpc.publicnode.com`, with retries.
- That RPC blocks "indexed" methods (`getTokenAccountsByOwner`, `getTokenSupply`, `getTokenLargestAccounts`). Fix: derive the wallet's associated token account and read it with plain `getAccountInfo`. Limitation: tokens held in non-ATA accounts are missed on public RPCs; a custom `SOLANA_RPC_URL` restores the full method.
- I had the Token-2022 program id wrong in a constant; a pump.fun token showed the raw program id instead of "Token-2022". Fixed, and Token-2022 extensions are now split into "metadata only" vs real control extensions.
- For AURY, the deepest pool's liquidity ($177K) was larger than the token-level total liquidity ($70.8K). The two endpoints aggregate differently, so the agent now flags this instead of hiding it.
- For tokens not listed in `/coins/markets` (e.g. fresh pump.fun tokens), volume/market-cap came out as "0.00%". Fixed so missing data is skipped instead of shown as zero.
- LLM writer: tested the grounding check against a mock OpenAI-compatible server. A memo that added "likely to rise 40%" was rejected (unsupported number + prediction phrase) and the template was shown instead.

**Not done yet**
- Runs on the Analyst key (top-holders table, Pro endpoints). Waiting for the key.
- Phantom connect is implemented but not yet tested in a real browser with the extension (the build box has no wallet extension).
- Real LLM run (needs an LLM key), demo video, GIFs, public GitHub repo.
