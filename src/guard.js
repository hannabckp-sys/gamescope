// Public-deployment guards: per-IP + global limits, concurrency cap, result cache, secret scrubbing.
// All in memory (daily counters also persisted to data-cache/ so a restart can't reset the credit cap).
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

const num = (v, d) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : d);
export const LIMITS = {
  perIpPerMin: num(process.env.LIMIT_RUNS_PER_IP_PER_MIN, 10),
  perIpPerDay: num(process.env.LIMIT_RUNS_PER_IP_PER_DAY, 100),
  globalPerMin: num(process.env.LIMIT_RUNS_GLOBAL_PER_MIN, 30),
  globalPerDay: num(process.env.LIMIT_RUNS_GLOBAL_PER_DAY, 600), // uncached memo runs/day ≈ 11 CoinGecko calls each
  maxConcurrent: num(process.env.LIMIT_CONCURRENT_RUNS, 4),
  apiReqPerIpPerMin: num(process.env.LIMIT_API_REQ_PER_IP_PER_MIN, 120),
  cacheTtlMs: num(process.env.CACHE_TTL_MINUTES, 10) * 60_000,
};

const STATE_FILE = path.resolve('data-cache', 'guard-state.json');
const dayKey = () => new Date().toISOString().slice(0, 10); // UTC day
let day = { key: dayKey(), global: 0, ips: {} };
try { const s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); if (s.key === day.key) day = s; } catch {}
let dirty = false;
setInterval(() => { if (!dirty) return; try { fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true }); fs.writeFileSync(STATE_FILE, JSON.stringify(day)); dirty = false; } catch {} }, 15_000).unref();

const minute = new Map(); // key -> [timestamps]
function hit(key, limit, windowMs = 60_000) {
  const now = Date.now(); const arr = (minute.get(key) || []).filter(t => now - t < windowMs);
  if (arr.length >= limit) { minute.set(key, arr); return false; }
  arr.push(now); minute.set(key, arr); return true;
}
setInterval(() => { const now = Date.now(); for (const [k, v] of minute) { const a = v.filter(t => now - t < 60_000); a.length ? minute.set(k, a) : minute.delete(k); } }, 60_000).unref();

// Client IP: only trust proxy headers when the TCP peer is loopback (the Cloudflare tunnel connects from localhost).
export function clientIp(req) {
  const peer = req.socket.remoteAddress || '';
  const loop = peer === '127.0.0.1' || peer === '::1' || peer === '::ffff:127.0.0.1';
  if (loop) {
    // The tunnel (serveo/cloudflared) overwrites these headers with the real client address; we take the value
    // closest to us (x-real-ip, else the LAST x-forwarded-for hop) so client-supplied values cannot spoof it.
    const xff = String(req.headers['x-forwarded-for'] || '').split(',').map(x => x.trim()).filter(Boolean);
    const h = req.headers['x-real-ip'] || xff[xff.length - 1];
    if (h) return String(h).slice(0, 64);
  }
  return peer;
}

export function checkApiRate(ip) { return hit('api:' + ip, LIMITS.apiReqPerIpPerMin); }

let inflight = 0;
// Call before an UNCACHED memo run. Returns { ok:true, done() } or { ok:false, message }.
export function acquireRun(ip) {
  if (day.key !== dayKey()) day = { key: dayKey(), global: 0, ips: {} };
  const ipDay = day.ips[ip] || 0;
  if (ipDay >= LIMITS.perIpPerDay) return { ok: false, message: `Daily limit reached for your connection (${LIMITS.perIpPerDay} fresh memo runs/day). Cached tokens still load. Try again tomorrow (UTC).` };
  if (!hit('run:' + ip, LIMITS.perIpPerMin)) return { ok: false, message: `Slow down a little: max ${LIMITS.perIpPerMin} fresh memo runs per minute per visitor. Try again in a minute.` };
  if (day.global >= LIMITS.globalPerDay) return { ok: false, message: 'GameScope has reached its daily request budget for the shared CoinGecko API plan. Tokens already viewed recently still load from cache; fresh runs resume at 00:00 UTC. You can also run it yourself with your own key (see the GitHub README).' };
  if (!hit('run:*', LIMITS.globalPerMin)) return { ok: false, message: 'GameScope is busy right now. Please try again in a minute.' };
  if (inflight >= LIMITS.maxConcurrent) return { ok: false, message: 'GameScope is busy right now. Please try again in a few seconds.' };
  inflight++; day.global++; day.ips[ip] = ipDay + 1; dirty = true;
  let released = false;
  return { ok: true, done() { if (!released) { released = true; inflight--; } } };
}
export function guardStats() { return { day: day.key, runsToday: day.global, dailyCap: LIMITS.globalPerDay, inflight }; }

// Result cache (mint[+wallet] -> payload) with TTL; also bounded.
const cache = new Map();
export const cacheGet = (k) => { const e = cache.get(k); if (e && Date.now() - e.at < LIMITS.cacheTtlMs) return e.v; cache.delete(k); return null; };
export const cacheSet = (k, v) => { cache.set(k, { at: Date.now(), v }); if (cache.size > 300) cache.delete(cache.keys().next().value); };

// Never let a secret leave the process, whatever an upstream error says.
const secrets = () => [config.cgProKey, config.cgDemoKey, config.llm.key].filter(s => s && s.length > 6);
export function scrub(text) { let t = String(text ?? ''); for (const s of secrets()) t = t.split(s).join('[redacted]'); return t.replace(/CG-[A-Za-z0-9]{8,}/g, '[redacted]'); }
export function scrubDeep(obj) { return JSON.parse(scrub(JSON.stringify(obj))); }
