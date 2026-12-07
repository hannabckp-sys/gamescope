// CoinGecko client with a per-request "source ledger" so every number in the memo
// can cite the exact API call it came from.
import fs from 'node:fs';
import path from 'node:path';
import { config, cgMode } from './config.js';

const CACHE_DIR = path.resolve('data-cache');
const memCache = new Map(); // url -> { at, data }
const MEM_TTL_MS = 90_000;

function bases() {
  const mode = cgMode();
  if (mode === 'pro') return { mode, coins: 'https://pro-api.coingecko.com/api/v3', onchain: 'https://pro-api.coingecko.com/api/v3/onchain', header: ['x-cg-pro-api-key', config.cgProKey] };
  if (mode === 'demo') return { mode, coins: 'https://api.coingecko.com/api/v3', onchain: 'https://api.coingecko.com/api/v3/onchain', header: ['x-cg-demo-api-key', config.cgDemoKey] };
  return { mode, coins: 'https://api.coingecko.com/api/v3', onchain: 'https://api.geckoterminal.com/api/v2', header: null };
}

export function cgInfo() {
  const b = bases();
  return { mode: b.mode, coinsBase: b.coins, onchainBase: b.onchain, keyHeader: b.header ? b.header[0] : null };
}

export class SourceLedger {
  constructor() { this.sources = []; this.raw = new Map(); }
  add({ label, url, data, ok = true, error = null, fetchedAt }) {
    const id = `S${this.sources.length + 1}`;
    this.sources.push({ id, label, url, ok, error, fetchedAt, provider: url.includes('geckoterminal') ? 'CoinGecko onchain (GeckoTerminal public API)' : url.includes('coingecko.com') ? 'CoinGecko API' : 'Solana RPC' });
    if (data !== undefined) this.raw.set(id, data);
    return id;
  }
}

async function httpJson(url, headers = {}, { retries = 2 } = {}) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'GameScope/0.1 (hackathon build)', ...headers } });
    if (res.status === 429 && attempt < retries) { await new Promise(r => setTimeout(r, 1500 * (attempt + 1))); continue; }
    const text = await res.text();
    let body; try { body = JSON.parse(text); } catch { body = { raw: text.slice(0, 300) }; }
    if (!res.ok) { const e = new Error(`HTTP ${res.status} for ${url}`); e.status = res.status; e.body = body; throw e; }
    return body;
  }
}

// kind: 'coins' or 'onchain'. pathQ starts with '/'. Returns { id, data } and records the call in the ledger.
export async function cg(ledger, kind, pathQ, label, { diskTtlMs = 0, optional = false, rawTransform = null } = {}) {
  const b = bases();
  const url = (kind === 'onchain' ? b.onchain : b.coins) + pathQ; // display URL: never contains the key
  const headers = b.header ? { [b.header[0]]: b.header[1] } : {};
  const fetchedAt = new Date().toISOString();
  try {
    const data = await cachedFetch(url, headers, diskTtlMs);
    const id = ledger ? ledger.add({ label, url, data: rawTransform ? rawTransform(data.value) : data.value, fetchedAt: data.at }) : null;
    return { id, data: data.value, url };
  } catch (e) {
    const id = ledger ? ledger.add({ label, url, ok: false, error: `${e.status || ''} ${e.message}`.trim(), fetchedAt }) : null;
    if (optional) return { id, data: null, url, error: e };
    throw e;
  }
}

async function cachedFetch(url, headers, diskTtlMs) {
  const m = memCache.get(url);
  if (m && Date.now() - m.at < MEM_TTL_MS) return { value: m.data, at: new Date(m.at).toISOString() };
  let file;
  if (diskTtlMs) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    file = path.join(CACHE_DIR, Buffer.from(url).toString('base64url').slice(0, 180) + '.json');
    if (fs.existsSync(file) && Date.now() - fs.statSync(file).mtimeMs < diskTtlMs) {
      const value = JSON.parse(fs.readFileSync(file, 'utf8'));
      return { value, at: fs.statSync(file).mtime.toISOString() };
    }
  }
  const value = await httpJson(url, headers);
  const at = Date.now();
  memCache.set(url, { at, data: value });
  if (file) fs.writeFileSync(file, JSON.stringify(value));
  return { value, at: new Date(at).toISOString() };
}
