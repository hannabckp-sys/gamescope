// Central config. Secrets are read from env only and never sent to the browser.
const env = process.env;

export const config = {
  port: Number(env.PORT || 3030),
  cgProKey: (env.COINGECKO_API_KEY || '').trim(),
  cgDemoKey: (env.COINGECKO_DEMO_API_KEY || '').trim(),
  rpcUrl: (env.SOLANA_RPC_URL || 'https://solana-rpc.publicnode.com').trim(),
  llm: {
    key: (env.LLM_API_KEY || '').trim(),
    baseUrl: (env.LLM_BASE_URL || 'https://api.openai.com/v1').trim().replace(/\/$/, ''),
    model: (env.LLM_MODEL || 'gpt-4o-mini').trim(),
  },
};

// Which CoinGecko access mode we are in.
//  pro    -> hackathon Analyst key (pro-api.coingecko.com, x-cg-pro-api-key)
//  demo   -> free Demo key (api.coingecko.com, x-cg-demo-api-key)
//  public -> no key: keyless CoinGecko REST for /coins/*, GeckoTerminal public API for onchain paths
export function cgMode() {
  if (config.cgProKey) return 'pro';
  if (config.cgDemoKey) return 'demo';
  return 'public';
}
