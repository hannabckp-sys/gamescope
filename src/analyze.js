// The agent's research step: gather CoinGecko onchain + market data and Solana RPC reads,
// turn them into cited facts and descriptive risk flags. No predictions, no recommendations.
import { cg, cgInfo, SourceLedger } from './coingecko.js';
import { readMint, readWalletPosition, rpcDisplayUrl, largestAccounts } from './solana.js';
import { fmtUsd, fmtPrice, fmtPct, fmtSharePct, fmtNum, num, median, short } from './format.js';

const NET = 'solana';
const GAMING_CATEGORY = 'gaming'; // verified via /coins/categories/list: "Gaming (GameFi)"
const DAY = 86_400_000;

// ---------- Solana gaming universe (CoinGecko gaming category ∩ coins with a Solana mint) ----------
export async function solanaGamingUniverse(ledger) {
  const markets = await cg(ledger, 'coins', `/coins/markets?vs_currency=usd&category=${GAMING_CATEGORY}&order=market_cap_desc&per_page=250&page=1&price_change_percentage=24h,7d`, 'Gaming (GameFi) category coins, by market cap', { diskTtlMs: 5 * 60_000 });
  const list = await cg(ledger, 'coins', '/coins/list?include_platform=true', 'Coin list with platform contract addresses (Solana mint lookup)', {
    diskTtlMs: DAY,
    rawTransform: (d) => ({ note: 'Trimmed for display: only coins with a Solana platform address are shown.', count_total: d.length, solana_coins: d.filter(c => c.platforms?.solana).slice(0, 50) }),
  });
  const mintById = new Map(list.data.filter(c => c.platforms?.solana).map(c => [c.id, c.platforms.solana]));
  const coins = markets.data.filter(c => mintById.has(c.id)).map(c => ({
    id: c.id, symbol: c.symbol.toUpperCase(), name: c.name, mint: mintById.get(c.id), image: c.image,
    marketCap: c.market_cap, volume24h: c.total_volume, rank: c.market_cap_rank,
    change24h: c.price_change_percentage_24h_in_currency ?? c.price_change_percentage_24h,
    change7d: c.price_change_percentage_7d_in_currency, fdv: c.fully_diluted_valuation,
  }));
  return { coins, marketsId: markets.id, listId: list.id };
}

// ---------- main analysis ----------
export async function analyzeToken(mint, { wallet } = {}) {
  const L = new SourceLedger();
  const facts = {}; // key -> { label, value, display, src }
  const F = (key, label, value, display, src) => { if (value == null || (typeof value === 'number' && !isFinite(value))) return; facts[key] = { label, value, display, src }; };
  const flags = [];
  const flag = (level, text, cites) => flags.push({ level, text, cites: [...new Set(cites.filter(Boolean))] });

  // 1) Onchain token + info (CoinGecko onchain)
  const tok = await cg(L, 'onchain', `/networks/${NET}/tokens/${mint}`, 'Onchain token data: price, FDV, market cap, liquidity, 24h volume', { optional: true });
  if (!tok.data) {
    const err = tok.error?.status === 404 ? 'CoinGecko has no onchain data for this mint on Solana.' : `Could not load token data (${tok.error?.message}).`;
    return { ok: false, error: err, sources: L.sources };
  }
  const t = tok.data.data.attributes;
  const info = await cg(L, 'onchain', `/networks/${NET}/tokens/${mint}/info`, 'Token info: GT score, mint/freeze authority, holders, honeypot check', { optional: true });
  const i = info.data?.data?.attributes || {};

  const token = { mint, name: t.name, symbol: t.symbol, decimals: t.decimals, image: i.image?.small || t.image_url, coingeckoId: t.coingecko_coin_id, websites: i.websites || [], twitter: i.twitter_handle };
  F('price', 'Price (USD)', num(t.price_usd), fmtPrice(num(t.price_usd)), tok.id);
  F('mcap', 'Market cap', num(t.market_cap_usd), fmtUsd(num(t.market_cap_usd)), tok.id);
  F('fdv', 'FDV', num(t.fdv_usd), fmtUsd(num(t.fdv_usd)), tok.id);
  F('reserve', 'Total DEX liquidity (all pools)', num(t.total_reserve_in_usd), fmtUsd(num(t.total_reserve_in_usd)), tok.id);
  F('vol24', '24h DEX volume', num(t.volume_usd?.h24), fmtUsd(num(t.volume_usd?.h24)), tok.id);
  F('cgSupply', 'Total supply (CoinGecko)', num(t.normalized_total_supply), fmtNum(num(t.normalized_total_supply)), tok.id);
  if (info.data) {
    F('gtScore', 'GT score (0-100)', num(i.gt_score), num(i.gt_score)?.toFixed(1), info.id);
    F('holders', 'Holder count', num(i.holders?.count), fmtNum(num(i.holders?.count)), info.id);
    F('top10', 'Share held by top 10 holders', num(i.holders?.distribution_percentage?.top_10), fmtSharePct(num(i.holders?.distribution_percentage?.top_10)), info.id);
    F('cgMintAuth', 'Mint authority (CoinGecko)', i.mint_authority, i.mint_authority, info.id);
    F('cgFreezeAuth', 'Freeze authority (CoinGecko)', i.freeze_authority, i.freeze_authority, info.id);
    F('honeypot', 'Honeypot check', i.is_honeypot, i.is_honeypot, info.id);
    F('gtVerified', 'GT verified', i.gt_verified, i.gt_verified ? 'yes' : 'no', info.id);
  }

  // 2) Pools
  const pools = await cg(L, 'onchain', `/networks/${NET}/tokens/${mint}/pools?page=1`, 'Pools trading this token (top by liquidity)', { optional: true });
  const poolRows = (pools.data?.data || []).map(p => ({
    address: p.attributes.address, name: p.attributes.name, dex: p.relationships?.dex?.data?.id,
    reserve: num(p.attributes.reserve_in_usd), vol24: num(p.attributes.volume_usd?.h24),
    createdAt: p.attributes.pool_created_at, change24: num(p.attributes.price_change_percentage?.h24),
    tx24: p.attributes.transactions?.h24, priceUsd: num(p.attributes.base_token_price_usd),
    baseIsToken: p.relationships?.base_token?.data?.id === `${NET}_${mint}`,
  })).sort((a, b) => (b.reserve || 0) - (a.reserve || 0));
  const top = poolRows[0];
  if (top) {
    F('poolCount', 'Pools returned (page 1)', poolRows.length, String(poolRows.length), pools.id);
    F('topPoolName', 'Deepest pool', top.name, `${top.name} on ${top.dex}`, pools.id);
    F('topPoolReserve', 'Deepest pool liquidity', top.reserve, fmtUsd(top.reserve), pools.id);
    const buys = poolRows.reduce((s, p) => s + (p.tx24?.buys || 0), 0), sells = poolRows.reduce((s, p) => s + (p.tx24?.sells || 0), 0);
    F('buys24', '24h buys (listed pools)', buys, fmtNum(buys), pools.id);
    F('sells24', '24h sells (listed pools)', sells, fmtNum(sells), pools.id);
    F('traders24', '24h unique traders (deepest pool)', top.tx24?.unique_traders, fmtNum(top.tx24?.unique_traders), pools.id);
    const oldest = poolRows.map(p => p.createdAt).filter(Boolean).sort()[0];
    if (oldest) F('oldestPool', 'Oldest listed pool created', oldest, oldest.slice(0, 10), pools.id);
  }

  // 3) Recent trades + daily OHLCV from the deepest pool
  let trades = [], ohlcv = [];
  if (top) {
    const tr = await cg(L, 'onchain', `/networks/${NET}/pools/${top.address}/trades`, `Recent trades in ${top.name}`, { optional: true });
    trades = (tr.data?.data || []).map(x => x.attributes).map(a => ({ at: a.block_timestamp, kind: a.kind, usd: num(a.volume_in_usd), tx: a.tx_hash, from: a.tx_from_address }));
    if (trades.length) {
      const big = trades.reduce((m, x) => (x.usd > (m?.usd || 0) ? x : m), null);
      const tb = trades.filter(x => x.kind === 'buy').length;
      F('tradesN', 'Recent trades returned', trades.length, String(trades.length), tr.id);
      F('tradesBuys', 'Buys among recent trades', tb, String(tb), tr.id);
      const span = (new Date(trades[0].at) - new Date(trades[trades.length - 1].at)) / 3600_000;
      F('tradesSpanH', 'Hours covered by recent trades', span, span < 1 ? `${Math.round(span * 60)} minutes` : `${span.toFixed(1)} hours`, tr.id);
      F('bigTrade', 'Largest recent trade', big?.usd, fmtUsd(big?.usd), tr.id);
      const uniq = new Set(trades.map(x => x.from)).size;
      F('tradesWallets', 'Distinct wallets in recent trades', uniq, String(uniq), tr.id);
    }
    const oh = await cg(L, 'onchain', `/networks/${NET}/pools/${top.address}/ohlcv/day?limit=30&currency=usd${top.baseIsToken ? '' : '&token=quote'}`, `Daily OHLCV (30d, USD) for ${top.name}`, { optional: true });
    ohlcv = (oh.data?.data?.attributes?.ohlcv_list || []).map(([ts, o, h, l, c, v]) => ({ t: ts * 1000, o, h, l, c, v })).sort((a, b) => a.t - b.t);
    if (ohlcv.length > 1) {
      const hi = Math.max(...ohlcv.map(x => x.h)), lo = Math.min(...ohlcv.map(x => x.l));
      const chg = (ohlcv.at(-1).c / ohlcv[0].o - 1) * 100;
      F('ohlcvDays', 'Days of OHLCV', ohlcv.length, String(ohlcv.length), oh.id);
      F('ohlcvHigh', '30d high (deepest pool)', hi, fmtPrice(hi), oh.id);
      F('ohlcvLow', '30d low (deepest pool)', lo, fmtPrice(lo), oh.id);
      F('ohlcvChange', 'Change over the OHLCV window', chg, fmtPct(chg), oh.id);
      const avgVol = ohlcv.reduce((s, x) => s + x.v, 0) / ohlcv.length;
      F('ohlcvAvgVol', 'Average daily volume (deepest pool)', avgVol, fmtUsd(avgVol), oh.id);
    }
  }

  // 4) Top holders (Analyst/paid plans). Falls back to RPC largest accounts when available.
  let topHolders = null;
  if (cgInfo().mode !== 'public') {
    const th = await cg(L, 'onchain', `/networks/${NET}/tokens/${mint}/top_holders?holders=10`, 'Top 10 holders', { optional: true });
    const list = th.data?.data?.attributes?.holders;
    if (list?.length) {
      topHolders = list.map(h => ({ address: h.address, label: h.label, pct: num(h.percentage), amount: num(h.amount), usd: num(h.value) }));
      F('topHolder1', 'Largest holder share', topHolders[0].pct, fmtSharePct(topHolders[0].pct), th.id);
      F('topHolder1Addr', 'Largest holder', topHolders[0].address, short(topHolders[0].address) + (topHolders[0].label ? ` (${topHolders[0].label})` : ''), th.id);
    }
  }

  // 5) Solana RPC cross-check of the mint account
  let chain = null;
  try {
    chain = await readMint(mint);
    const id = L.add({ label: `Solana RPC getAccountInfo(${short(mint)}) — mint account`, url: `${rpcDisplayUrl()} · getAccountInfo ${mint} (jsonParsed)`, data: chain, fetchedAt: new Date().toISOString() });
    chain.src = id;
    F('rpcProgram', 'Token program (onchain)', chain.programName, chain.programName, id);
    F('rpcMintAuth', 'Mint authority (onchain)', chain.mintAuthority || 'none', chain.mintAuthority ? short(chain.mintAuthority) : 'none (revoked)', id);
    F('rpcFreezeAuth', 'Freeze authority (onchain)', chain.freezeAuthority || 'none', chain.freezeAuthority ? short(chain.freezeAuthority) : 'none', id);
    F('rpcSupply', 'Supply (onchain)', chain.supply, fmtNum(chain.supply), id);
    F('rpcSlot', 'Read at slot', chain.slot, String(chain.slot), id);
    if (!holdersCovered(topHolders)) {
      const la = await largestAccounts(mint);
      if (la?.length && chain.supply) {
        const pct = la.slice(0, 10).reduce((s, a) => s + Number(a.uiAmountString), 0) / chain.supply * 100;
        const lid = L.add({ label: 'Solana RPC getTokenLargestAccounts', url: `${rpcDisplayUrl()} · getTokenLargestAccounts ${mint}`, data: la, fetchedAt: new Date().toISOString() });
        F('rpcTop10Accts', 'Top 10 token accounts share (onchain)', pct, fmtSharePct(pct), lid);
      }
    }
  } catch (e) {
    L.add({ label: 'Solana RPC getAccountInfo', url: `${rpcDisplayUrl()} · getAccountInfo ${mint}`, ok: false, error: e.message, fetchedAt: new Date().toISOString() });
  }

  // 6) Market + category context (CoinGecko REST)
  let coin = null;
  if (token.coingeckoId) {
    const c = await cg(L, 'coins', `/coins/${token.coingeckoId}?localization=false&tickers=false&market_data=true&community_data=false&developer_data=false&sparkline=false`, `Coin profile: ${token.coingeckoId} (categories, market data)`, {
      optional: true,
      rawTransform: (d) => ({ id: d.id, symbol: d.symbol, name: d.name, categories: d.categories, platforms: d.platforms, market_cap_rank: d.market_cap_rank, market_data: d.market_data && { current_price: { usd: d.market_data.current_price?.usd }, market_cap: { usd: d.market_data.market_cap?.usd }, total_volume: { usd: d.market_data.total_volume?.usd }, circulating_supply: d.market_data.circulating_supply, total_supply: d.market_data.total_supply, max_supply: d.market_data.max_supply, ath: { usd: d.market_data.ath?.usd }, ath_date: { usd: d.market_data.ath_date?.usd }, price_change_percentage_7d: d.market_data.price_change_percentage_7d, price_change_percentage_30d: d.market_data.price_change_percentage_30d } }),
    });
    if (c.data) {
      const md = c.data.market_data || {};
      coin = { categories: c.data.categories || [], rank: c.data.market_cap_rank };
      F('cgCategories', 'CoinGecko categories', coin.categories, coin.categories.slice(0, 6).join(', '), c.id);
      F('cgRank', 'CoinGecko market cap rank', coin.rank, coin.rank ? `#${coin.rank}` : null, c.id);
      F('cgCirc', 'Circulating supply (CoinGecko)', md.circulating_supply, fmtNum(md.circulating_supply), c.id);
      F('cgAth', 'All-time high (CoinGecko)', md.ath?.usd, fmtPrice(md.ath?.usd), c.id);
      if (md.ath?.usd && md.current_price?.usd) { const d = (md.current_price.usd / md.ath.usd - 1) * 100; F('cgFromAth', 'Distance from all-time high', d, fmtPct(d, Math.abs(d) > 99 ? 2 : 1), c.id); }
      F('cgAthDate', 'All-time high date', md.ath_date?.usd, md.ath_date?.usd?.slice(0, 10), c.id);
    }
  }

  const cats = await cg(L, 'coins', '/coins/categories?order=market_cap_desc', 'All categories with market data', {
    optional: true, diskTtlMs: 10 * 60_000,
    rawTransform: (d) => d.filter(x => /gam/i.test(x.id)),
  });
  const gamingCat = cats.data?.find(x => x.id === GAMING_CATEGORY);
  if (gamingCat) {
    F('catMcap', 'Gaming (GameFi) category market cap', gamingCat.market_cap, fmtUsd(gamingCat.market_cap), cats.id);
    F('catChange', 'Gaming (GameFi) category 24h market cap change', gamingCat.market_cap_change_24h, fmtPct(gamingCat.market_cap_change_24h, 2), cats.id);
    F('catVol', 'Gaming (GameFi) category 24h volume', gamingCat.volume_24h, fmtUsd(gamingCat.volume_24h), cats.id);
  }

  // 7) Peer comparison vs Solana gaming tokens
  let peers = null;
  try {
    const uni = await solanaGamingUniverse(L);
    const coins = uni.coins;
    const self = coins.find(c => c.mint === mint);
    const mc = self?.marketCap ?? num(t.market_cap_usd) ?? num(t.fdv_usd);
    const vol = self?.volume24h ?? num(t.volume_usd?.h24);
    const others = coins.filter(c => c.mint !== mint);
    const sorted = [...coins.filter(c => c.marketCap)].sort((a, b) => b.marketCap - a.marketCap);
    const pos = self ? sorted.findIndex(c => c.id === self.id) + 1 : sorted.filter(c => c.marketCap > (mc || 0)).length + 1;
    const ratio = mc && vol != null ? vol / mc * 100 : null;
    const peerRatio = median(others.map(c => (c.marketCap ? c.volume24h / c.marketCap * 100 : null)));
    const peer7d = median(others.map(c => c.change7d));
    const nearest = [...others].filter(c => c.marketCap).sort((a, b) => Math.abs(Math.log((a.marketCap) / (mc || 1))) - Math.abs(Math.log((b.marketCap) / (mc || 1)))).slice(0, 6).sort((a, b) => b.marketCap - a.marketCap);
    peers = { universeSize: coins.length, position: pos, inCategory: !!self, nearest, src: uni.marketsId, mapSrc: uni.listId, self: self || null };
    F('peerUniverse', 'Solana tokens in CoinGecko Gaming category (top 250 by mcap)', coins.length, String(coins.length), uni.marketsId);
    F('peerPos', 'Market cap position among those Solana gaming tokens', pos, `#${pos} of ${coins.length + (self ? 0 : 1)}`, uni.marketsId);
    F('volMcap', 'Token 24h volume / market cap (CoinGecko, all tracked venues)', ratio, fmtSharePct(ratio), self ? uni.marketsId : tok.id);
    F('peerVolMcap', 'Median peer 24h volume / market cap', peerRatio, fmtSharePct(peerRatio), uni.marketsId);
    if (self) F('self7d', 'Token 7d price change', self.change7d, fmtPct(self.change7d), uni.marketsId);
    F('peer7d', 'Median peer 7d price change', peer7d, fmtPct(peer7d), uni.marketsId);
  } catch (e) { /* peers optional */ }

  // 8) Optional wallet exposure (read-only)
  let position = null;
  if (wallet) {
    try {
      const p = await readWalletPosition(wallet, mint, chain?.program);
      const id = L.add({ label: `Solana RPC: wallet ${short(wallet)} position (${p.method}) + getBalance`, url: `${rpcDisplayUrl()} · ${p.method === 'getTokenAccountsByOwner' ? 'getTokenAccountsByOwner' : 'getAccountInfo(ATA)'} + getBalance ${wallet}`, data: p, fetchedAt: new Date().toISOString() });
      const price = num(t.price_usd);
      const usd = p.amount * (price || 0);
      position = { ...p, usd, src: id };
      F('walletAmount', 'Your token balance', p.amount, `${fmtNum(p.amount, 2)} ${token.symbol}`, id);
      F('walletUsd', 'Your position value (balance × CoinGecko price)', usd, fmtUsd(usd), id);
      F('walletSol', 'Your SOL balance', p.solBalance, `${fmtNum(p.solBalance, 4)} SOL`, id);
      const sup = chain?.supply || num(t.normalized_total_supply);
      if (sup && p.amount) F('walletSupplyPct', 'Your share of total supply', p.amount / sup * 100, fmtSharePct(p.amount / sup * 100), id);
      if (top?.reserve && usd) F('walletVsPool', 'Your position vs deepest pool liquidity', usd / top.reserve * 100, fmtSharePct(usd / top.reserve * 100), id);
      if (num(t.volume_usd?.h24) && usd) F('walletVsVol', 'Your position vs 24h DEX volume', usd / num(t.volume_usd.h24) * 100, fmtSharePct(usd / num(t.volume_usd.h24) * 100), id);
    } catch (e) {
      L.add({ label: `Solana RPC wallet read ${short(wallet)}`, url: `${rpcDisplayUrl()}`, ok: false, error: e.message, fetchedAt: new Date().toISOString() });
    }
  }

  // Missing data is reported as missing, never as zero.
  const gaps = [];
  if (!facts.price) gaps.push({ text: 'CoinGecko returned no price for this mint (no active pool).', cites: [tok.id] });
  if (!top) gaps.push({ text: 'CoinGecko lists no DEX pools for this mint, so liquidity, trades and price candles are unavailable.', cites: [pools.id] });
  else {
    if (!trades.length) gaps.push({ text: `No recent trades were returned for ${top.name}.`, cites: [] });
    if (ohlcv.length < 2) gaps.push({ text: `Fewer than 2 daily candles exist for ${top.name}, so no price range is shown.`, cites: [] });
  }
  if (cgInfo().mode !== 'public' && !topHolders) gaps.push({ text: 'CoinGecko returned no top-holder list for this mint.', cites: [] });
  if (!info.data) gaps.push({ text: 'CoinGecko returned no token info (GT score, authorities, holders) for this mint.', cites: [info.id] });
  if (!token.coingeckoId) gaps.push({ text: 'This mint is not mapped to a CoinGecko coin page, so category, all-time-high and peer data are skipped.', cites: [tok.id] });
  if (!chain) gaps.push({ text: 'The Solana RPC read of the mint account failed, so onchain authorities and supply were not cross-checked.', cites: [] });
  buildFlags({ facts, flag, chain, top, info: i, t });
  return { ok: true, mode: cgInfo().mode, token, facts, flags, gaps, pools: poolRows.slice(0, 5), trades: trades.slice(0, 12), ohlcv, topHolders, chain, peers, position, sources: L.sources, raw: Object.fromEntries(L.raw) };
}

function holdersCovered(th) { return !!(th && th.length); }

// Descriptive flags with citations. Thresholds are simple and stated in the text.
function buildFlags({ facts, flag, chain }) {
  if (chain && chain.supply === 0) flag('high', 'Onchain supply of this mint is 0 (burned, migrated or unused), so other figures in this memo may be empty or stale.', [chain.src]);
  const f = (k) => facts[k];
  const c = (k) => f(k)?.src;
  // Authorities: CoinGecko vs onchain
  if (chain) {
    if (chain.mintAuthority) flag('high', `Mint authority is still active onchain (${f('rpcMintAuth').display}), so new supply can be minted.`, [c('rpcMintAuth')]);
    else flag('ok', 'Mint authority is revoked onchain, so supply cannot grow by minting.', [c('rpcMintAuth')]);
    if (chain.freezeAuthority) flag('high', `Freeze authority is set onchain (${f('rpcFreezeAuth').display}); token accounts can be frozen.`, [c('rpcFreezeAuth')]);
    const cgM = f('cgMintAuth')?.value, cgF = f('cgFreezeAuth')?.value;
    const yes = (v) => v === 'yes' ? true : v === 'no' ? false : null;
    if (cgM && yes(cgM) !== null && yes(cgM) !== !!chain.mintAuthority) flag('medium', `CoinGecko reports mint authority "${cgM}" but the onchain mint account says ${chain.mintAuthority ? 'it is set' : 'it is revoked'}; data may be stale.`, [c('cgMintAuth'), c('rpcMintAuth')]);
    else if (cgM && yes(cgM) !== null) flag('ok', `CoinGecko's mint-authority field ("${cgM}") matches the onchain mint account.`, [c('cgMintAuth'), c('rpcMintAuth')]);
    if (cgF && yes(cgF) !== null && yes(cgF) !== !!chain.freezeAuthority) flag('medium', `CoinGecko reports freeze authority "${cgF}" but onchain it is ${chain.freezeAuthority ? 'set' : 'not set'}.`, [c('cgFreezeAuth'), c('rpcFreezeAuth')]);
    const cs = f('cgSupply')?.value, rs = chain.supply;
    if (cs && rs) { const d = (rs / cs - 1) * 100; if (Math.abs(d) > 1) flag('medium', `Onchain supply (${fmtNum(rs)}) differs from CoinGecko's total supply (${fmtNum(cs)}) by ${fmtPct(d, 2)}.`, [c('rpcSupply'), c('cgSupply')]); else flag('ok', `Onchain supply (${fmtNum(rs)}) matches CoinGecko's total supply within ${Math.abs(d) < 0.01 ? '0.01%' : fmtSharePct(Math.abs(d))}.`, [c('rpcSupply'), c('cgSupply')]); }
    if (chain.programName === 'Token-2022' && chain.extensions?.length) {
      const risky = chain.extensions.filter(x => ['transferFeeConfig', 'transferHook', 'permanentDelegate', 'defaultAccountState', 'nonTransferable', 'pausableConfig'].includes(x));
      if (risky.length) flag('high', `Token-2022 mint with control extensions: ${risky.join(', ')} (can add fees, hooks, a permanent delegate or frozen-by-default accounts).`, [chain.src]);
      else flag('info', `Token-2022 mint; extensions present: ${chain.extensions.join(', ')} (metadata only, no fee/hook/delegate extensions).`, [chain.src]);
    }
  }
  const top10 = f('top10')?.value;
  if (top10 != null) flag(top10 > 50 ? 'high' : top10 > 30 ? 'medium' : 'ok', `Top 10 holders hold ${f('top10').display} of supply${top10 > 50 ? ' (above 50%: concentrated)' : ''}. This can include exchange, treasury and pool accounts.`, [c('top10')]);
  const gt = f('gtScore')?.value;
  if (gt != null) flag(gt < 40 ? 'high' : gt < 60 ? 'medium' : 'ok', `GT score is ${f('gtScore').display}/100.`, [c('gtScore')]);
  const hp = f('honeypot')?.value;
  if (hp === 'yes') flag('high', 'CoinGecko flags this token as a possible honeypot.', [c('honeypot')]);
  else if (hp === 'unknown') flag('info', 'Honeypot check result is "unknown" on CoinGecko.', [c('honeypot')]);
  const res = f('reserve')?.value;
  const price = f('price')?.value;
  const solFdv = chain?.supply && price ? chain.supply * price : null; // value of the supply that exists on THIS Solana mint
  const mcapV = f('mcap')?.value;
  const multichain = solFdv != null && mcapV != null && mcapV > solFdv * 1.5;
  if (multichain) flag('info', `CoinGecko's market cap (${f('mcap').display}) is larger than this Solana mint's supply times price (${fmtUsd(solFdv)}), so the token likely also exists on other chains. Market cap and "all venues" volume cover every chain; DEX liquidity here is Solana only.`, [c('mcap'), c('rpcSupply'), c('price')]);
  const mc = multichain ? solFdv : (mcapV || f('fdv')?.value);
  if (res != null && mc) { const r = res / mc * 100; flag(r < 2 ? 'high' : r < 5 ? 'medium' : 'ok', `Solana DEX liquidity (${f('reserve').display}) is ${fmtSharePct(r)} of ${multichain ? "this mint's supply value" : 'market cap'} (${fmtUsd(mc)}).${r < 2 ? ' Thin relative to size.' : ''}`, [c('reserve'), multichain ? c('rpcSupply') : (c('mcap') || c('fdv'))]); }
  const tp = f('topPoolReserve')?.value;
  if (res != null && tp != null && tp > res * 1.05) flag('info', `The deepest pool's liquidity (${f('topPoolReserve').display}) is larger than the token-level total liquidity (${f('reserve').display}); the two endpoints aggregate differently, so treat liquidity figures as approximate.`, [c('topPoolReserve'), c('reserve')]);
  const v = f('vol24')?.value;
  if (v != null && v < 10_000) flag('medium', v === 0 ? `No DEX volume was recorded in the last 24h (${f('vol24').display}).` : `24h DEX volume is ${f('vol24').display}, below $10K.`, [c('vol24')]);
  const vm = f('volMcap')?.value, pvm = f('peerVolMcap')?.value;
  if (vm != null && pvm != null) flag('info', `24h trading volume (all CoinGecko-tracked venues) is ${f('volMcap').display} of market cap vs a ${f('peerVolMcap').display} median across Solana gaming peers.`, [c('volMcap'), c('peerVolMcap')]);
  const fromAth = f('cgFromAth')?.value;
  if (fromAth != null && fromAth < -90) flag('info', `Price is ${f('cgFromAth').display} from its all-time high (${f('cgAth').display}, ${f('cgAthDate')?.display}).`, [c('cgFromAth')]);
  const wp = f('walletVsPool')?.value;
  if (wp != null && wp > 10) flag('high', `Your position equals ${f('walletVsPool').display} of the deepest pool's liquidity; exiting would likely move the price a lot.`, [c('walletVsPool'), c('topPoolReserve')]);
}
