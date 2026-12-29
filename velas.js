/*
 * Velas de mercado de las últimas 24 horas y cálculo de tendencias para la pestaña de una posición.
 *   Memecoins: GeckoTerminal (pool de Solana). BloFin: su API pública de futuros.
 * GeckoTerminal corta (429) con muy pocas peticiones seguidas y el bot de casa sale por la misma IP:
 * las velas de 5 min llegan en una sola llamada, las de 1 min se piden solo si se eligen, y entre
 * llamadas se espera. El último tramo lo completa el precio en vivo de la pantalla.
 */
(function () {
  "use strict";
  const GT = "https://api.geckoterminal.com/api/v2/networks/solana/pools/";
  const BF = "https://openapi.blofin.com/api/v1/market/candles";
  const DAY = 24 * 3600e3;
  const REFRESH_MS = 5 * 60e3;      // cada cuánto se vuelven a pedir
  const GAP_MS = 8000;              // espera mínima entre llamadas a GeckoTerminal
  const TIMEOUT_MS = 15000;
  const store = new Map();          // clave|base -> { rows, at, state, fails, timer }
  let gtNext = 0;

  const num = (v) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  /** Velas que se piden: de 1 min para «1 MIN»; de 5 min para todo lo demás. */
  const baseOf = (tf) => (tf < 5 ? 1 : 5);

  async function getJson(url) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally { clearTimeout(timer); }
  }

  /** [[t(s o ms), o, h, l, c, …]] -> [{t, o, h, l, c}] de más antigua a más nueva y sin repetidas. */
  function parseRows(list, mult) {
    const m = new Map();
    for (const r of list || []) {
      const k = { t: num(r[0]) * mult, o: num(r[1]), h: num(r[2]), l: num(r[3]), c: num(r[4]) };
      if (k.t > 0 && k.o > 0 && k.h > 0 && k.l > 0 && k.c > 0) m.set(k.t, k);
    }
    return [...m.values()].sort((a, b) => a.t - b.t);
  }

  async function gtPage(pool, base, before) {
    const wait = gtNext - Date.now();
    gtNext = Math.max(Date.now(), gtNext) + GAP_MS;
    if (wait > 0) await sleep(wait);
    const j = await getJson(`${GT}${encodeURIComponent(pool)}/ohlcv/minute?aggregate=${base}&limit=1000&currency=usd&token=base${before ? `&before_timestamp=${before}` : ""}`);
    const list = j && j.data && j.data.attributes && j.data.attributes.ohlcv_list;
    if (!Array.isArray(list)) throw new Error("respuesta sin velas");
    return parseRows(list, 1000);
  }

  async function fetchRows(src, base, from, onPart) {
    if (src.kind === "blofin") {
      const j = await getJson(`${BF}?instId=${encodeURIComponent(src.key)}&bar=${base}m&limit=${base === 1 ? 1440 : 1000}`);
      if (!j || String(j.code) !== "0" || !Array.isArray(j.data)) throw new Error((j && j.msg) || "respuesta sin velas");
      return parseRows(j.data, 1);
    }
    let rows = await gtPage(src.key, base);
    // 1000 velas de 1 min son 16 h 40 min: hace falta una segunda página para llegar a 24 h.
    if (base === 1 && rows.length > 500 && rows[0].t > from) {
      onPart(rows);
      try { rows = parseRows([...await gtPage(src.key, base, Math.floor(rows[0].t / 1000)), ...rows].map(k => [k.t, k.o, k.h, k.l, k.c]), 1); }
      catch (_) { /* se enseñan las que hay; se completa en el siguiente refresco */ }
    }
    return rows;
  }

  /**
   * Velas guardadas de una moneda; si faltan o están viejas las pide en segundo plano y avisa con onChange.
   * Devuelve { rows, state } con state: "cargando" | "ok" | "error".
   */
  function get(src, tf, from, onChange) {
    const base = baseOf(tf);
    const key = `${src.kind}|${src.key}|${base}`;
    let e = store.get(key);
    if (!e) store.set(key, e = { rows: [], at: 0, state: "cargando", fails: 0, busy: false, retryAt: 0 });
    if (!e.busy && Date.now() >= e.retryAt && Date.now() - e.at > REFRESH_MS) {
      e.busy = true;
      fetchRows(src, base, from, (part) => { if (!e.rows.length) { e.rows = part; onChange(); } })
        .then(rows => {
          // Un refresco incompleto no borra las velas antiguas que ya se tenían.
          const first = rows.length ? rows[0].t : Infinity;
          e.rows = e.rows.filter(k => k.t < first).concat(rows);
          e.at = Date.now(); e.fails = 0; e.state = "ok";
        })
        .catch(() => {
          e.fails++;
          e.retryAt = Date.now() + Math.min(120e3, 10e3 * Math.pow(2, e.fails - 1));
          if (!e.rows.length) e.state = "error";
          setTimeout(onChange, e.retryAt - Date.now() + 50);
        })
        .finally(() => { e.busy = false; onChange(); });
    }
    return { rows: e.rows, state: e.state };
  }

  /**
   * Velas de 1 min alrededor de una venta: una sola llamada que acaba una hora después de vender y llega
   * unas 16 h hacia atrás. Lo que ya pasó no cambia, así que se piden una vez por operación.
   */
  function around(pool, end, onChange) {
    const until = end + 3600e3, key = `venta|${pool}|${Math.floor(end / 60e3)}`;
    let e = store.get(key);
    if (!e) store.set(key, e = { rows: [], at: 0, state: "cargando", fails: 0, busy: false, retryAt: 0 });
    const stale = !e.at || (e.at < until && Date.now() - e.at > REFRESH_MS);
    if (!e.busy && Date.now() >= e.retryAt && stale) {
      e.busy = true;
      gtPage(pool, 1, Math.ceil(until / 1000))
        .then(rows => { e.rows = rows; e.at = Date.now(); e.fails = 0; e.state = "ok"; })
        .catch(() => {
          e.fails++;
          e.retryAt = Date.now() + Math.min(120e3, 10e3 * Math.pow(2, e.fails - 1));
          if (!e.rows.length) e.state = "error";
          setTimeout(onChange, e.retryAt - Date.now() + 50);
        })
        .finally(() => { e.busy = false; onChange(); });
    }
    return { rows: e.rows, state: e.state };
  }

  /**
   * Junta las velas de mercado con las que se tienen en la pantalla (del bot y del precio en vivo),
   * agrupa en tf minutos, recorta desde `from` y rellena los minutos sin operaciones con velas planas.
   * local: velas de 1 min [{t, o, h, l, c}].
   */
  function build(rows, local, tf, from, to) {
    const base = baseOf(tf) * 60e3, step = tf * 60e3;
    const lastMarket = rows.length ? rows[rows.length - 1].t : -Infinity;
    const out = new Map();
    const put = (k) => {
      const t = Math.floor(k.t / step) * step;
      const b = out.get(t);
      if (!b) out.set(t, { t, m: t / 60e3, o: k.o, h: k.h, l: k.l, c: k.c });
      else { b.h = Math.max(b.h, k.h); b.l = Math.min(b.l, k.l); b.c = k.c; }
    };
    for (const k of rows) if (k.t + base > from) put(k);
    // Lo de la pantalla solo cuenta desde la última vela de mercado (que puede estar a medias).
    for (const k of local) if (k.t >= lastMarket && k.t + 60e3 > from) put(k);
    const ks = [...out.values()].sort((a, b) => a.t - b.t);
    if (!ks.length) return ks;
    const full = [];
    const end = Math.max(ks[ks.length - 1].t, Math.floor(to / step) * step);
    let i = 0, prev = null;
    for (let t = ks[0].t; t <= end; t += step) {
      if (i < ks.length && ks[i].t === t) prev = ks[i++];
      else prev = { t, m: t / 60e3, o: prev.c, h: prev.c, l: prev.c, c: prev.c };
      full.push(prev);
    }
    return full;
  }

  /** Media móvil exponencial de los cierres; null hasta tener `len` velas. */
  function ema(candles, len) {
    const k = 2 / (len + 1);
    let v = 0;
    return candles.map((c, i) => {
      if (i < len) { v += c.c / len; return i === len - 1 ? v : null; }
      v = c.c * k + v * (1 - k);
      return v;
    });
  }

  /** Recta que mejor ajusta los cierres: { a, b } con valor = a + b·i (i = posición en la lista). */
  function fitLine(candles) {
    const N = candles.length;
    if (N < 5) return null;
    let sx = 0, sy = 0, sxy = 0, sxx = 0;
    candles.forEach((c, i) => { sx += i; sy += c.c; sxy += i * c.c; sxx += i * i; });
    const b = (N * sxy - sx * sy) / (N * sxx - sx * sx);
    return { a: (sy - b * sx) / N, b };
  }

  /**
   * Precio conocido en cada momento, para las líneas de progresión: el cierre de cada vela, en la hora
   * en que cierra. Donde hay velas de la pantalla (1 min) mandan ellas; los huecos los llenan las de mercado.
   */
  function closes(rows, base, local, end, price) {
    const step = base * 60e3, seen = new Set(local.map(k => Math.floor(k.t / step) * step));
    const pts = rows.filter(k => !seen.has(k.t)).map(k => ({ t: k.t + step, p: k.c }))
      .concat(local.map(k => ({ t: k.t + 60e3, p: k.c })))
      .filter(x => x.p > 0 && x.t < end).sort((a, b) => a.t - b.t);
    if (price > 0) pts.push({ t: end, p: price });
    return pts;
  }

  /**
   * Líneas de progresión: la recta que mejor sigue al precio en los últimos 10, 30 y 60 minutos hasta `end`.
   * points: [{t, p}] en orden. El precio se lleva a una rejilla de 1 minuto: entre dos precios separados
   * hasta 5 min se va en línea recta; si pasa más tiempo sin operaciones, se mantiene el último.
   * Devuelve [{min, t0, t1, p0, p1, pct}]; pct es null si no hay precios desde el principio del tramo.
   */
  const PROGRESS = [10, 30, 60];
  function progress(points, end) {
    const at = (t) => {
      let i = -1;
      while (i + 1 < points.length && points[i + 1].t <= t) i++;
      if (i < 0) return points[0].p;
      const a = points[i], b = points[i + 1];
      return b && b.t - a.t <= 5 * 60e3 ? a.p + (b.p - a.p) * (t - a.t) / (b.t - a.t) : a.p;
    };
    return PROGRESS.map(min => {
      const t0 = end - min * 60e3;
      if (points.length < 2 || points[0].t > t0 + min * 60e3 * 0.1) return { min, pct: null };
      const line = fitLine(Array.from({ length: min + 1 }, (_, i) => ({ c: at(t0 + i * 60e3) })));
      const p0 = line.a, p1 = line.a + line.b * min;
      if (!(p0 > 0)) return { min, pct: null };
      return { min, t0, t1: end, p0, p1, pct: (p1 / p0 - 1) * 100 };
    });
  }

  const dirOf = (pct, flat) => (pct > flat ? "sube" : pct < -flat ? "baja" : "lateral");

  /**
   * Cambio del precio en 1 h, 6 h y 24 h. flat: % por debajo del cual se considera lateral.
   * Si no hay velas de tan atrás, pct es null.
   */
  function trends(candles, price, now, flat) {
    return [1, 6, 24].map(h => {
      const t = now - h * 3600e3;
      const step = candles.length > 1 ? candles[1].t - candles[0].t : 60e3;
      let ref = null;
      for (const k of candles) { if (k.t > t) break; ref = k; }
      if (!ref && candles.length && candles[0].t - t <= step) ref = { c: candles[0].o };
      if (!ref || !(price > 0)) return { h, pct: null, dir: null };
      const pct = (price / ref.c - 1) * 100;
      return { h, pct, dir: dirOf(pct, flat) };
    });
  }

  window.CTVelas = { get, around, closes, progress, baseOf, build, ema, fitLine, trends, dirOf, parseRows, DAY };
})();
