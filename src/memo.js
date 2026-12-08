// Memo writer. Default: deterministic template (no key needed). Optional: any OpenAI-compatible LLM,
// constrained to the cited facts and validated afterwards (numbers must come from the facts, no advice language).
import { config } from './config.js';

const DISCLAIMER = 'Descriptive research only, generated from public market and onchain data. Not financial advice, not a recommendation to buy, sell or hold, and not a price prediction. Data by CoinGecko API.';

export function templateMemo(a) {
  const f = a.facts, T = a.token;
  const v = (k) => (f[k] ? `${f[k].display} [${f[k].src}]` : null);
  const lines = [];
  lines.push(`## ${T.name} (${T.symbol}) — due-diligence memo`);
  // Snapshot
  let s = f.price ? `**Snapshot.** ${T.symbol} trades at ${v('price')}` : `**Snapshot.** CoinGecko returned no onchain price for ${T.symbol} (price: n/a)`;
  if (f.mcap) s += ` with a market cap of ${v('mcap')}`;
  if (f.fdv) s += `${f.mcap ? ' and' : ' with'} an FDV of ${v('fdv')}`;
  s += '.';
  if (f.vol24) s += ` Onchain DEX volume over 24h was ${v('vol24')}`;
  if (f.reserve) s += `, against ${v('reserve')} of total DEX liquidity`;
  if (f.vol24 || f.reserve) s += '.';
  if (f.topPoolName) s += ` The deepest pool is ${v('topPoolName')} with ${v('topPoolReserve')} in liquidity; the oldest listed pool dates from ${v('oldestPool')}.`;
  lines.push(s);
  // Token safety
  let k = `**Token controls.**`;
  if (f.rpcProgram) k += ` The mint is owned by the ${v('rpcProgram')} program. Read directly from Solana at slot ${v('rpcSlot')}, mint authority is ${v('rpcMintAuth')} and freeze authority is ${v('rpcFreezeAuth')}.`;
  if (f.cgMintAuth || f.cgFreezeAuth) k += ` CoinGecko's token info reports mint authority: ${v('cgMintAuth') || 'n/a'}, freeze authority: ${v('cgFreezeAuth') || 'n/a'}.`;
  if (f.gtScore) k += ` GT score: ${v('gtScore')}/100${f.honeypot ? `; honeypot check: ${v('honeypot')}` : ''}.`;
  else if (f.honeypot) k += ` Honeypot check: ${v('honeypot')}.`;
  if (f.rpcSupply && f.cgSupply) k += ` Supply onchain is ${v('rpcSupply')} vs ${v('cgSupply')} on CoinGecko.`;
  lines.push(k);
  // Holders
  if (f.holders || f.top10 || f.topHolder1) {
    let h = `**Holders.**`;
    if (f.holders) h += ` ${v('holders')} holders.`;
    if (f.top10) h += ` The top 10 hold ${v('top10')} of supply.`;
    if (f.topHolder1) h += ` The largest holder, ${v('topHolder1Addr')}, has ${v('topHolder1')}.`;
    if (f.rpcTop10Accts) h += ` Onchain, the 10 largest token accounts hold ${v('rpcTop10Accts')}.`;
    lines.push(h);
  }
  // Activity
  let act = `**Activity.**`;
  if (f.buys24) act += ` Across the listed pools there were ${v('buys24')} buys and ${v('sells24')} sells in 24h${f.traders24 ? `; the deepest pool saw ${v('traders24')} unique traders` : ''}.`;
  if (f.tradesN) act += ` The latest ${v('tradesN')} trades in that pool cover ${v('tradesSpanH')}, came from ${v('tradesWallets')} distinct wallets, ${v('tradesBuys')} were buys, and the largest was ${v('bigTrade')}.`;
  if (f.ohlcvDays) act += ` Over the last ${v('ohlcvDays')} days of daily candles the pool price ranged from ${v('ohlcvLow')} to ${v('ohlcvHigh')}, a ${v('ohlcvChange')} move across the window, with ${v('ohlcvAvgVol')} average daily volume.`;
  if (f.cgAth) act += ` CoinGecko lists an all-time high of ${v('cgAth')} on ${v('cgAthDate')}, ${v('cgFromAth')} from today.`;
  if (act !== `**Activity.**`) lines.push(act);
  // Peers
  if (f.peerPos) {
    let p = `**Versus Solana gaming peers.** Among ${v('peerUniverse')} Solana tokens in CoinGecko's Gaming (GameFi) category, ${T.symbol} sits at ${v('peerPos')} by market cap.`;
    if (f.volMcap && f.peerVolMcap) p += ` Its 24h volume equals ${v('volMcap')} of market cap, vs a peer median of ${v('peerVolMcap')}.`;
    if (f.self7d && f.peer7d) p += ` 7-day price change: ${v('self7d')} vs a peer median of ${v('peer7d')}.`;
    if (f.catChange) p += ` The whole Gaming (GameFi) category is worth ${v('catMcap')}, ${v('catChange')} in 24h.`;
    if (f.cgCategories) p += ` CoinGecko tags: ${v('cgCategories')}.`;
    lines.push(p);
  }
  // Wallet
  if (f.walletAmount) {
    let w = `**Your wallet (read-only).** You hold ${v('walletAmount')}, worth about ${v('walletUsd')} at the CoinGecko onchain price, plus ${v('walletSol')}.`;
    if (f.walletSupplyPct) w += ` That is ${v('walletSupplyPct')} of total supply`;
    if (f.walletVsPool) w += `, ${v('walletVsPool')} of the deepest pool's liquidity`;
    if (f.walletVsVol) w += ` and ${v('walletVsVol')} of 24h DEX volume`;
    if (f.walletSupplyPct || f.walletVsPool) w += '.';
    lines.push(w);
  }
  // Data gaps: missing data is stated as missing, never shown as zero
  if (a.gaps?.length) {
    lines.push('**Data gaps (missing, not zero).**');
    for (const g of a.gaps) lines.push(`- ⚪ ${g.text} ${g.cites.filter(Boolean).map(c => `[${c}]`).join('')}`.trim());
  }
  // Flags
  if (a.flags.length) {
    lines.push('**Risk flags.**');
    for (const fl of a.flags) lines.push(`- ${icon(fl.level)} ${fl.text} ${fl.cites.map(c => `[${c}]`).join('')}`);
  }
  lines.push(`_${DISCLAIMER}_`);
  return lines.join('\n\n');
}
const icon = (l) => ({ high: '🔴', medium: '🟠', info: '🔵', ok: '🟢' }[l] || '•');

const BANNED = [/\b(should|consider|recommend\w*|good time to)\s+(buy|sell|hold|accumulat\w*|exit|enter)/i, /\b(buy|sell) (now|signal)\b/i, /\b(will|going to|likely to|expected to)\s+(rise|fall|pump|dump|moon|increase|decrease|go up|go down|rally|crash)/i, /price target/i, /\bto the moon\b/i, /undervalued|overvalued|guaranteed|bullish|bearish/i];

// Every number in the LLM memo must appear in a fact's display string or a citation id.
export function validateMemo(text, a) {
  const allowed = new Set();
  const addNums = (s) => (String(s).match(/\d[\d,]*\.?\d*/g) || []).forEach(n => allowed.add(n.replace(/,/g, '')));
  Object.values(a.facts).forEach(x => addNums(x.display));
  a.flags.forEach(x => addNums(x.text));
  (a.gaps || []).forEach(x => addNums(x.text));
  addNums(a.token.name + ' ' + a.token.symbol + ' ' + a.token.mint);
  addNums('0 1 10 24 7 30 100 50 2 5'); // structural numbers: "top 10", "24h", "7-day", "/100"
  const stripped = text.replace(/\[S\d+\]/g, '');
  const bad = (stripped.match(/\d[\d,]*\.?\d*/g) || []).map(n => n.replace(/,/g, '').replace(/\.$/, '')).filter(n => !allowed.has(n));
  const advice = BANNED.filter(r => r.test(stripped)).map(String);
  return { ok: bad.length === 0 && advice.length === 0, unsupportedNumbers: [...new Set(bad)].slice(0, 10), adviceHits: advice };
}

export async function writeMemo(a) {
  const template = templateMemo(a);
  if (!config.llm.key) return { writer: 'template', memo: template };
  const factLines = Object.entries(a.facts).map(([k, x]) => `- ${x.label}: ${x.display} [${x.src}]`).join('\n');
  const gapLines = (a.gaps || []).map(x => `- ${x.text} ${x.cites.map(c => `[${c}]`).join('')}`).join('\n');
  const flagLines = a.flags.map(x => `- (${x.level}) ${x.text} ${x.cites.map(c => `[${c}]`).join('')}`).join('\n');
  const sys = `You are GameScope, a due-diligence analyst for Solana gaming tokens. Write a concise markdown memo (max ~250 words) with sections: Snapshot, Token controls, Holders, Activity, Versus Solana gaming peers${a.facts.walletAmount ? ', Your wallet (read-only)' : ''}, Risk flags.
Hard rules:
1. Use ONLY the facts provided. Every number you write must be copied exactly as shown in the facts (same formatting) and followed immediately by its citation tag like [S3].
2. Do not compute new numbers. Do not invent facts.
3. Be descriptive. Never recommend buying, selling or holding, never predict prices, never use words like bullish, bearish, undervalued, overvalued.
4. End with: "_${DISCLAIMER}_"`;
  const user = `Token: ${a.token.name} (${a.token.symbol}), mint ${a.token.mint}\n\nFACTS:\n${factLines}\n\nRISK FLAGS:\n${flagLines}\n\nDATA GAPS (say these are missing, never write 0):\n${gapLines || '- none'}`;
  try {
    const res = await fetch(`${config.llm.baseUrl}/chat/completions`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${config.llm.key}` },
      body: JSON.stringify({ model: config.llm.model, temperature: 0.2, messages: [{ role: 'system', content: sys }, { role: 'user', content: user }] }),
    });
    if (!res.ok) throw new Error(`LLM HTTP ${res.status}`);
    const j = await res.json();
    const memo = j.choices?.[0]?.message?.content?.trim();
    if (!memo) throw new Error('empty LLM response');
    const check = validateMemo(memo, a);
    if (!check.ok) return { writer: 'template', memo: template, note: `LLM memo rejected by grounding check (unsupported numbers: ${check.unsupportedNumbers.join(', ') || 'none'}; advice phrases: ${check.adviceHits.length}). Showing template memo.` };
    const final = /Data by CoinGecko API/i.test(memo) ? memo : `${memo}\n\n_${DISCLAIMER}_`;
    return { writer: `llm:${config.llm.model}`, memo: final, check };
  } catch (e) {
    return { writer: 'template', memo: template, note: `LLM unavailable (${e.message}); showing template memo.` };
  }
}
