// Recoge el historial on-chain (RPC pública de Solana) de cada token comprado por la estricta,
// desde su creación hasta la última compra simulada. Guarda por transacción solo lo que toca al token:
// [blockTime, slot, firmante, [[dueño, saldoAntes, saldoDespués], ...]]
// Uso: node collect.js <shard> <nShards>
const fs = require("fs"), zlib = require("zlib");
const RPC = process.env.RPC || "https://api.mainnet-beta.solana.com";
const CAP = +(process.env.TX_CAP || 9000), HEAD = 2500;
const { PublicKey } = require("@solana/web3.js");
const PUMP = new PublicKey("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P");
const WIN_S = 20 * 60, WIN_TX = +(process.env.WIN_TX || 150), CURVE_TX = +(process.env.CURVE_TX || 800);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let gap = +(process.env.GAP_MS || 600), last = 0;
async function rpc(method, params, tries = 0) {
  const wait = last + gap - Date.now(); if (wait > 0) await sleep(wait); last = Date.now();
  try {
    const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(40000) });
    if (r.status === 429 || r.status >= 500) throw new Error("http " + r.status);
    const j = await r.json(); if (j.error && j.error.code === -32015) { console.log("  versión no soportada"); return undefined; }
    if (j.error) throw new Error(JSON.stringify(j.error).slice(0, 200));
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
  const la = tx.meta.loadedAddresses || {}; const keys = [...tx.transaction.message.accountKeys.map(k => k.pubkey || k), ...(la.writable || []), ...(la.readonly || [])];
  const rows = [];
  for (const i of new Set([...pre.keys(), ...post.keys()])) {
    const a = pre.get(i), b = post.get(i);
    const owner = (b || a).owner; const x = a ? +a.uiTokenAmount.amount : 0, y = b ? +b.uiTokenAmount.amount : 0;
    if (x !== y || !a) rows.push([owner, x, y, keys[i]]);
  }
  return [tx.blockTime, tx.slot, keys[0], rows];
}
async function pageSigs(addr, before, minTime, maxPages) {
  const out = []; let pages = 0;
  while (pages < maxPages) {
    const p = { limit: 1000 }; if (before) p.before = before;
    const res = await rpc("getSignaturesForAddress", [addr, p]); pages++;
    if (!res || !res.length) break;
    for (const s of res) if (!s.err && s.blockTime) out.push([s.signature, s.blockTime, s.slot]);
    before = res[res.length - 1].signature;
    if (res.length < 1000 || (minTime && res[res.length - 1].blockTime < minTime)) break;
  }
  return out;
}
let slotRef = null;
async function sigAt(t) {
  // estima el slot de la hora t y coge una firma de ese bloque como ancla
  if (!slotRef) { const s = await rpc("getSlot", [{ commitment: "finalized" }]); const bt = await rpc("getBlockTime", [s]); slotRef = [s, bt]; }
  let slot = Math.round(slotRef[0] - (slotRef[1] - t) / 0.4);
  for (let k = 0; k < 14; k++) {
    const bt = await rpc("getBlockTime", [slot]);
    if (bt == null) { console.log("    bt null", slot); slot += (k % 2 ? 13 : -7); continue; }
    const d = t - bt; if (Math.abs(d) <= 20) break; slot += Math.round(d / 0.4);
  }
  { const bt = await rpc("getBlockTime", [slot]); console.log("    sigAt", t, "slot", slot, "bt", bt, "dif", bt == null ? null : bt - t); if (bt == null || Math.abs(bt - t) > 600) return null; }
  for (let k = 0; k < 10; k++, slot++) {
    const b = await rpc("getBlock", [slot, { transactionDetails: "signatures", rewards: false, maxSupportedTransactionVersion: 1 }]);
    if (b && b.signatures && b.signatures.length) return b.signatures[0];
  }
  return null;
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
    // 1) fase de la curva (pump.fun): firmas de la cuenta bonding-curve, que deja de moverse al graduarse
    const curve = PublicKey.findProgramAddressSync([Buffer.from("bonding-curve"), new PublicKey(mint).toBuffer()], PUMP)[0].toBase58();
    const L = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
    L("token", mint, "curva", curve);
    const curveSigs = await pageSigs(curve, null, null, 60);
    L("  firmas curva", curveSigs.length);
    // 2) ventana antes de cada compra: firmas del token desde un bloque justo después de T hacia atrás
    const win = [], winTotal = [];
    for (const T of byMint.get(mint)) {
      const anchor = await sigAt(T / 1000 + 30); L("  ancla", T, anchor ? anchor.slice(0, 8) : null);
      if (!anchor) continue;
      { const w = (await pageSigs(mint, anchor, T / 1000 - WIN_S, 10)).filter(x => x[1] <= T / 1000 && x[1] >= T / 1000 - WIN_S); const step = Math.max(1, w.length / WIN_TX); for (let q = 0; q < w.length && win.length < 1e6; q += step) win.push(w[Math.floor(q)]); winTotal.push(w.length); } L("  ventana", win.length);
    }
    const seen = new Set(); let sigs = [];
    for (const x of [...curveSigs, ...win]) if (!seen.has(x[0]) && x[1] <= tMax + 60) { seen.add(x[0]); sigs.push(x); }
    sigs.sort((a, b) => a[2] - b[2]);
    const total = sigs.length; let pick = sigs, partial = curveSigs.length > CURVE_TX;
    if (partial) { const cs = new Set(curveSigs.slice(-CURVE_TX / 2).concat(curveSigs.slice(0, CURVE_TX / 2)).map(x => x[0])); const ws = new Set(win.map(x => x[0])); pick = sigs.filter(x => cs.has(x[0]) || ws.has(x[0])); }
    const curveN = curveSigs.length, winN = win.length;
    const txs = []; let qi = 0;
    const worker = async () => { while (qi < pick.length) { const sig = pick[qi++][0];
      const tx = await rpc("getTransaction", [sig, { encoding: "json", maxSupportedTransactionVersion: 1, commitment: "finalized" }]);
      const c = compact(tx, mint); if (c) { txs.push(c); if (txs.length % 200 === 0) L("  tx", txs.length, "de", pick.length); } } };
    await Promise.all(Array.from({ length: +(process.env.CONC || 2) }, worker));
    txs.sort((a, b) => a[1] - b[1]);
    out[mint] = { mintAuthority: mi ? mi.mintAuthority : "?", freezeAuthority: mi ? mi.freezeAuthority : "?", supply: mi ? +mi.supply : null, totalSigs: total, fetched: pick.length, partial, curve, curveN, winN, winTotal, firstSig: sigs[0] ? sigs[0][0] : null, txs };
    console.log(new Date().toISOString(), mint, "curva", curveN, "ventana", winN, "firmas", total, "pedidas", pick.length, "ok", txs.length, partial ? "PARCIAL" : "", "min", ((Date.now() - t0) / 60000).toFixed(1));
    fs.writeFileSync(`${__dirname}/out-${String(shard).padStart(2, "0")}.json.gz`, zlib.gzipSync(JSON.stringify(out)));
  }
})();
