// Prueba: ¿se pueden reconstruir los datos del filtro antiestafas desde GitHub Actions?
const MINT = "DTpb42Q9HCnYwWMm1eoEE2CV3BgMD5DpkkSjhWw6pump";
const RPCS = ["https://api.mainnet-beta.solana.com", "https://solana-rpc.publicnode.com"];
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function rpc(url, method, params) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(30000) });
  const t = await r.text(); return { status: r.status, t };
}
async function get(u) { try { const r = await fetch(u, { headers: { accept: "application/json", "user-agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(20000) }); const t = await r.text(); console.log("##", r.status, u, "\n", t.slice(0, 1500)); } catch (e) { console.log("##ERR", u, e.message); } }
(async () => {
  for (const u of RPCS) {
    console.log("==== RPC", u);
    let x = await rpc(u, "getAccountInfo", [MINT, { encoding: "jsonParsed" }]); console.log("mint", x.status, x.t.slice(0, 800));
    x = await rpc(u, "getTokenLargestAccounts", [MINT]); console.log("largest", x.status, x.t.slice(0, 500));
    // paginate signatures to the oldest
    let before = null, n = 0, oldest = null, pages = 0; const t0 = Date.now();
    while (pages < 40) {
      const p = { limit: 1000 }; if (before) p.before = before;
      x = await rpc(u, "getSignaturesForAddress", [MINT, p]); pages++;
      if (x.status !== 200) { console.log("sigs", x.status, x.t.slice(0, 300)); break; }
      const j = JSON.parse(x.t); if (!j.result) { console.log("sigs err", x.t.slice(0, 300)); break; }
      n += j.result.length; if (!j.result.length) break; oldest = j.result[j.result.length - 1]; before = oldest.signature;
      if (j.result.length < 1000) break; await sleep(300);
    }
    console.log("sigs total", n, "pages", pages, "ms", Date.now() - t0, "oldest", JSON.stringify(oldest));
    if (oldest) {
      x = await rpc(u, "getTransaction", [oldest.signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0 }]);
      console.log("oldestTx", x.status, x.t.length, x.t.slice(0, 2500));
    }
  }
  await get(`https://api.rugcheck.xyz/v1/tokens/${MINT}/report/summary`);
  await get(`https://api.rugcheck.xyz/v1/tokens/${MINT}/report`);
  await get(`https://frontend-api-v3.pump.fun/coins/${MINT}`);
  await get(`https://frontend-api-v3.pump.fun/trades/all/${MINT}?limit=200&offset=0&minimumSize=0`);
  await get(`https://api.geckoterminal.com/api/v2/networks/solana/pools/CHHqjAKpGkg8Qqe4GrXrfQWc2JZu7KJh11GrGAU4WYN6/trades`);
  await get(`https://api.geckoterminal.com/api/v2/networks/solana/tokens/${MINT}/info`);
})();
