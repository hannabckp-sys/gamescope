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

## Day 1, later — 8 Dec 2026 (01:15–01:30 IST): Analyst key arrived

**What changed**
- Put the hackathon Analyst key in `.env` (git-ignored, never printed). Restarted: the app switched to `pro` mode by itself; nothing else changed.
- Ran ATLAS, POLIS and AURY end to end on `pro-api.coingecko.com`: 11 calls each, all 11 succeeded, 58–62 citations per memo, "Data by CoinGecko API" in every memo.
- **`/onchain/networks/solana/tokens/{mint}/top_holders` now verified live.** The response shape I'd coded from the docs (`data.attributes.holders[]` with `address`, `label`, `amount`, `percentage`, `value`) was right first time.
- A cold ATLAS run took 1.6 s on Pro vs ~6 s on the keyless public API.
- Small fix: CoinGecko returns holder labels such as `LP` (and, for one ATLAS holder, just `1`). They're now shown as small tags exactly as returned, instead of loose text.
- Retook the README screenshots in Pro mode with a headless Chromium script, plus a GIF of clicking a citation → source → raw response. Recorded a 1:52 silent demo the same way.

**Real findings (from the live runs, 8 Dec ~01:20 IST; every number is in the cited memo)**
- **Same wallet on top of two tokens.** The largest ATLAS holder (`5MPL…fjDu`, 25.6% of supply) is also the largest POLIS holder (17.2%). ATLAS and POLIS also share the same active mint authority (`BVJE…VQ1V`) onchain. Both come from the same Star Atlas project, so this is expected, but GameScope surfaced it from data alone.
- **Concentration varies a lot inside one niche.** Top 10 holders: AURY 81.1%, ATLAS 56.0%, POLIS 37.1%. AURY's single largest holder has 27.3%. (Top-10 lists can include exchange, treasury and pool accounts; one ATLAS holder is labelled `LP` by CoinGecko.)
- **Most ATLAS trading isn't on Solana DEXes.** CoinGecko shows about $197K of 24h ATLAS volume across all venues, but only $17.5K on its Solana DEX pools (~9%). For AURY the two numbers are almost identical ($1.1K), so nearly all of its (small) volume is onchain.
- **CoinGecko and the chain agreed every time.** For all three tokens, CoinGecko's mint/freeze authority fields matched the mint account read straight from Solana, and supply matched within 0.01%. AURY: mint authority revoked but freeze authority still set.
- **2021 to now.** All three are 99.9%+ below their 2021 all-time highs on CoinGecko (ATLAS −99.97% from $0.2675, POLIS −99.97% from $18.55, AURY −99.94% from $23.29). Descriptive only.
- **Only 57 of the 250 largest Gaming (GameFi) coins on CoinGecko have a Solana mint.**

**Still not done**
- Phantom connect remains untested (needs a desktop browser with the extension).
- Real LLM writer run (no LLM key; the template writer is the default).

## QA pass: 8 Dec 2026, 23:15–23:50 IST

Ran GameScope in Pro mode against **all 58** Solana gaming tokens in the picker (each full memo), then drove the UI with headless Chromium on ATLAS, POLIS, AURY, GOMINING, MGG, DEP and SWEAT.

**Bugs found and fixed**
- Memos for ~25 of 58 tokens said "the deepest pool saw **null** unique traders": CoinGecko returns `unique_traders: null` for pools with no recent activity, and the template printed it. Now that sentence is skipped.
- MGG, DEP and SWEAT have no price/pools on CoinGecko. The memo said "trades at n/a" and showed zeros. Now it says CoinGecko returned no price, and lists a **Data gaps (missing, not zero)** section.
- GOMINING: CoinGecko's market cap ($215M, all chains) vs this Solana mint's supply × price ($5.4M). The old liquidity-vs-market-cap flag compared Solana liquidity to a multichain number. Now a flag says the token likely exists on other chains, and liquidity is measured against the Solana supply value.
- MGG's mint has supply 0 on Solana; added a flag instead of quietly printing "0".
- Zero 24h DEX volume read as "below $10K"; now reads "No DEX volume was recorded".
- "Connect Phantom" is now labelled "(experimental)". Still not tested with the extension.

**Fresh numbers, 8 Dec 2026, 23:25 IST (live Pro API)**
- ATLAS top wallet `5MPL…fjDu`: 25.6% of ATLAS and 17.2% of POLIS. Same wallet at #1 on both: yes. ATLAS and POLIS share the same active mint authority `BVJE…VQ1V`.
- Top 10 holders: ATLAS 56.0%, POLIS 37.1%, AURY 81.2% (was 81.1% earlier).
- ATLAS holders: 111,843.
- ATLAS 24h volume: $7.8K on Solana DEX pools vs $219K across all venues on CoinGecko (3.6%). Earlier today it was $17.5K vs $197K (~9%), so that ratio moves a lot hour to hour.
- Cold Pro run (empty cache, fresh server): ATLAS 3.0 s, POLIS 1.7 s, AURY 1.3 s. A repeat run inside 90 s is cached (~0.1 s). The earlier "1.6 s" was a partly warm run, and "~6 s" was the keyless public API.
- Full pass over 58 tokens: ~41–77 s total, 55 of 58 with all 11 calls OK; 3 have no pools or holders on CoinGecko (DEP, SWEAT, MGG).

## Public demo hosting (Dec 11, 2026)
- Hardened for public use (per-IP and global limits, 10-minute cache, endpoint allowlist, secret scrubbing, security headers); see README "Running it publicly".
- The demo runs from the builder's own machine behind an anonymous SSH tunnel (serveo.net), because a Cloudflare quick tunnel could not reach its edge from this sandbox and no free host could be deployed without creating an account. The tunnel URL changes when the tunnel reconnects, so https://hannabckp-sys.github.io/gamescope/ is a small redirect page that follows the current URL. Serveo shows a one-click browser warning on first visit.
- The API key lives only in the server's environment; it is never sent to the browser. If the demo is offline, the repo's README has a 2-minute local setup.
