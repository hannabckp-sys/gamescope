export function fmtUsd(n) {
  if (n == null || !isFinite(n)) return 'n/a';
  const a = Math.abs(n);
  if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (a >= 1e6) return '$' + (n / 1e6).toFixed(2) + 'M';
  if (a >= 1e4) return '$' + (n / 1e3).toFixed(1) + 'K';
  if (a >= 1) return '$' + n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (a === 0) return '$0';
  return '$' + Number(n.toPrecision(4)).toString().replace(/e-(\d+)/, (m) => m) ;
}
export function fmtPrice(n) {
  if (n == null || !isFinite(n)) return 'n/a';
  if (Math.abs(n) >= 1) return '$' + n.toLocaleString('en-US', { maximumFractionDigits: 4 });
  // avoid scientific notation for tiny prices
  const s = n.toFixed(12).replace(/0+$/, '');
  const m = s.match(/^0\.(0*)(\d{1,4})/);
  return m ? '$0.' + m[1] + m[2] : '$' + s;
}
export function fmtPct(n, digits = 1) {
  if (n == null || !isFinite(n)) return 'n/a';
  return (n > 0 ? '+' : '') + n.toFixed(digits) + '%';
}
export function fmtSharePct(n, digits = 1) {
  if (n == null || !isFinite(n)) return 'n/a';
  if (n > 0 && n < 0.01) return '<0.01%';
  return n.toFixed(n < 1 ? 2 : digits) + '%';
}
export function fmtNum(n, digits = 0) {
  if (n == null || !isFinite(n)) return 'n/a';
  const a = Math.abs(n);
  if (a >= 1e9) return (n / 1e9).toFixed(2) + 'B';
  if (a >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  return n.toLocaleString('en-US', { maximumFractionDigits: digits });
}
export const num = (x) => (x == null || x === '' ? null : Number(x));
export const median = (arr) => { const a = arr.filter(x => x != null && isFinite(x)).sort((x, y) => x - y); if (!a.length) return null; const m = Math.floor(a.length / 2); return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
export const short = (a) => (a ? a.slice(0, 4) + '…' + a.slice(-4) : a);
