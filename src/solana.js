// Direct Solana RPC reads, used to cross-check CoinGecko data and to read a wallet's position.
// Only non-indexed RPC methods are required, so it works on free public RPCs.
import { PublicKey } from '@solana/web3.js';
import { config } from './config.js';

const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PcnBZvDtSiWc3B';
const ATA_PROGRAM = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';

let rpcId = 0;
export async function rpc(method, params) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(config.rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }) });
    const body = await res.json().catch(() => ({}));
    if ((res.status === 429 || body?.error?.code === 429) && attempt < 2) { await new Promise(r => setTimeout(r, 1200 * (attempt + 1))); continue; }
    if (body.error) { const e = new Error(`RPC ${method}: ${body.error.message}`); e.rpc = body.error; throw e; }
    return body.result;
  }
}

export function isValidAddress(a) {
  try { if (typeof a !== 'string' || a.length < 32 || a.length > 44) return false; new PublicKey(a); return true; } catch { return false; }
}

export function rpcDisplayUrl() {
  // Hide anything that looks like an API key in a custom RPC URL (e.g. ?api-key=...)
  try { const u = new URL(config.rpcUrl); u.search = u.search ? '?<redacted>' : ''; return u.toString().replace(/\/[0-9a-f-]{20,}$/i, '/<redacted>'); } catch { return 'custom RPC'; }
}

// Mint account: authorities, supply, decimals, owning program (SPL Token vs Token-2022)
export async function readMint(mint) {
  const r = await rpc('getAccountInfo', [mint, { encoding: 'jsonParsed', commitment: 'confirmed' }]);
  const v = r?.value;
  if (!v) return { exists: false, slot: r?.context?.slot };
  const info = v.data?.parsed?.info || {};
  return {
    exists: true,
    slot: r.context.slot,
    program: v.owner,
    programName: v.owner === TOKEN_PROGRAM ? 'SPL Token' : v.owner === TOKEN_2022_PROGRAM ? 'Token-2022' : v.owner,
    type: v.data?.parsed?.type,
    decimals: info.decimals,
    supplyRaw: info.supply,
    supply: info.supply != null ? Number(BigInt(info.supply)) / 10 ** info.decimals : null,
    mintAuthority: info.mintAuthority ?? null,
    freezeAuthority: info.freezeAuthority ?? null,
    extensions: (info.extensions || []).map(x => x.extension),
  };
}

// Wallet position for one mint. Uses getTokenAccountsByOwner when the RPC allows it (full picture),
// otherwise derives the wallet's Associated Token Account and reads it directly (non-indexed).
export async function readWalletPosition(owner, mint, tokenProgram) {
  const ownerPk = new PublicKey(owner);
  const sol = await rpc('getBalance', [owner, { commitment: 'confirmed' }]);
  const out = { owner, solBalance: sol.value / 1e9, slot: sol.context.slot, method: null, accounts: [], amount: 0 };
  try {
    const r = await rpc('getTokenAccountsByOwner', [owner, { mint }, { encoding: 'jsonParsed', commitment: 'confirmed' }]);
    out.method = 'getTokenAccountsByOwner';
    for (const a of r.value) {
      const t = a.account.data.parsed.info.tokenAmount;
      out.accounts.push({ address: a.pubkey, amount: Number(t.uiAmountString) });
      out.amount += Number(t.uiAmountString);
    }
    return out;
  } catch (e) {
    // Public RPCs often block indexed methods; fall back to the ATA.
  }
  const programPk = new PublicKey(tokenProgram || TOKEN_PROGRAM);
  const [ata] = PublicKey.findProgramAddressSync([ownerPk.toBuffer(), programPk.toBuffer(), new PublicKey(mint).toBuffer()], new PublicKey(ATA_PROGRAM));
  out.method = 'associated-token-account (getAccountInfo)';
  const r = await rpc('getAccountInfo', [ata.toBase58(), { encoding: 'jsonParsed', commitment: 'confirmed' }]);
  const t = r?.value?.data?.parsed?.info?.tokenAmount;
  if (t) { out.accounts.push({ address: ata.toBase58(), amount: Number(t.uiAmountString) }); out.amount = Number(t.uiAmountString); }
  else out.accounts.push({ address: ata.toBase58(), amount: 0, note: 'no associated token account' });
  return out;
}

// Largest token accounts, only if the RPC supports it (indexed). Used as a holder fallback.
export async function largestAccounts(mint) {
  try { const r = await rpc('getTokenLargestAccounts', [mint, { commitment: 'confirmed' }]); return r.value; } catch { return null; }
}
