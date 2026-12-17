// Prueba de fuentes para el universo histórico de tokens graduados
const urls = [
  "https://frontend-api-v3.pump.fun/coins?offset=0&limit=50&sort=last_trade_timestamp&order=DESC&includeNsfw=true&complete=true",
  "https://frontend-api-v3.pump.fun/coins?offset=2000&limit=50&sort=created_timestamp&order=DESC&includeNsfw=true&complete=true",
  "https://frontend-api-v3.pump.fun/coins/graduated?offset=0&limit=50",
  "https://advanced-api-v2.pump.fun/coins/graduated",
  "https://api.geckoterminal.com/api/v2/networks/solana/pools/A6KHMiFzn9AM7VKBtVP4fZNY9bCo2jP63R9dphaW1vrq/ohlcv/minute?aggregate=1&limit=1000&before_timestamp=1761700000",
  "https://api.geckoterminal.com/api/v2/networks/solana/pools/A6KHMiFzn9AM7VKBtVP4fZNY9bCo2jP63R9dphaW1vrq/ohlcv/minute?aggregate=5&limit=1000&before_timestamp=1761700000",
  "https://api.geckoterminal.com/api/v2/networks/solana/pools/A6KHMiFzn9AM7VKBtVP4fZNY9bCo2jP63R9dphaW1vrq/ohlcv/hour?aggregate=1&limit=1000&before_timestamp=1761700000",
  "https://api.dexscreener.com/token-profiles/latest/v1",
  "https://api.geckoterminal.com/api/v2/networks/solana/dexes/pumpswap/pools?page=11&sort=h24_volume_usd_desc"
];
(async () => { for (const u of urls) { try { const r = await fetch(u, { headers: { accept: "application/json", "user-agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(20000) }); const t = await r.text(); console.log("##", r.status, u, "\n", t.slice(0, 700)); } catch (e) { console.log("##", "ERR", u, e.message); } await new Promise(r => setTimeout(r, 7000)); } })();
