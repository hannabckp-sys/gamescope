# First API calls (real, captured 8 Dec 2026, ~00:42 IST / 7 Dec 19:12 UTC)

No API key was used for any call below (the hackathon Analyst key had not arrived yet), so nothing needed redacting.
Once `COINGECKO_API_KEY` is set, the same calls go to `https://pro-api.coingecko.com/api/v3/onchain/...` with the
header `x-cg-pro-api-key: $COINGECKO_API_KEY` (shown as a variable, never pasted).

## Attempt 1: the builder kit's first call, without a key -> 401

```bash
curl "https://api.coingecko.com/api/v3/onchain/simple/networks/solana/token_price/So11111111111111111111111111111111111111112?include_24hr_price_change=true"
```

```json
{"status":{"timestamp":"2026-12-07T19:12:52.170Z","error_code":401,
 "error_message":"Requests without API key are not allowed for this endpoint. Sign up for an API plan at: https://www.coingecko.com/en/api/pricing."}}
```

Lesson: CoinGecko's `/onchain/*` REST paths need a key (Demo or Pro). The builder kit's call is written for the Pro base + key.

## First working call: Star Atlas (ATLAS) token info on Solana

ATLAS's mint was taken from CoinGecko itself (`/coins/list?include_platform=true` -> `star-atlas` -> `platforms.solana`),
not typed from memory. The same onchain dataset is served keyless by CoinGecko's GeckoTerminal public API, which uses
the same path shape as `/onchain/...` on the Pro API:

```bash
curl "https://api.geckoterminal.com/api/v2/networks/solana/tokens/ATLASXmbPQxBUYbxPsV97usA3fPQYEqzQBUHgiFCUsXx/info"
# Pro equivalent (once the Analyst key arrives):
# curl "https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/ATLASXmbPQxBUYbxPsV97usA3fPQYEqzQBUHgiFCUsXx/info" \
#   -H "x-cg-pro-api-key: $COINGECKO_API_KEY"
```

Trimmed response (description, images and socials removed):

```json
{
 "data": {
  "id": "solana_ATLASXmbPQxBUYbxPsV97usA3fPQYEqzQBUHgiFCUsXx",
  "type": "token",
  "attributes": {
   "address": "ATLASXmbPQxBUYbxPsV97usA3fPQYEqzQBUHgiFCUsXx",
   "name": "Star Atlas",
   "symbol": "ATLAS",
   "decimals": 8,
   "coingecko_coin_id": "star-atlas",
   "gt_score": 66.54545454545455,
   "gt_verified": true,
   "holders": {
    "count": 111815,
    "distribution_percentage": { "top_10": "56.0415", "11_20": "5.5401", "21_40": "4.6714", "rest": "33.747" },
    "last_updated": "2026-12-07T19:11:13Z"
   },
   "mint_authority": "yes",
   "freeze_authority": "no",
   "is_honeypot": "unknown"
  }
 }
}
```

## Cross-check of that answer on Solana (same minute)

```bash
curl -s https://solana-rpc.publicnode.com -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"getAccountInfo","params":["ATLASXmbPQxBUYbxPsV97usA3fPQYEqzQBUHgiFCUsXx",{"encoding":"jsonParsed"}]}'
```

```json
{"result":{"context":{"slot":478698542},"value":{"data":{"parsed":{"info":{"decimals":8,"freezeAuthority":null,
 "isInitialized":true,"mintAuthority":"BVJESvrDeXZcSX5UVdK2Tt57Lur9gyakgCfdX45pVQ1V","supply":"3599900324866448222"},
 "type":"mint"},"program":"spl-token"},"owner":"TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"}}}
```

CoinGecko said mint authority "yes", freeze "no"; the chain agrees (mint authority set, freeze authority null).
That agreement check became a core feature of GameScope.

## Other keyless calls that worked on day 1

- `GET https://api.coingecko.com/api/v3/coins/categories/list` -> found the gaming category id: `gaming` = "Gaming (GameFi)"
- `GET https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&category=gaming&per_page=250` -> 250 gaming coins
- Intersected with `/coins/list?include_platform=true` -> 57 of them have a Solana mint (ATLAS, POLIS, AURY, GMT, ...)
