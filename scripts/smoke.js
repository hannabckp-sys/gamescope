// End-to-end smoke test against a running server: node scripts/smoke.js [baseUrl]
const base = process.argv[2] || `http://localhost:${process.env.PORT || 3030}`;
const MINT = 'ATLASXmbPQxBUYbxPsV97usA3fPQYEqzQBUHgiFCUsXx'; // Star Atlas (from CoinGecko /coins/list platforms.solana)
const st = await (await fetch(base + '/api/status')).json();
console.log('mode:', st.coingecko.mode, '| memo writer:', st.llm.enabled ? st.llm.model : 'template');
const tk = await (await fetch(base + '/api/tokens')).json();
console.log('solana gaming tokens:', tk.tokens.length);
const r = await (await fetch(`${base}/api/analyze?mint=${MINT}`)).json();
if (!r.ok) { console.error('FAIL', r.error); process.exit(1); }
const cites = (r.memo.memo.match(/\[S\d+\]/g) || []).length;
const failed = r.sources.filter(s => !s.ok).map(s => s.label);
console.log(`${r.token.symbol}: ${r.sources.length} sources, ${cites} citations, ${r.flags.length} flags, ${(r.tookMs / 1000).toFixed(1)}s`);
if (failed.length) console.log('optional sources that failed:', failed);
if (!/Data by CoinGecko API/.test(r.memo.memo)) { console.error('FAIL: attribution missing'); process.exit(1); }
console.log('OK');
