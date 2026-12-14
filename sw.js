/**
 * CryptoTrading Autonomous Desk v2.1 - Full Telemetry & One-Click Log Build (2026-12-14)
 * Service Worker v2.1.0 - Fuerza refresco de activos y nunca cachea state/latest.json
 */
const CACHE_NAME = "cryptotrading-desk-v2.1.0";
const STATIC_ASSETS = [
  "./",
  "./index.html",
  "./styles.css?v=2.1.0",
  "./engine.js?v=2.1.0",
  "./app.js?v=2.1.0",
  "./manifest.json?v=2.1.0",
  "./icons/icon.svg?v=2.1.0"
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
  if (url.pathname.includes("state/latest.json")) {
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
