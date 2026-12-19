// Descarga de velas de 1 minuto de GeckoTerminal para el análisis nocturno (sin dependencias).
"use strict";
const fs = require("fs");
const zlib = require("zlib");
const GT = "https://api.geckoterminal.com/api/v2";
const sleep = ms => new Promise(r => setTimeout(r, ms));
let last = 0, reqs = 0, n429 = 0;
const SPACING = Number(process.env.GT_SPACING_MS || 2200);

async function get(url, tries = 4) {
  const wait = last + SPACING - Date.now();
  if (wait > 0) await sleep(wait);
  last = Date.now(); reqs++;
  let res;
  try { res = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(20000) }); }
  catch (e) { if (tries > 1) { await sleep(5000); return get(url, tries - 1); } throw e; }
  if (res.status === 429) { n429++; if (tries > 1) { await sleep(Number(process.env.GT_429_MS || 15000)); return get(url, tries - 1); } throw new Error("429"); }
  if (res.status === 404) return null;
  if (!res.ok) { if (tries > 1 && res.status >= 500) { await sleep(5000); return get(url, tries - 1); } throw new Error(`HTTP ${res.status}`); }
  return res.json();
}

async function discover() {
  const wave = Number(process.env.WAVE || 1);
  const known = JSON.parse(fs.readFileSync("analisis/known-pools.json", "utf8"));
  const pools = new Map(wave === 1 ? known.map(p => [p.pairAddress, { pairAddress: p.pairAddress, tokenAddress: p.tokenAddress, symbol: p.symbol, dexId: p.dexId, src: ["bot"] }]) : []);
  const skip = new Set();
  if (wave > 1) for (const f of fs.readdirSync("analisis").filter(f => /^pools(-w\d+)?\.json$/.test(f))) for (const p of JSON.parse(fs.readFileSync("analisis/" + f, "utf8"))) skip.add(p.pairAddress);
  const paths = [];
  if (wave > 1) {
    for (const d of ["5m", "6h"]) for (let pg = 1; pg <= 10; pg++) paths.push(`/networks/solana/trending_pools?duration=${d}&page=${pg}`);
    for (const d of ["1h", "24h"]) for (let pg = 6; pg <= 10; pg++) paths.push(`/networks/solana/trending_pools?duration=${d}&page=${pg}`);
    for (let pg = 1; pg <= 10; pg++) paths.push(`/networks/solana/new_pools?page=${pg}`);
    for (const dex of ["meteora", "meteora-damm-v2", "raydium-clmm", "raydium-launchlab"]) for (let pg = 1; pg <= 4; pg++) paths.push(`/networks/solana/dexes/${dex}/pools?page=${pg}&sort=h24_volume_usd_desc`);
    for (let pg = 4; pg <= 10; pg++) paths.push(`/networks/solana/dexes/raydium/pools?page=${pg}&sort=h24_volume_usd_desc`);
  } else {
  for (let pg = 1; pg <= 10; pg++) paths.push(`/networks/solana/dexes/pumpswap/pools?page=${pg}&sort=h24_volume_usd_desc`);
  for (let pg = 1; pg <= 10; pg++) paths.push(`/networks/solana/dexes/pumpswap/pools?page=${pg}&sort=h24_tx_count_desc`);
  for (const d of ["1h", "24h"]) for (let pg = 1; pg <= 5; pg++) paths.push(`/networks/solana/trending_pools?duration=${d}&page=${pg}`);
  for (let pg = 1; pg <= 3; pg++) paths.push(`/networks/solana/dexes/raydium/pools?page=${pg}&sort=h24_volume_usd_desc`);
  }
  const t0 = Date.now();
  const errs = [];
  for (const p of paths) {
    if (Date.now() - t0 > 12 * 60000) { errs.push("tiempo agotado"); break; }
    let j;
    console.log(`${p} · ${pools.size} pools · ${reqs} peticiones · ${n429} 429`);
    try { j = await get(GT + p, 2); } catch (e) { errs.push(`${p}: ${e.message}`); continue; }
    for (const d of j?.data || []) {
      const a = d.attributes || {};
      const base = (d.relationships?.base_token?.data?.id || "").replace(/^solana_/, "");
      if (!base.endsWith("pump")) continue;                      // solo tokens de pump.fun
      const dexId = d.relationships?.dex?.data?.id || null;
      if (dexId === "pump-fun") continue;                         // aún en la curva: no graduado
      if (!pools.has(a.address) && !skip.has(a.address)) pools.set(a.address, { pairAddress: a.address, tokenAddress: base, symbol: String(a.name || "").split(" / ")[0], dexId, createdAt: a.pool_created_at, src: [p.split("?")[0].split("/").slice(-2).join("/")] });
    }
  }
  const list = [...pools.values()];
  fs.writeFileSync(wave > 1 ? `analisis/pools-w${wave}.json` : "analisis/pools.json", JSON.stringify(list));
  console.log(`pools=${list.length} peticiones=${reqs} 429=${n429} errores=${errs.length}`);
  if (errs.length) console.log(errs.slice(0, 10).join("\n"));
}

async function shard(idx, of, days, budgetMin) {
  const t0 = Date.now();
  const wave = Number(process.env.WAVE || 1);
  const all = JSON.parse(fs.readFileSync(process.env.POOLS_FILE || (wave > 1 ? `analisis/pools-w${wave}.json` : "analisis/pools.json"), "utf8"));
  // Primero los del bot, luego el resto; reparto estable por posición
  all.sort((a, b) => (b.src.includes("bot") - a.src.includes("bot")) || (a.pairAddress < b.pairAddress ? -1 : 1));
  const mine = all.filter((_, i) => i % of === idx);
  const endSec = Math.floor(Date.now() / 60000) * 60;
  const startSec = endSec - days * 86400;
  const out = { shard: idx, of, from: startSec * 1000, to: endSec * 1000, pools: [], errors: [] };
  const save = () => {
    out.requests = reqs; out.http429 = n429; out.savedAt = new Date().toISOString();
    const dir = process.env.OUT_DIR || "analisis/data";
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(`${dir}/${process.env.OUT_DIR ? "" : wave > 1 ? `w${wave}-` : ""}shard-${String(idx).padStart(2, "0")}.json.gz`, zlib.gzipSync(JSON.stringify(out), { level: 9 }));
  };
  let meta = new Map();
  for (let i = 0; i < mine.length; i += 30) {
    try {
      const j = await get(`${GT}/networks/solana/pools/multi/${mine.slice(i, i + 30).map(p => p.pairAddress).join(",")}?include=base_token`);
      for (const d of j?.data || []) meta.set(d.attributes.address, d);
    } catch (e) { out.errors.push(`multi: ${e.message}`); }
  }
  for (const [k, p] of mine.entries()) {
    if ((Date.now() - t0) / 60000 > budgetMin) { out.stoppedEarly = `${k}/${mine.length}`; break; }
    const m = meta.get(p.pairAddress);
    const tokenAddress = p.tokenAddress || (m?.relationships?.base_token?.data?.id || "").replace(/^solana_/, "") || null;
    const rows = [];
    let before = endSec;
    while (before > startSec) {
      let j;
      try { j = await get(`${GT}/networks/solana/pools/${p.pairAddress}/ohlcv/minute?aggregate=1&limit=1000&before_timestamp=${before}&currency=usd&token=base`); }
      catch (e) { out.errors.push(`${p.pairAddress}: ${e.message}`); break; }
      const list = (j?.data?.attributes?.ohlcv_list || []).filter(r => Array.isArray(r) && r.length >= 5);
      if (!list.length) break;
      let oldest = before;
      for (const r of list) { const t = +r[0]; oldest = Math.min(oldest, t); if (t >= startSec && t < endSec) rows.push([t, +r[1], +r[2], +r[3], +r[4], +(r[5] || 0)]); }
      if (oldest >= before || list.length < 1000) break;
      before = oldest;
    }
    const uniq = [...new Map(rows.map(r => [r[0], r])).values()].sort((a, b) => a[0] - b[0]);
    const a = m?.attributes || {};
    out.pools.push({
      pairAddress: p.pairAddress, tokenAddress, symbol: p.symbol || String(a.name || "").split(" / ")[0], dexId: p.dexId || m?.relationships?.dex?.data?.id || null,
      createdAt: a.pool_created_at || p.createdAt || null, liquidityNowUsd: Number(a.reserve_in_usd) || null, fdvNow: Number(a.fdv_usd) || null,
      src: p.src, grp: p.grp || null, candles: uniq
    });
    console.log(`[${k + 1}/${mine.length}] ${p.pairAddress.slice(0, 8)} ${p.symbol || ""} ${uniq.length} velas · ${reqs} peticiones · ${((Date.now() - t0) / 60000).toFixed(1)} min`);
    if (k % 15 === 14) save();
  }
  save();
  console.log(`Fin shard ${idx}: ${out.pools.length} pools, ${reqs} peticiones, ${n429} 429, ${out.errors.length} errores`);
}

const [cmd, ...args] = process.argv.slice(2);
(cmd === "discover" ? discover() : shard(+args[0], +args[1], +args[2] || 90, +args[3] || 150)).catch(e => { console.error(e); process.exit(1); });
