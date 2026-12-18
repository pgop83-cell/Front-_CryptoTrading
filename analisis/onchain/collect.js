// Recoge el historial on-chain (RPC pública de Solana) de cada token comprado por la estricta,
// desde su creación hasta la última compra simulada. Guarda por transacción solo lo que toca al token:
// [blockTime, slot, firmante, [[dueño, saldoAntes, saldoDespués], ...]]
// Uso: node collect.js <shard> <nShards>
const fs = require("fs"), zlib = require("zlib");
const RPC = process.env.RPC || "https://api.mainnet-beta.solana.com";
const CAP = +(process.env.TX_CAP || 9000), HEAD = 2500;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let gap = +(process.env.GAP_MS || 260), last = 0;
async function rpc(method, params, tries = 0) {
  const wait = last + gap - Date.now(); if (wait > 0) await sleep(wait); last = Date.now();
  try {
    const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(40000) });
    if (r.status === 429 || r.status >= 500) throw new Error("http " + r.status);
    const j = await r.json(); if (j.error) throw new Error(JSON.stringify(j.error).slice(0, 200));
    return j.result;
  } catch (e) {
    if (tries >= 2) console.log("  reintento", method, tries, e.message);
    if (tries >= 8) { console.log("FALLO", method, e.message); return undefined; }
    await sleep(1500 * (tries + 1)); return rpc(method, params, tries + 1);
  }
}
function compact(tx, mint) {
  if (!tx || !tx.meta || tx.meta.err) return null;
  const pre = new Map(), post = new Map();
  for (const b of tx.meta.preTokenBalances || []) if (b.mint === mint) pre.set(b.accountIndex, b);
  for (const b of tx.meta.postTokenBalances || []) if (b.mint === mint) post.set(b.accountIndex, b);
  const keys = tx.transaction.message.accountKeys.map(k => k.pubkey || k);
  const rows = [];
  for (const i of new Set([...pre.keys(), ...post.keys()])) {
    const a = pre.get(i), b = post.get(i);
    const owner = (b || a).owner; const x = a ? +a.uiTokenAmount.amount : 0, y = b ? +b.uiTokenAmount.amount : 0;
    if (x !== y || !a) rows.push([owner, x, y, keys[i]]);
  }
  return [tx.blockTime, tx.slot, keys[0], rows];
}
(async () => {
  const [shard, n] = process.argv.slice(2).map(Number);
  const entries = JSON.parse(fs.readFileSync(__dirname + "/entries.json"));
  const byMint = new Map(); for (const e of entries) { if (!byMint.has(e.mint)) byMint.set(e.mint, []); byMint.get(e.mint).push(e.T); }
  const mints = [...byMint.keys()].sort().filter((_, i) => i % n === shard);
  const out = {}; const t0 = Date.now();
  for (const mint of mints) {
    const tMax = Math.max(...byMint.get(mint)) / 1000;
    const info = await rpc("getAccountInfo", [mint, { encoding: "jsonParsed" }]);
    const mi = info && info.value && info.value.data && info.value.data.parsed ? info.value.data.parsed.info : null;
    // firmas hasta la creación
    let before = null, sigs = [], pages = 0;
    while (pages < 400) {
      const p = { limit: 1000 }; if (before) p.before = before;
      const res = await rpc("getSignaturesForAddress", [mint, p]); pages++;
      if (!res || !res.length) break;
      for (const s of res) if (!s.err && s.blockTime && s.blockTime <= tMax + 60) sigs.push([s.signature, s.blockTime, s.slot]);
      before = res[res.length - 1].signature; if (pages % 10 === 0) console.log("  páginas", pages, "firmas útiles", sigs.length, new Date(res[res.length-1].blockTime*1000).toISOString()); if (res.length < 1000) break;
    }
    sigs.reverse();   // de la más antigua a la más nueva
    const total = sigs.length; let pick = sigs, partial = false;
    if (total > CAP) {
      partial = true; const keep = new Set();
      sigs.slice(0, HEAD).forEach(s => keep.add(s[0]));
      for (const T of byMint.get(mint)) { const tt = T / 1000; sigs.filter(s => s[1] <= tt && s[1] > tt - 3600).slice(-Math.floor((CAP - HEAD) / byMint.get(mint).length)).forEach(s => keep.add(s[0])); }
      pick = sigs.filter(s => keep.has(s[0]));
    }
    const txs = [];
    for (const [sig] of pick) {
      const tx = await rpc("getTransaction", [sig, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "finalized" }]);
      const c = compact(tx, mint); if (c) txs.push(c); if (txs.length % 250 === 0) console.log("  tx", txs.length, "de", pick.length);
    }
    out[mint] = { mintAuthority: mi ? mi.mintAuthority : "?", freezeAuthority: mi ? mi.freezeAuthority : "?", supply: mi ? +mi.supply : null, totalSigs: total, fetched: pick.length, partial, firstSig: sigs[0] ? sigs[0][0] : null, txs };
    console.log(new Date().toISOString(), mint, "firmas", total, "pedidas", pick.length, "ok", txs.length, partial ? "PARCIAL" : "", "min", ((Date.now() - t0) / 60000).toFixed(1));
    fs.writeFileSync(`${__dirname}/out-${String(shard).padStart(2, "0")}.json.gz`, zlib.gzipSync(JSON.stringify(out)));
  }
})();
