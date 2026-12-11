// GameScope UI. Talks only to our own server; the CoinGecko key never reaches the browser.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const short = (a) => (a ? a.slice(0, 4) + '…' + a.slice(-4) : '');
const usd = (n) => (n == null ? 'n/a' : n >= 1e9 ? '$' + (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? '$' + (n / 1e6).toFixed(2) + 'M' : n >= 1e3 ? '$' + (n / 1e3).toFixed(1) + 'K' : '$' + Number(n).toFixed(2));
const pct = (n) => (n == null ? 'n/a' : (n > 0 ? '+' : '') + Number(n).toFixed(1) + '%');
const price = (n) => { if (n == null) return 'n/a'; if (n >= 1) return '$' + n.toFixed(4); const s = n.toFixed(12).replace(/0+$/, ''); const m = s.match(/^0\.(0*)(\d{1,4})/); return m ? '$0.' + m[1] + m[2] : '$' + s; };
let report = null;

// ---------- status + picker ----------
fetch('/api/status').then(r => r.json()).then(s => {
  const mode = { pro: 'CoinGecko Pro (Analyst key)', demo: 'CoinGecko Demo key', public: 'CoinGecko public / keyless dev mode' }[s.coingecko.mode];
  $('status').innerHTML = `<b>${esc(mode)}</b> · RPC ${esc(s.rpc)} · memo writer: <b>${s.llm.enabled ? esc(s.llm.model) : 'template'}</b>`;
  if (s.public) { const n = document.createElement('p'); n.className = 'attr small'; n.innerHTML = `Shared public demo on a rate-limited CoinGecko plan: up to ${s.limits.runsPerMinutePerVisitor} fresh runs/min per visitor; results are cached for ${s.limits.cacheMinutes} minutes. Want unlimited? Run it with your own key: <a href="https://github.com/hannabckp-sys/gamescope" target="_blank" rel="noopener">GitHub</a>.`; document.querySelector('.controls').appendChild(n); }
});
fetch('/api/tokens').then(r => r.json()).then(d => {
  const opts = (d.tokens || []).map(t => `<option value="${esc(t.mint)}">${esc(t.symbol)} · ${esc(t.name)} · mcap ${usd(t.marketCap)}</option>`).join('');
  $('picker').innerHTML = `<option value="">${d.tokens?.length || 0} Solana gaming tokens (CoinGecko)</option>` + opts;
}).catch(() => { $('picker').innerHTML = '<option value="">Could not load list</option>'; });
$('picker').onchange = () => { if ($('picker').value) $('mint').value = $('picker').value; };

// ---------- Phantom wallet connect (read-only: we only read the public key) ----------
const provider = () => window.phantom?.solana || (window.solana?.isPhantom ? window.solana : null);
$('connect').onclick = async () => {
  const p = provider();
  if (!p) { window.open('https://phantom.com/', '_blank'); alert('Phantom wallet not detected in this browser. You can also paste any wallet address.'); return; }
  try {
    const r = await p.connect();
    $('wallet').value = r.publicKey.toString();
    $('connect').textContent = 'Connected ' + short($('wallet').value);
    p.on?.('accountChanged', (pk) => { if (pk) { $('wallet').value = pk.toString(); $('connect').textContent = 'Connected ' + short(pk.toString()); } });
  } catch (e) { alert('Wallet connection cancelled.'); }
};

// ---------- run ----------
const STEPS = ['Token data (price, FDV, liquidity)', 'Token info (GT score, authorities, holders)', 'Pools', 'Recent trades', '30-day OHLCV', 'Top holders (Analyst plan)', 'Solana RPC: mint account cross-check', 'Coin profile + categories', 'Gaming category + Solana peers', 'Wallet exposure (if provided)', 'Writing cited memo'];
$('go').onclick = run;
$('mint').addEventListener('keydown', (e) => e.key === 'Enter' && run());
async function run() {
  const mint = $('mint').value.trim(); const wallet = $('wallet').value.trim();
  if (!mint) { $('mint').focus(); return; }
  $('go').disabled = true; $('result').classList.add('hidden');
  const pr = $('progress'); pr.classList.remove('hidden');
  pr.innerHTML = `<b>Agent is researching ${esc(short(mint))}…</b><ul>${STEPS.map((s, i) => `<li id="st${i}">${esc(s)}</li>`).join('')}</ul>`;
  let i = 0; const tick = setInterval(() => { const el = $('st' + i); if (el) el.innerHTML += ' <span class="ok">✓</span>'; i++; }, 550);
  try {
    const q = new URLSearchParams({ mint }); if (wallet) q.set('wallet', wallet);
    const r = await fetch('/api/analyze?' + q); const d = await r.json();
    clearInterval(tick);
    if (!d.ok) { pr.innerHTML = `<span class="err">${esc(d.error || 'Failed')}</span>`; return; }
    pr.classList.add('hidden'); report = d; render(d);
    history.replaceState(null, '', '?' + q);
  } catch (e) { clearInterval(tick); pr.innerHTML = `<span class="err">${esc(e.message)}</span>`; }
  finally { $('go').disabled = false; }
}

function cite(text) { return text.replace(/\[(S\d+)\]/g, (_, id) => `<a class="cite" href="#src-${id}" title="Source ${id}">[${id}]</a>`); }
function md(s) {
  const out = []; let list = false;
  for (const raw of s.split(/\n+/)) {
    const line = raw.trim(); if (!line) continue;
    let h = esc(line).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|\s)_(.+?)_(\s|$)/g, '$1<i class="muted">$2</i>$3');
    h = cite(h);
    if (line.startsWith('- ')) { if (!list) { out.push('<ul>'); list = true; } out.push('<li>' + h.slice(2) + '</li>'); continue; }
    if (list) { out.push('</ul>'); list = false; }
    if (line.startsWith('## ')) out.push('<h2>' + h.slice(3) + '</h2>'); else out.push('<p>' + h + '</p>');
  }
  if (list) out.push('</ul>');
  return out.join('');
}

function render(d) {
  $('result').classList.remove('hidden');
  const t = d.token, f = d.facts;
  $('tokenhead').innerHTML = `${t.image ? `<img src="${esc(t.image)}" alt="">` : ''}<div><div><b>${esc(t.name)}</b> <span class="muted">${esc(t.symbol)}</span>${t.coingeckoId ? `<a class="pill" href="https://www.coingecko.com/en/coins/${esc(t.coingeckoId)}" target="_blank" rel="noopener">CoinGecko: ${esc(t.coingeckoId)}</a>` : '<span class="pill">not listed on CoinGecko coins (onchain only)</span>'}<span class="pill">${d.sources.length} API calls · ${d.cached ? 'served from cache (' + new Date(d.cachedAt).toLocaleTimeString() + ')' : (d.tookMs / 1000).toFixed(1) + 's'}</span></div><div class="mint">${esc(t.mint)}</div></div>`;
  $('memoMeta').textContent = `Memo writer: ${d.memo.writer}${d.memo.note ? ' — ' + d.memo.note : ''}`;
  $('memo').innerHTML = md(d.memo.memo);
  // chart
  chart(d.ohlcv); const ohSrc = f.ohlcvDays?.src; $('chartSrc').innerHTML = ohSrc ? cite(`[${ohSrc}]`) : '';
  // chain
  const c = d.chain;
  $('chain').innerHTML = c ? `<div class="kv"><div>Program</div><div>${esc(c.programName)}</div><div>Mint authority</div><div>${c.mintAuthority ? `<span class="err">${esc(short(c.mintAuthority))} (active)</span>` : '<span class="ok">revoked</span>'}</div><div>Freeze authority</div><div>${c.freezeAuthority ? `<span class="err">${esc(short(c.freezeAuthority))} (set)</span>` : '<span class="ok">none</span>'}</div><div>Supply</div><div>${Number(c.supply).toLocaleString()}</div><div>CoinGecko says</div><div>mint: ${esc(f.cgMintAuth?.value ?? 'n/a')}, freeze: ${esc(f.cgFreezeAuth?.value ?? 'n/a')} ${f.cgMintAuth ? cite(`[${f.cgMintAuth.src}]`) : ''}</div><div>Slot</div><div>${c.slot} ${cite(`[${c.src}]`)}</div></div>` : '<span class="muted">RPC read failed</span>';
  // wallet
  if (d.position) {
    $('walletCard').classList.remove('hidden'); const p = d.position;
    $('walletBox').innerHTML = `<div class="kv"><div>Wallet</div><div>${esc(short(p.owner))}</div><div>Balance</div><div>${p.amount.toLocaleString()} ${esc(t.symbol)}</div><div>Value</div><div>${usd(p.usd)}</div><div>SOL</div><div>${p.solBalance.toFixed(4)}</div>${f.walletVsPool ? `<div>vs deepest pool</div><div>${esc(f.walletVsPool.display)}</div>` : ''}${f.walletSupplyPct ? `<div>of supply</div><div>${esc(f.walletSupplyPct.display)}</div>` : ''}<div>Method</div><div class="small">${esc(p.method)} ${cite(`[${p.src}]`)}</div></div><p class="attr">Price: <span class="cg">Data by <a href="https://www.coingecko.com/en/api?utm_source=gamescope&utm_medium=referral" target="_blank" rel="noopener">CoinGecko API</a></span> · balances read from Solana</p>`;
  } else $('walletCard').classList.add('hidden');
  // pools
  $('pools').innerHTML = d.pools.length ? `<table><tr><th>Pool</th><th>DEX</th><th class="r">Liquidity</th><th class="r">24h vol</th><th class="r">Created</th></tr>${d.pools.map(p => `<tr><td><a href="https://www.geckoterminal.com/solana/pools/${esc(p.address)}" target="_blank" rel="noopener">${esc(p.name)}</a></td><td>${esc(p.dex)}</td><td class="r">${usd(p.reserve)}</td><td class="r">${usd(p.vol24)}</td><td class="r">${esc((p.createdAt || '').slice(0, 10))}</td></tr>`).join('')}</table>${cite(` [${f.poolCount?.src}]`)}` : '<span class="muted">No pools</span>';
  // peers
  const pe = d.peers;
  $('peers').innerHTML = pe ? `<p class="small muted">${esc(t.symbol)} is ${esc(f.peerPos?.display)} by market cap among Solana gaming tokens ${cite(`[${pe.src}]`)}</p><table><tr><th>Token</th><th class="r">Mcap</th><th class="r">24h vol</th><th class="r">7d</th></tr>${pe.self ? `<tr style="background:#16301f"><td><b>${esc(pe.self.symbol)}</b> (this)</td><td class="r">${usd(pe.self.marketCap)}</td><td class="r">${usd(pe.self.volume24h)}</td><td class="r">${pct(pe.self.change7d)}</td></tr>` : ''}${pe.nearest.map(x => `<tr><td><a href="#" data-mint="${esc(x.mint)}">${esc(x.symbol)}</a> <span class="muted small">${esc(x.name)}</span></td><td class="r">${usd(x.marketCap)}</td><td class="r">${usd(x.volume24h)}</td><td class="r">${pct(x.change7d)}</td></tr>`).join('')}</table>` : '<span class="muted">Peer data unavailable</span>';
  $('peers').querySelectorAll('a[data-mint]').forEach(a => a.onclick = (e) => { e.preventDefault(); $('mint').value = a.dataset.mint; run(); });
  // trades
  $('trades').innerHTML = d.trades.length ? `<table><tr><th>Time (local)</th><th>Side</th><th class="r">USD</th><th>Wallet</th></tr>${d.trades.map(x => `<tr><td>${new Date(x.at).toLocaleTimeString()}</td><td class="${x.kind}">${esc(x.kind)}</td><td class="r">${usd(x.usd)}</td><td><a href="https://solscan.io/tx/${esc(x.tx)}" target="_blank" rel="noopener">${esc(short(x.from))}</a></td></tr>`).join('')}</table>${cite(` [${f.tradesN?.src}]`)}` : '<span class="muted">No trades returned</span>';
  // holders
  $('holders').innerHTML = d.topHolders ? `<table><tr><th>#</th><th>Address</th><th class="r">Share</th><th class="r">Value</th></tr>${d.topHolders.map((h, i) => `<tr><td>${i + 1}</td><td><a href="https://solscan.io/account/${esc(h.address)}" target="_blank" rel="noopener">${esc(short(h.address))}</a>${h.label ? ` <span class="pill" title="CoinGecko holder label">${esc(h.label)}</span>` : ''}</td><td class="r">${h.pct?.toFixed(2)}%</td><td class="r">${usd(h.usd)}</td></tr>`).join('')}</table>${cite(` [${f.topHolder1?.src}]`)}`
    : `<p class="small">${f.holders ? `${esc(f.holders.display)} holders; top 10 hold ${esc(f.top10?.display)} ${cite(`[${f.holders.src}]`)}.` : ''}</p><p class="small muted">${d.mode === 'pro' ? 'CoinGecko returned no top-holder list for this token (shown as missing, not zero).' : 'The per-wallet top-holders list (<code>/onchain/networks/solana/tokens/{address}/top_holders</code>) needs a CoinGecko Analyst/Pro key.'}</p>`;
  // sources
  $('sources').innerHTML = d.sources.map(s => `<li id="src-${s.id}"><b>${s.id}</b> · ${esc(s.label)} <span class="muted small">(${esc(s.provider)}, ${new Date(s.fetchedAt).toLocaleString()})</span>${s.ok ? '' : ` <span class="err">failed: ${esc(s.error)}</span>`}<br><code>${esc(s.url)}</code> ${s.ok ? `<a href="#" data-raw="${s.id}">raw</a>` : ''}</li>`).join('');
  $('sources').querySelectorAll('a[data-raw]').forEach(a => a.onclick = async (e) => {
    e.preventDefault(); const id = a.dataset.raw;
    const r = await fetch(`/api/raw/${d.reportId}/${id}`).then(r => r.json());
    $('rawTitle').textContent = `${id} · ${r.source?.label || ''}`;
    const txt = JSON.stringify(r.response, null, 2);
    $('rawBody').textContent = txt.length > 60000 ? txt.slice(0, 60000) + '\n… (truncated for display)' : txt;
    $('rawDlg').showModal();
  });
}

function chart(rows) {
  if (!rows || rows.length < 2) { $('chart').innerHTML = '<span class="muted small">No OHLCV data</span>'; return; }
  const W = 360, H = 140, P = 24;
  const lo = Math.min(...rows.map(r => r.l)), hi = Math.max(...rows.map(r => r.h));
  const x = (i) => P + (i / (rows.length - 1)) * (W - 2 * P), y = (v) => H - P - ((v - lo) / (hi - lo || 1)) * (H - 2 * P);
  const path = rows.map((r, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(r.c).toFixed(1)}`).join(' ');
  const up = rows.at(-1).c >= rows[0].o;
  $('chart').innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%"><path d="${path}" fill="none" stroke="${up ? '#14f195' : '#ff5c6c'}" stroke-width="2"/><text x="${P}" y="12">${price(hi)}</text><text x="${P}" y="${H - 6}">${price(lo)}</text><text x="${W - P}" y="${H - 6}" text-anchor="end">${new Date(rows.at(-1).t).toLocaleDateString()}</text></svg>`;
}

// deep link ?mint=...&wallet=...
const qs = new URLSearchParams(location.search);
if (qs.get('mint')) { $('mint').value = qs.get('mint'); if (qs.get('wallet')) $('wallet').value = qs.get('wallet'); run(); }
