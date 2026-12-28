/**
 * CryptoTrading Autonomous Desk v3.2 - Rediseño + auto-refresco continuo (2026-12-15)
 * Service Worker v2.1.0 - Fuerza refresco de activos y nunca cachea state/latest.json
 */
const CACHE_NAME = "cryptotrading-desk-v4.14.0";
const STATIC_ASSETS = [
  "./",
  "./index.html",
  "./styles.css?v=4.14.0",
  "./engine.js?v=4.0.0",
  "./blofin.js?v=1.2.0",
  "./inversiones.js?v=1.0.0",
  "./scalping.js?v=1.0.0",
  "./velas.js?v=1.0.0",
  "./espera.js?v=1.0.0",
  "./app.js?v=4.14.0",
  "./socios.js?v=4.0.0",
  "./manifest.json?v=4.0.0",
  "./icons/icon.svg?v=4.0.0"
];

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).catch(() => null)
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  // Solo gestiona GET del propio sitio: las APIs externas (DexScreener, GitHub) van directas a la red.
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.includes("state/latest") || url.pathname.includes("state/endpoint.json")) {
    event.respondWith(fetch(event.request, { cache: "no-store" }));
    return;
  }
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy)).catch(() => null);
        return res;
      })
      .catch(() => caches.match(event.request))
  );
});
