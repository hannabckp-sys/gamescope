// GameScope server: serves the UI and a small JSON API. The CoinGecko key never leaves this process.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './src/config.js';
import { cgInfo, SourceLedger } from './src/coingecko.js';
import { analyzeToken, solanaGamingUniverse } from './src/analyze.js';
import { writeMemo } from './src/memo.js';
import { isValidAddress, rpcDisplayUrl } from './src/solana.js';
import { clientIp, checkApiRate, acquireRun, cacheGet, cacheSet, scrub, scrubDeep, LIMITS } from './src/guard.js';

const PUB = path.resolve('public');
const reports = new Map(); // id -> analysis (for /api/raw source viewer)
const PUBLIC_MODE = process.env.PUBLIC_MODE === '1';
let tokensCache = null; // { at, body }
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

const SEC_HEADERS = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY', 'content-security-policy': "default-src 'self'; img-src 'self' https: data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'" };
const send = (res, code, obj, extra = {}) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...SEC_HEADERS, ...extra }); res.end(scrub(JSON.stringify(obj))); };

const server = http.createServer(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { ok: false, error: 'Method not allowed' }, { allow: 'GET, HEAD' });
  if ((req.url || '').length > 600) return send(res, 414, { ok: false, error: 'URL too long' });
  let u; try { u = new URL(req.url, 'http://x'); } catch { return send(res, 400, { ok: false, error: 'Bad request' }); }
  const ip = clientIp(req);
  try {
    if (u.pathname.startsWith('/api/') && !checkApiRate(ip)) return send(res, 429, { ok: false, error: 'Too many requests. Please slow down and try again in a minute.' }, { 'retry-after': '60' });
    if (u.pathname === '/api/status') {
      const ci = cgInfo();
      return send(res, 200, { coingecko: { mode: ci.mode, coinsBase: ci.coinsBase, onchainBase: ci.onchainBase, keyHeader: ci.keyHeader }, rpc: PUBLIC_MODE ? 'public Solana RPC' : rpcDisplayUrl(), llm: config.llm.key ? { enabled: true, model: config.llm.model } : { enabled: false }, public: PUBLIC_MODE, limits: PUBLIC_MODE ? { runsPerMinutePerVisitor: LIMITS.perIpPerMin, runsPerDayPerVisitor: LIMITS.perIpPerDay, cacheMinutes: LIMITS.cacheTtlMs / 60000 } : undefined });
    }
    if (u.pathname === '/api/tokens') {
      if (!tokensCache || Date.now() - tokensCache.at > LIMITS.cacheTtlMs) {
        const uni = await solanaGamingUniverse(new SourceLedger());
        tokensCache = { at: Date.now(), body: { tokens: uni.coins, source: 'CoinGecko /coins/markets?category=gaming ∩ /coins/list?include_platform=true (Solana mints)' } };
      }
      return send(res, 200, tokensCache.body);
    }
    if (u.pathname === '/api/analyze') {
      const mint = (u.searchParams.get('mint') || '').trim();
      const wallet = (u.searchParams.get('wallet') || '').trim() || undefined;
      if (!isValidAddress(mint)) return send(res, 400, { ok: false, error: 'That does not look like a Solana mint address.' });
      if (wallet && !isValidAddress(wallet)) return send(res, 400, { ok: false, error: 'Invalid wallet address.' });
      const t0 = Date.now();
      const ckey = `${mint}|${wallet || ''}`;
      let cached = cacheGet(ckey);
      if (cached) return send(res, 200, { ...cached.pub, tookMs: Date.now() - t0, cached: true, cachedAt: cached.at });
      const slot = acquireRun(ip);
      if (!slot.ok) return send(res, 429, { ok: false, rateLimited: true, error: slot.message }, { 'retry-after': '60' });
      let a, memo;
      try {
        a = await analyzeToken(mint, { wallet });
        if (!a.ok) return send(res, 404, a);
        memo = await writeMemo(a);
      } finally { slot.done(); }
      const id = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
      reports.set(id, a); if (reports.size > 300) reports.delete(reports.keys().next().value);
      const { raw, ...pub } = a;
      const payload = { ...pub, reportId: id, memo };
      cacheSet(ckey, { pub: payload, at: new Date().toISOString() });
      return send(res, 200, { ...payload, tookMs: Date.now() - t0, cached: false });
    }
    const m = u.pathname.match(/^\/api\/raw\/([a-z0-9]+)\/(S\d+)$/);
    if (m) {
      const a = reports.get(m[1]);
      const src = a?.sources.find(s => s.id === m[2]);
      if (!src) return send(res, 404, { error: 'source not found (reports are kept in memory for the latest 50 runs)' });
      return send(res, 200, { source: src, response: a.raw[m[2]] ?? null });
    }
    // static
    if (u.pathname === '/favicon.ico') { res.writeHead(204, SEC_HEADERS); return res.end(); }
    if (u.pathname.startsWith('/api/')) return send(res, 404, { ok: false, error: 'Unknown endpoint' });
    let rel = decodeURIComponent(u.pathname); if (rel.includes('\0')) rel = '/';
    let p = path.join(PUB, rel === '/' ? 'index.html' : rel);
    if (!p.startsWith(PUB + path.sep) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) {
      if (path.basename(rel).includes('.')) return send(res, 404, { ok: false, error: 'Not found' });
      p = path.join(PUB, 'index.html');
    }
    res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream', 'cache-control': 'public, max-age=300', ...SEC_HEADERS });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(p).pipe(res);
  } catch (e) {
    console.error(scrub(e.stack || e.message));
    send(res, 500, { ok: false, error: PUBLIC_MODE ? 'Something went wrong fetching data. Please try again in a moment.' : scrub(e.message) });
  }
});

server.listen(config.port, () => {
  const i = cgInfo();
  console.log(`GameScope running on http://localhost:${config.port}`);
  console.log(`CoinGecko mode: ${i.mode} (${i.coinsBase} | onchain: ${i.onchainBase})${i.keyHeader ? ` via ${i.keyHeader}` : ''}`);
  console.log(`Solana RPC: ${rpcDisplayUrl()} · LLM: ${config.llm.key ? config.llm.model : 'off (template writer)'}`);
});
