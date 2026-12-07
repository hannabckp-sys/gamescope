// GameScope server: serves the UI and a small JSON API. The CoinGecko key never leaves this process.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './src/config.js';
import { cgInfo, SourceLedger } from './src/coingecko.js';
import { analyzeToken, solanaGamingUniverse } from './src/analyze.js';
import { writeMemo } from './src/memo.js';
import { isValidAddress, rpcDisplayUrl } from './src/solana.js';

const PUB = path.resolve('public');
const reports = new Map(); // id -> analysis (for /api/raw source viewer)
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

const send = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(obj)); };

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  try {
    if (u.pathname === '/api/status') {
      return send(res, 200, { coingecko: cgInfo(), rpc: rpcDisplayUrl(), llm: config.llm.key ? { enabled: true, model: config.llm.model, baseUrl: config.llm.baseUrl } : { enabled: false } });
    }
    if (u.pathname === '/api/tokens') {
      const uni = await solanaGamingUniverse(new SourceLedger());
      return send(res, 200, { tokens: uni.coins, source: 'CoinGecko /coins/markets?category=gaming ∩ /coins/list?include_platform=true (Solana mints)' });
    }
    if (u.pathname === '/api/analyze') {
      const mint = (u.searchParams.get('mint') || '').trim();
      const wallet = (u.searchParams.get('wallet') || '').trim() || undefined;
      if (!isValidAddress(mint)) return send(res, 400, { ok: false, error: 'That does not look like a Solana mint address.' });
      if (wallet && !isValidAddress(wallet)) return send(res, 400, { ok: false, error: 'Invalid wallet address.' });
      const t0 = Date.now();
      const a = await analyzeToken(mint, { wallet });
      if (!a.ok) return send(res, 404, a);
      const memo = await writeMemo(a);
      const id = Math.random().toString(36).slice(2, 10);
      reports.set(id, a); if (reports.size > 50) reports.delete(reports.keys().next().value);
      const { raw, ...pub } = a;
      return send(res, 200, { ...pub, reportId: id, memo, tookMs: Date.now() - t0 });
    }
    const m = u.pathname.match(/^\/api\/raw\/([a-z0-9]+)\/(S\d+)$/);
    if (m) {
      const a = reports.get(m[1]);
      const src = a?.sources.find(s => s.id === m[2]);
      if (!src) return send(res, 404, { error: 'source not found (reports are kept in memory for the latest 50 runs)' });
      return send(res, 200, { source: src, response: a.raw[m[2]] ?? null });
    }
    // static
    let p = path.join(PUB, u.pathname === '/' ? 'index.html' : u.pathname);
    if (!p.startsWith(PUB) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(PUB, 'index.html');
    res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' });
    fs.createReadStream(p).pipe(res);
  } catch (e) {
    console.error(e);
    send(res, 500, { ok: false, error: e.message });
  }
});

server.listen(config.port, () => {
  const i = cgInfo();
  console.log(`GameScope running on http://localhost:${config.port}`);
  console.log(`CoinGecko mode: ${i.mode} (${i.coinsBase} | onchain: ${i.onchainBase})${i.keyHeader ? ` via ${i.keyHeader}` : ''}`);
  console.log(`Solana RPC: ${rpcDisplayUrl()} · LLM: ${config.llm.key ? config.llm.model : 'off (template writer)'}`);
});
