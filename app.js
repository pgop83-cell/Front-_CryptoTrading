/**
 * CryptoTrading Autonomous Desk v3.2.1 - Importes en dólares (USD), como los dan las APIs; antes decía EUR sin conversión (2026-12-15)
 *
 * Dos bucles de refresco independientes, silenciosos y con reintento:
 *  1. Estado del worker (state/latest.json, lo publica GitHub Actions cada ~30 min): se consulta
 *     cada 15 s y solo se repinta cuando cambia.
 *  2. Precios en vivo de las posiciones abiertas (DexScreener, API pública con CORS): cada 15 s.
 *     Recalcula el saldo marcado a mercado, añade puntos a la curva y líneas LIVE al log.
 * Si una petición falla se conservan los últimos datos buenos y se reintenta con espera creciente;
 * nunca se vacía la pantalla ni se muestran errores en rojo por un fallo puntual de red.
 */
(function () {
  "use strict";

  const APP_VERSION = "4.10.0";
  const POLL_MS = 15000;
  const MAX_BACKOFF_MS = 120000;
  const FETCH_TIMEOUT_MS = 9000;
  const STORAGE_GH_KEY = "cryptotrading_gh_config_v21";
  const STORAGE_LIVE_KEY = "cryptotrading_live_v31";
  const DEX_API = "https://api.dexscreener.com/latest/dex/pairs/solana/";
  const AGENTS = ["SCOUT", "FILTER", "ANALYST", "EXECUTOR", "RISK", "LOGGER", "BOT7_STORM"];

  const V = window.CTVelas;
  const $ = (id) => document.getElementById(id);

  // ---------------------------------------------------------------- estado
  let remote = null;            // último latest.json bueno (normalizado)
  let remoteKey = null;         // updatedAt + runId, para detectar cambios
  let live = loadLive();        // { key, prices: {addr: {price, ts}}, highs: {addr}, points: [], logs: [] }
  const ui = { rangeH: 8, chartMin: 15, eq: null, eqLevels: false, view: "resumen", logAgent: "TODOS", logQuery: "", paused: false };

  // ---- pestaña de una posición: ?pos=<id>&mesa=main|espera2|rebote|tendencia|sim|grandes|fer|blofin|blofin8 (la abre openPosTab)
  const PAGE = (() => {
    const q = new URLSearchParams(location.search);
    const id = q.get("pos"), mesa = q.get("mesa");
    return id ? { id, mesa: ["espera2", "rebote", "tendencia", "sim", "grandes", "fer", "blofin", "blofin8"].includes(mesa) ? mesa : "main" } : null;
  })();

  // ---- «Con 100» / «Con 500»: la mesa de verdad o la simulación con más capital (mismo motor)
  const STORAGE_DESK_KEY = "cryptotrading_desk_v1";
  const savedDesk = localStorage.getItem(STORAGE_DESK_KEY);
  const desk = { mode: ["espera2", "rebote", "tendencia", "sim", "fer", "inversiones", "scalping", "blofin", "blofin8"].includes(savedDesk) ? savedDesk : "main", shadow: null, compare: null, fileOk: false, mainCap: 100, blofin: null, blofinFile: false, blofin8: null, blofin8File: false, blofinCompare: null, fer: null, ferFile: false, inversiones: null, inversionesFile: false, scalping: null, scalpingFile: false, inversionesError: "", waits: null, espera2File: false, reboteFile: false };
  if (PAGE) desk.mode = PAGE.mesa === "grandes" ? "sim" : PAGE.mesa;
  const simMode = () => desk.mode === "sim";
  /** Mesa Fer (simulada): memecoins con lo mejor de Fernando y lo nuestro. Se pinta como la principal, sin órdenes a mano. */
  const ferMode = () => desk.mode === "fer";
  /** Simuladas con las reglas de la principal y otra forma de comprar: «Espera 2 min», «Caída y rebote» y «Tendencia 3 h». */
  const WAIT_DESKS = ["espera2", "rebote", "tendencia"];
  const waitMode = () => WAIT_DESKS.includes(desk.mode);
  /** Mesas simuladas que se pintan como la principal, sin órdenes a mano. */
  const copyMode = () => simMode() || ferMode() || waitMode();
  /** Mesa BloFin (simulada): otra estrategia (cobrar la financiación de futuros), la pinta blofin.js. */
  const blofinMode = () => desk.mode === "blofin" || desk.mode === "blofin8";
  /** Mesa Inversiones (simulada): fondos, oro, bonos y bitcoin, la pinta inversiones.js. */
  const invMode = () => desk.mode === "inversiones";
  /** Mesa Scalping (simulada): patrones de velas y libro de órdenes, la pinta scalping.js. */
  const scalpMode = () => desk.mode === "scalping";
  /** Mesas con pantalla propia (no usan la de memecoins). */
  const ownMode = () => blofinMode() || invMode() || scalpMode();
  /** Qué mesa con pantalla propia se mira: "blofin" (BTC, ETH y SOL), "blofin8" (las 8 que mejor pagan) o "inversiones". */
  const bfId = () => (ownMode() ? desk.mode : "blofin");
  const bfFileKey = (id = bfId()) => `${id}File`;
  // Dentro de la ventana de 500: copia de la principal o memecoins grandes (otra estrategia, otro saldo)
  const STORAGE_STRAT_KEY = "cryptotrading_strat_v1";
  desk.strat = localStorage.getItem(STORAGE_STRAT_KEY) === "big" ? "big" : "same";
  if (PAGE) desk.strat = PAGE.mesa === "grandes" ? "big" : "same";
  const bigMode = () => simMode() && desk.strat === "big";
  const deskParam = () => (waitMode() ? desk.mode : ferMode() ? "fer" : bigMode() ? "grandes" : "sombra");
  const simCapital = () => (desk.shadow && desk.shadow.capital) || 500;
  const net = {
    state: { fails: 0, lastOk: 0, latency: null, timer: null, syncs: 0 },
    price: { fails: 0, lastOk: 0, latency: null, timer: null, ok: 0, total: 0 },
    retries: 0
  };
  const secPoints = [];         // un punto por segundo (solo en memoria)

  // ---- bot en el PC de casa (worker/daemon.js publicado con un túnel de Cloudflare)
  // La URL del túnel cambia en cada arranque del PC: el propio PC la publica en state/endpoint.json.
  const STORAGE_PC_KEY = "cryptotrading_pc_v33";
  const PC_POLL_MS = 3000;
  const PC_ENDPOINT_REFRESH_MS = 5 * 60e3;
  const pc = { url: null, host: null, etag: null, fails: 0, lastOk: 0, latency: null, endpointAt: 0, consoleAfter: 0, lines: [], info: null, busy: false, needsKey: false, alive: false, skew: 0 };
  /** Hora del bot cuando hay conexión con el PC; si no, la del dispositivo. */
  const srvNow = () => Date.now() + (pc.info && Date.now() - pc.lastOk < 30000 ? pc.skew : 0);
  const seenLogKeys = new Set();
  let firstLogRender = true;
  const diag = [];

  function pushDiag(step, detail) {
    diag.push({ ts: new Date().toISOString(), step, detail });
    if (diag.length > 300) diag.shift();
  }

  // ---------------------------------------------------------------- formato
  const nf2 = new Intl.NumberFormat("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const nf1 = new Intl.NumberFormat("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const nf0 = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0 });
  const n = (v) => Number(v) || 0;
  const f2 = (v) => nf2.format(n(v));
  const f1 = (v) => nf1.format(n(v));
  const sgn = (v) => (n(v) >= 0 ? "+" : "");
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  // Horas: acepta Date, ISO o milisegundos (también en texto); si no se entiende, «–» en vez de «Invalid Date».
  const toDate = (d) => new Date(typeof d === "string" && /^\d+$/.test(d.trim()) ? Number(d) : d);
  const fmtTime = (d, o) => { const x = toDate(d); return isNaN(x) ? "–" : x.toLocaleTimeString("es-ES", Object.assign({ hour: "2-digit", minute: "2-digit", hour12: false }, o)); };
  const hhmmss = (d) => fmtTime(d, { second: "2-digit" });
  const hhmm = (d) => fmtTime(d);
  function fmtPrice(p) {
    const v = n(p);
    if (!v) return "0";
    return v >= 1 ? v.toFixed(4) : v.toPrecision(4);
  }
  function ago(ms) {
    const s = Math.max(0, Math.round(ms / 1000));
    if (s < 60) return `${s} s`;
    const m = Math.round(s / 60);
    if (m < 60) return `${m} min`;
    return `${Math.floor(m / 60)} h ${m % 60} min`;
  }
  function esc(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  const safeUrl = (u) => (u && /^https:\/\//.test(u) ? u : null);

  // ---------------------------------------------------------------- DOM sin parpadeos
  function setText(el, text, flashDir) {
    if (typeof el === "string") el = $(el);
    if (!el) return;
    const t = String(text);
    if (el.textContent === t) return;
    const had = el.textContent !== "" && el.textContent !== "–";
    el.textContent = t;
    if (had && flashDir) flash(el, flashDir);
  }
  function setHTML(el, html) {
    if (typeof el === "string") el = $(el);
    if (!el || el._html === html) return;
    el._html = html;
    el.innerHTML = html;
  }
  function flash(el, dir) {
    el.classList.remove("flash-up", "flash-down");
    void el.offsetWidth;
    el.classList.add(dir === "down" ? "flash-down" : "flash-up");
  }
  const tweens = new WeakMap();
  function tweenNumber(el, to, fmt) {
    const from = tweens.has(el) ? tweens.get(el).value : null;
    if (from === null || !isFinite(from)) {
      tweens.set(el, { value: to });
      el.textContent = fmt(to);
      return;
    }
    if (Math.abs(from - to) < 0.005) return;
    flash(el, to >= from ? "up" : "down");
    const start = performance.now(), dur = 700;
    const state = { value: from };
    tweens.set(el, state);
    function step(now) {
      const k = Math.min(1, (now - start) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      state.value = from + (to - from) * e;
      el.textContent = fmt(state.value);
      if (k < 1 && tweens.get(el) === state) requestAnimationFrame(step);
      else state.value = to;
    }
    requestAnimationFrame(step);
  }
  let toastTimer = null;
  function toast(msg) {
    const t = $("toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 4200);
  }

  // ---------------------------------------------------------------- red
  async function fetchWithTimeout(url, opts, timeoutMs = FETCH_TIMEOUT_MS) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      return await fetch(url, Object.assign({}, opts, { signal: ctrl.signal }));
    } finally {
      clearTimeout(timer);
    }
  }
  const backoff = (fails) => (fails ? Math.min(MAX_BACKOFF_MS, POLL_MS * Math.pow(2, fails - 1)) : POLL_MS);

  function schedule(kind, fn, delay) {
    clearTimeout(net[kind].timer);
    net[kind].timer = setTimeout(fn, delay);
  }

  function pcConfig() {
    try { return JSON.parse(localStorage.getItem(STORAGE_PC_KEY) || "{}"); } catch (_) { return {}; }
  }
  function pcUrl() { return String(pcConfig().url || pc.url || "").trim().replace(/\/+$/, ""); }
  function pcLive() { return !!pcUrl() && !!pc.info && Date.now() - pc.lastOk < 30000; }

  async function loadEndpoint(force) {
    if (!force && Date.now() - pc.endpointAt < PC_ENDPOINT_REFRESH_MS) return;
    pc.endpointAt = Date.now();
    try {
      const res = await fetchWithTimeout(`./state/endpoint.json?t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) return;
      const j = await res.json();
      if ((j.url || null) !== pc.url) { pc.url = j.url || null; pc.etag = null; pc.fails = 0; pc.consoleAfter = 0; }
      pc.host = j.host || null;
    } catch (_) { /* sin endpoint: se sigue con GitHub Pages */ }
  }

  /** Lee el estado y la consola directamente del PC. Devuelve true si respondió. */
  async function pollPc() {
    const base = pcUrl();
    if (!base) return false;
    const token = pcConfig().token;
    const t0 = performance.now();
    try {
      if (!token) {
        // Sin clave el PC solo dice si está vivo; el estado y la consola necesitan la clave.
        const h = await fetchWithTimeout(`${base}/api/health`, { cache: "no-store" });
        pc.alive = h.ok;
        pc.needsKey = true;
        return false;
      }
      const auth = { Authorization: `Bearer ${token}` };
      const res = await fetchWithTimeout(`${base}/api/state${copyMode() ? `?desk=${deskParam()}` : ""}`, { cache: "no-store", headers: Object.assign(pc.etag ? { "If-None-Match": pc.etag } : {}, auth) });
      if (res.status === 401 || res.status === 429) {
        pc.needsKey = true; pc.alive = true; pc.info = null;
        // Sesión de socio caducada: socios.js vuelve a pedir usuario y contraseña.
        if (res.status === 401 && pcConfig().user && window.CTSocios) window.CTSocios.sessionLost();
        return false;
      }
      if (res.status === 409) { pc.alive = true; pc.info = null; return false; }   // socio sin bienvenida
      if (res.status === 404 && bigMode()) { setDesk("sim", "same"); return false; }   // bot sin memecoins grandes todavía
      if (res.status === 404 && copyMode()) { setDesk("main"); return false; }       // esta cuenta no tiene esa simulación
      pc.needsKey = false;
      pc.alive = true;
      if (res.status !== 304) {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const etag = res.headers.get("ETag");
        const j = await res.json();
        pc.info = j.live || pc.info;
        noteShadow(j);
        // Hora del bot (corregida con hora de internet en el PC): la que manda en la pantalla.
        if (j.live && j.live.serverNow) pc.skew = Date.parse(j.live.serverNow) + (performance.now() - t0) / 2 - Date.now();
        pc.etag = etag;
        applyRemote(j);
      }
      if (PAGE) { pc.latency = Math.round(performance.now() - t0); pc.lastOk = Date.now(); pc.fails = 0; return true; }
      const rc = await fetchWithTimeout(`${base}/api/console?after=${pc.consoleAfter}`, { cache: "no-store", headers: auth });
      if (rc.ok) {
        const c = await rc.json();
        if (c.last < pc.consoleAfter) pc.lines = []; // el PC se reinició
        for (const l of c.lines || []) pc.lines.unshift({ timestamp: l.t, agent: "PC", level: l.level === "ERROR" ? "ERROR" : (l.level === "WARN" ? "WARN" : "INFO"), message: l.msg });
        if (pc.lines.length > 300) pc.lines.length = 300;
        if ((c.lines || []).length && ui.view === "log") renderLog();
        pc.consoleAfter = c.last || pc.consoleAfter;
      }
      pc.latency = Math.round(performance.now() - t0);
      pc.lastOk = Date.now();
      pc.fails = 0;
      return true;
    } catch (err) {
      pc.fails++;
      pc.alive = false;
      pushDiag("PC_FETCH_FAIL", String(err));
      if (pc.fails % 3 === 0) loadEndpoint(true);
      return false;
    }
  }

  /** Mesas con pantalla propia (BloFin, BloFin 8 monedas, Inversiones): del PC (con la clave) o de la foto publicada state/latest-<id>.json. */
  async function pollBlofin() {
    const base = pcUrl(), token = pcConfig().token;
    const t0 = performance.now();
    const id = bfId();
    let j = null, source = "";
    if (base && token) {
      try {
        const res = await fetchWithTimeout(`${base}/api/state?desk=${id}`, { cache: "no-store", headers: { Authorization: `Bearer ${token}` } });
        if (res.ok) {
          j = await res.json();
          source = "pc";
          pc.alive = true;
          if (j.live && j.live.serverNow) pc.skew = Date.parse(j.live.serverNow) + (performance.now() - t0) / 2 - Date.now();
        }
        if (id === "inversiones") desk.inversionesError = res.status === 503 ? String((await res.json().catch(() => ({}))).error || "") : "";
      } catch (err) { pushDiag("BLOFIN_PC_FAIL", String(err)); }
    }
    if (!j && !(window.CTSocios && window.CTSocios.blockFallback())) {
      try {
        const res = await fetchWithTimeout(`./state/latest-${id}.json?t=${Date.now()}`, { cache: "no-store" });
        if (res.ok) { j = await res.json(); source = "foto"; desk[bfFileKey(id)] = true; }
      } catch (err) { pushDiag("BLOFIN_FILE_FAIL", String(err)); }
    }
    if (!ownMode() || bfId() !== id) return false;
    if (j) {
      desk.blofinCompare = j.compare || null;
      net.state.latency = Math.round(performance.now() - t0);
      net.state.lastOk = Date.now();
      net.state.fails = 0;
      net.state.syncs++;
      if (PAGE) { pm.bf = j; pm.bfPc = source === "pc"; renderPm(); }
      else if (invMode()) window.CTInversiones.render(j, { source });
      else if (scalpMode()) window.CTScalping.render(j, { source });
      else if (window.CTBlofin) window.CTBlofin.render(j, { source, nowFn: () => Date.now() + (source === "pc" ? pc.skew : 0) });
    } else {
      net.state.fails++;
      if (!desk[bfFileKey(id)] && !desk[id]) { setDesk("main"); return false; }   // no hay mesa que mirar
    }
    renderDeskBar();
    return !!j;
  }

  /** ¿Hay más mesas publicadas (BloFin, Fer, Inversiones)? Una consulta al arrancar para enseñar los botones. */
  async function probeBlofin() {
    for (const id of [...WAIT_DESKS, "blofin", "blofin8", "fer", "inversiones", "scalping"]) {
      try {
        const res = await fetchWithTimeout(`./state/latest-${id}.json?t=${Date.now()}`, { cache: "no-store" });
        if (res.ok) { desk[bfFileKey(id)] = true; renderDeskBar(); }
      } catch (_) { /* sin foto: el botón sale si el PC dice que hay mesa */ }
    }
  }

  async function pollState() {
    if (ui.paused || document.hidden) return;
    await loadEndpoint(false);
    if (ownMode()) {
      const ok = await pollBlofin();
      renderEngine();
      if (!ui.paused) schedule("state", pollState, ok ? PC_POLL_MS * 2 : backoff(net.state.fails));
      return;
    }
    if (await pollPc()) {
      net.state.latency = pc.latency;
      net.state.lastOk = pc.lastOk;
      net.state.fails = 0;
      net.state.syncs++;
      renderEngine();
      if (!ui.paused) schedule("state", pollState, PC_POLL_MS);
      return;
    }
    if (window.CTSocios && window.CTSocios.blockFallback()) {
      // Un socio no ve la foto pública (es la del operador): espera a que el PC responda.
      net.state.fails++;
      renderEngine();
      if (!ui.paused) schedule("state", pollState, backoff(net.state.fails));
      return;
    }
    const t0 = performance.now();
    try {
      const res = await fetchWithTimeout(`./state/${waitMode() ? `latest-${desk.mode}` : ferMode() ? "latest-fer" : bigMode() ? `latest-grandes-${simCapital()}` : simMode() ? `latest-${simCapital()}` : "latest"}.json?t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const parsed = await res.json();
      if (simMode()) desk.fileOk = true;
      noteShadow(parsed);
      net.state.latency = Math.round(performance.now() - t0);
      net.state.lastOk = Date.now();
      net.state.fails = 0;
      net.state.syncs++;
      applyRemote(parsed);
    } catch (err) {
      net.state.fails++;
      net.retries++;
      pushDiag("STATE_FETCH_FAIL", String(err));
    }
    renderEngine();
    if (!ui.paused) schedule("state", pollState, backoff(net.state.fails));
  }

  async function pollPrices() {
    if (ui.paused || document.hidden) return;
    if (!remote) { schedule("price", pollPrices, 3000); return; }
    const positions = allPositions();
    const addrs = [...new Set(positions.map(p => p.pairAddress).filter(Boolean))].slice(0, 30);
    if (!addrs.length) {
      net.price.total = 0;
      renderEngine();
      schedule("price", pollPrices, POLL_MS);
      return;
    }
    net.price.total = addrs.length;
    const t0 = performance.now();
    try {
      const res = await fetchWithTimeout(DEX_API + addrs.join(","), { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const pairs = Array.isArray(data.pairs) ? data.pairs : (data.pair ? [data.pair] : []);
      const now = Date.now();
      let got = 0;
      for (const pr of pairs) {
        const price = n(pr && pr.priceUsd);
        if (!price || !pr.pairAddress) continue;
        const addr = pr.pairAddress.toLowerCase();
        const prev = live.prices[addr];
        live.prices[addr] = { price, ts: now };
        live.highs[addr] = Math.max(n(live.highs[addr]), price);
        got++;
        noteLivePrice(addr, prev ? prev.price : null, price);
      }
      net.price.latency = Math.round(performance.now() - t0);
      net.price.lastOk = now;
      net.price.fails = 0;
      net.price.ok = got;
      net.price.total = addrs.length;
      addLivePoint(now);
      saveLive();
      render();
    } catch (err) {
      net.price.fails++;
      net.retries++;
      pushDiag("PRICE_FETCH_FAIL", String(err));
      renderEngine();
    }
    if (!ui.paused) schedule("price", pollPrices, backoff(net.price.fails));
  }

  function refreshNow() {
    clearTimeout(net.state.timer);
    clearTimeout(net.price.timer);
    pollState().then(pollPrices);
  }

  // ---------------------------------------------------------------- datos
  function applyRemote(raw) {
    const s = window.CryptoTradingEngine.ensureDefaults(raw);
    const key = `${s.meta.updatedAt}|${(s.workerTelemetry && s.workerTelemetry.githubRunId) || ""}`;
    if (key === remoteKey) return;
    // Si el PC deja de responder no se vuelve a una foto más antigua de GitHub Pages.
    if (remote && (Date.parse(s.meta.updatedAt) || 0) < (Date.parse(remote.meta.updatedAt) || 0)) return;
    const isUpdate = remoteKey !== null && !raw.live;
    remote = s;
    remoteKey = key;
    if (live.key !== key) {
      // Nuevo ciclo del worker: sus precios y su curva pasan a mandar; los puntos en vivo empiezan de cero.
      live = { key, prices: {}, highs: {}, points: [], logs: live.logs.slice(0, 60) };
      saveLive();
    }
    pushDiag("STATE_UPDATED", { updatedAt: s.meta.updatedAt, current: s.capital.current });
    if (isUpdate) toast(`Nuevo ciclo del worker recibido (${hhmm(s.meta.updatedAt)}).`);
    render();
  }

  function cfg() {
    return Object.assign({ stopLossPct: 0.08, trailActivatePct: 0.15, trailRetracePct: 0.1, feePct: 0.0035, slippagePct: 0.004, allocPct: 0.1, maxOpenPositions: 3, minVolume1hUsd: 40000, minLiquidityUsd: 25000, stormWindowSize: 20, stormExitWinRate: 0.6, drawdownLimitPct: 0.1 },
      (remote && remote.meta && remote.meta.config) || {});
  }

  function allPositions() {
    if (!remote) return [];
    return [...remote.positions, ...remote.fictionalPositions];
  }

  /** Posición con precio en vivo, valor marcado a mercado y nivel de salida. */
  /** ⭐: compra hecha por la regla estricta (la prioritaria). */
  function isStar(x) { return !!x && x.ruleId === "estricta"; }

  function livePosition(p) {
    // Stop y trailing: los de la regla con la que se compró (si el motor los guardó).
    const c = Object.assign({}, cfg(), p.rules || {});
    const addr = String(p.pairAddress || "").toLowerCase();
    const lp = live.prices[addr];
    const price = lp ? lp.price : n(p.lastPrice);
    const high = Math.max(n(p.highPrice), n(live.highs[addr]), price);
    const value = n(p.qty) * price * (1 - c.slippagePct) * (1 - c.feePct);
    const pnl = value - n(p.cost);
    const pct = n(p.cost) ? (pnl / n(p.cost)) * 100 : 0;
    const trailing = p.trailingActive || high >= n(p.entryPrice) * (1 + c.trailActivatePct);
    const stopLvl = n(p.entryPrice) * (1 - c.stopLossPct);
    const trailLvl = high * (1 - c.trailRetracePct);
    let status = trailing ? "TRAILING" : "ABIERTA";
    if (!trailing && price <= stopLvl) status = "STOP PEND.";
    if (trailing && price <= trailLvl) status = "TRAIL PEND.";
    return Object.assign({}, p, { livePrice: price, liveTs: lp ? lp.ts : null, high, value, pnl, pct, trailing, stopLvl, trailLvl, status });
  }

  function computeView() {
    const s = remote;
    const pos = s.positions.map(livePosition);
    const fpos = s.fictionalPositions.map(livePosition);
    const hasLive = pos.some(p => p.liveTs);
    const invested = pos.reduce((a, p) => a + p.value, 0);
    const cash = s.capital.cash != null ? n(s.capital.cash) : n(s.capital.current) - n(s.capital.investedMtm);
    const balance = hasLive ? cash + invested : n(s.capital.current);
    const initial = n(s.capital.initial) || 200;
    const curve = equityPoints(balance);
    const peak = Math.max(n(s.capital.augmentedCapital), ...curve.map(p => p.equity));
    const closed = s.trades.filter(t => !t.fictional);
    const wins = closed.filter(t => n(t.pnlNet) > 0);
    const losses = closed.filter(t => n(t.pnlNet) <= 0);
    const grossW = wins.reduce((a, t) => a + n(t.pnlNet), 0);
    const grossL = Math.abs(losses.reduce((a, t) => a + n(t.pnlNet), 0));
    let maxDd = 0, runPeak = -Infinity;
    for (const p of curve) {
      runPeak = Math.max(runPeak, p.equity);
      if (runPeak > 0) maxDd = Math.max(maxDd, (runPeak - p.equity) / runPeak);
    }
    return {
      pos, fpos, hasLive, invested: hasLive ? invested : n(s.capital.investedMtm), cash, balance, initial, curve, peak,
      closed, wins: wins.length, losses: losses.length,
      winRate: closed.length ? (wins.length / closed.length) * 100 : 0,
      profitFactor: grossL ? grossW / grossL : (grossW ? Infinity : null),
      expectancy: closed.length ? closed.reduce((a, t) => a + n(t.pnlNet), 0) / closed.length : null,
      maxDd: maxDd * 100,
      costs: n(s.counters.feesUsd) + n(s.counters.slippageUsd)
    };
  }

  function equityPoints(balanceNow) {
    const s = remote;
    const pts = s.equityCurve.map(p => ({ t: Date.parse(p.time), equity: n(p.equity), floor: n(p.protectionFloor) || n(s.capital.protectionFloor), live: false }))
      .filter(p => isFinite(p.t));
    const lastT = pts.length ? pts[pts.length - 1].t : 0;
    const extra = [...live.points, ...secPoints].filter(lp => lp.t > lastT).sort((a, b) => a.t - b.t);
    for (const lp of extra) pts.push({ t: lp.t, equity: lp.equity, floor: n(s.capital.protectionFloor), live: true });
    if (!pts.length) pts.push({ t: Date.now(), equity: balanceNow, floor: n(s.capital.protectionFloor), live: true });
    return pts;
  }

  function addLivePoint(now) {
    if (!remote) return;
    const pos = remote.positions.map(livePosition);
    if (!pos.some(p => p.liveTs)) return;
    const cash = remote.capital.cash != null ? n(remote.capital.cash) : n(remote.capital.current) - n(remote.capital.investedMtm);
    const equity = Math.round((cash + pos.reduce((a, p) => a + p.value, 0)) * 100) / 100;
    live.points.push({ t: now, equity });
    if (live.points.length > 1500) live.points.splice(0, live.points.length - 1500);
  }

  function noteLivePrice(addr, prevPrice, price) {
    const p = allPositions().find(x => String(x.pairAddress).toLowerCase() === addr);
    if (!p) return;
    const lp = livePosition(p);
    const ref = prevPrice || n(p.lastPrice);
    const move = ref ? (price / ref - 1) * 100 : 0;
    const key = `${addr}:${lp.status}`;
    if (lp.status.includes("PEND") && !live.logs.some(l => l.k === key)) {
      pushLiveLog("RISK", `${p.pair}: precio ${fmtPrice(price)} ${lp.status === "STOP PEND." ? `por debajo del stop ${fmtPrice(lp.stopLvl)}` : `por debajo del trailing ${fmtPrice(lp.trailLvl)}`}. El worker la cerrará en su próximo ciclo.`, "WARN", key);
    } else if (Math.abs(move) >= 0.5) {
      pushLiveLog("LIVE", `${p.pair} ${fmtPrice(ref)} → ${fmtPrice(price)} (${sgn(move)}${f1(move)} %) · ${sgn(lp.pct)}${f1(lp.pct)} % desde entrada`, "INFO");
    }
  }
  function pushLiveLog(agent, message, level, k) {
    live.logs.unshift({ timestamp: new Date().toISOString(), agent, level, message, k, local: true });
    if (live.logs.length > 150) live.logs.length = 150;
  }

  function loadLive() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_LIVE_KEY) || "null");
      if (raw && raw.prices && raw.points && raw.logs) return Object.assign({ highs: {} }, raw);
    } catch (_) {}
    return { key: null, prices: {}, highs: {}, points: [], logs: [] };
  }
  function saveLive() {
    try { localStorage.setItem(STORAGE_LIVE_KEY, JSON.stringify(live)); } catch (_) {}
  }

  // ---------------------------------------------------------------- render
  // ---------------------------------------------------------------- con 100 / con 500
  /** Apunta si hay simulación con otro capital y su comparación con la mesa de verdad. */
  function noteShadow(j) {
    if (!j) return;
    const sh = j.shadow || (j.live && j.live.shadow) || null;
    if (sh) desk.shadow = sh;
    else if (j.compare && j.compare.capital) desk.shadow = desk.shadow || { capital: j.compare.capital, since: j.compare.since };
    if (j.compare && j.compare.capital) desk.compare = j.compare;
    if (j.blofin) desk.blofin = j.blofin;
    if (j.blofin8) desk.blofin8 = j.blofin8;
    if (j.fer) desk.fer = j.fer;
    // La comparación de «Tendencia 3 h» va aparte: empezó otro día.
    if (j.waitDesks) desk[(j.waitDesks.sides || []).some(x => x.id === "tendencia") ? "trend" : "waits"] = j.waitDesks;
    if (j.trendDesk) desk.trend = j.trendDesk;
    if (j.inversiones) desk.inversiones = j.inversiones;
    if (j.scalping) desk.scalping = j.scalping;
  }

  function setDesk(mode, strat = desk.strat) {
    if (PAGE) return;   // la pestaña de una posición es siempre de su mesa
    if (mode === desk.mode && strat === desk.strat) return;
    desk.mode = mode;
    desk.strat = strat;
    localStorage.setItem(STORAGE_DESK_KEY, mode);
    localStorage.setItem(STORAGE_STRAT_KEY, strat);
    // Otra mesa: se olvida lo que se estaba viendo y se pide de nuevo.
    remote = null;
    remoteKey = null;
    lastView = null;
    secPoints.length = 0;
    pc.etag = null;
    live = { key: null, prices: {}, highs: {}, points: [], logs: [] };
    if (typeof closePosModal === "function" && !$("posModal").hidden) closePosModal();
    document.body.classList.toggle("desk-sim", copyMode());
    document.body.classList.toggle("desk-blofin", ownMode());
    if (window.CTBlofin) window.CTBlofin.clear();
    if (window.CTInversiones) window.CTInversiones.clear();
    if (window.CTScalping) window.CTScalping.clear();
    if (window.CTEspera) window.CTEspera.render(null);
    desk.blofinCompare = null;
    renderDeskBar();
    renderPcControls();
    refreshNow();
  }

  /** Ajustes de realismo de la simulación (lo que mueve el precio una compra grande). */
  function simRealism() {
    const c = (remote && remote.meta && remote.meta.config) || {};
    if (!c.priceImpact) return "";
    const lim = Number(c.maxLiquidityPct) > 0 ? ` y sin pasar del ${String(Math.round(c.maxLiquidityPct * 1000) / 10).replace(".", ",")} % de la liquidez de cada moneda` : "";
    return `, pagando lo que cada compra y venta mueve el precio${lim}`;
  }

  function renderDeskBar() {
    const bar = $("deskBar");
    if (!bar) return;
    if (remote && desk.mode === "main" && n(remote.capital.initial) > 0) desk.mainCap = n(remote.capital.initial);
    document.body.classList.toggle("desk-sim", copyMode());
    document.body.classList.toggle("desk-blofin", ownMode());
    const hasSim = !!desk.shadow || desk.fileOk;
    const hasBlofin = !!desk.blofin || desk.blofinFile;
    const hasBlofin8 = !!desk.blofin8 || desk.blofin8File;
    const hasFer = !!desk.fer || desk.ferFile;
    const hasInv = !!desk.inversiones || desk.inversionesFile;
    const hasScalp = !!desk.scalping || desk.scalpingFile;
    const hasWait = (id) => !!(id === "tendencia" ? desk.trend : desk.waits) || desk[`${id}File`] || desk.mode === id;
    bar.hidden = !WAIT_DESKS.some(hasWait) && !hasSim && !hasBlofin && !hasBlofin8 && !hasFer && !hasInv && !hasScalp && desk.mode === "main";
    if (bar.hidden) return;
    const cap = simCapital();
    const sw = $("deskSwitch");
    const main = sw.querySelector('[data-desk="main"]'), sim = sw.querySelector('[data-desk="sim"]'), bf = sw.querySelector('[data-desk="blofin"]'), bf8 = sw.querySelector('[data-desk="blofin8"]'), fer = sw.querySelector('[data-desk="fer"]'), inv = sw.querySelector('[data-desk="inversiones"]'), sc = sw.querySelector('[data-desk="scalping"]');
    main.textContent = `CON ${nf0.format(desk.mainCap)} $`;
    sim.textContent = `CON ${nf0.format(cap)} $ · SIMULACIÓN`;
    sim.hidden = !hasSim && !simMode();
    for (const id of WAIT_DESKS) {
      const b = sw.querySelector(`[data-desk="${id}"]`), on = desk.mode === id;
      if (!b) continue;
      b.hidden = !hasWait(id);
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
    }
    if (bf) bf.hidden = !hasBlofin && desk.mode !== "blofin";
    if (bf8) bf8.hidden = !hasBlofin8 && desk.mode !== "blofin8";
    if (fer) fer.hidden = !hasFer && !ferMode();
    if (inv) inv.hidden = !hasInv && !invMode();
    if (sc) sc.hidden = !hasScalp && !scalpMode();
    for (const [b, on] of [[main, desk.mode === "main"], [sim, simMode()], [bf, desk.mode === "blofin"], [bf8, desk.mode === "blofin8"], [fer, ferMode()], [inv, invMode()], [sc, scalpMode()]]) {
      if (!b) continue;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
    }
    const big = desk.shadow && desk.shadow.big;
    const ss = $("stratSwitch");
    ss.hidden = !simMode() || !(big || bigMode());
    for (const b of ss.querySelectorAll("[data-strat]")) {
      const on = b.dataset.strat === desk.strat;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
    }
    renderBigButton();
    if (blofinMode()) { setHTML("deskNote", blofinNote()); return; }
    if (invMode()) { setHTML("deskNote", invNote()); return; }
    if (scalpMode()) { setHTML("deskNote", SCALP_NOTE); return; }
    if (waitMode()) { setHTML("deskNote", waitNote(desk.mode === "tendencia" ? desk.trend : desk.waits, remote && remote.waits)); return; }
    if (ferMode()) { setHTML("deskNote", ferNote(desk.fer)); return; }
    if (bigMode()) { setHTML("deskNote", bigNote(big, cap)); return; }
    const c = desk.compare;
    let html = simMode()
      ? `<b class="amber">Simulación con ${nf0.format(cap)} $</b> · mismo motor, mismas reglas y mismos porcentajes que la de verdad, pero puede usar los ${nf0.format(cap)} $${simRealism()}. Copia lo que hagas en «Con ${nf0.format(desk.mainCap)} $».`
      : `<b>Bot de verdad</b> (el que corre en el PC)${desk.waits ? " · «Espera 2 min» y «Caída y rebote» usan las mismas reglas, pero no compran a la primera" : ""}${desk.trend ? " · «Tendencia 3 h» solo compra si la recta de 3 horas sube" : ""}${hasSim ? ` · pulsa «Con ${nf0.format(cap)} $» para ver qué pasaría con ${nf0.format(cap)} $` : ""}${hasBlofin || hasBlofin8 ? " · «BloFin» es la otra estrategia: cobrar la financiación de futuros" : ""}${hasBlofin8 ? " (con BTC, ETH y SOL, o con las 8 monedas que mejor pagan)" : ""}${hasFer ? " · «Fer» son memecoins con lo mejor de Fernando y lo nuestro" : ""}${hasInv ? " · «Inversiones» son fondos, oro, bonos y bitcoin a largo plazo" : ""}${hasScalp ? " · «Scalping» son operaciones cortas en BTC, ETH y SOL" : ""}.`;
    if (c && c.principal && c.sombra) {
      const pct = (x) => (x == null ? "–" : `${sgn(x)}${f2(x)} %`);
      const d = new Date(c.since);
      const since = isNaN(d) ? "" : d.toLocaleString("es-ES", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
      const diff = n(c.sombra.pnl) - n(c.principal.pnl);
      html += `<div class="desk-compare mono">
        <span class="lbl">DESDE ${esc(since)}</span>
        <span>CON ${nf0.format(desk.mainCap)}: <b class="${n(c.principal.pnl) >= 0 ? "pos" : "neg"}">${sgn(n(c.principal.pnl))}${f2(n(c.principal.pnl))} $</b> (${pct(c.principal.pct)})</span>
        <span>CON ${nf0.format(n(c.capital))}: <b class="${n(c.sombra.pnl) >= 0 ? "pos" : "neg"}">${sgn(n(c.sombra.pnl))}${f2(n(c.sombra.pnl))} $</b> (${pct(c.sombra.pct)})</span>
        <span>DIFERENCIA: <b class="${diff >= 0 ? "pos" : "neg"}">${sgn(diff)}${f2(diff)} $</b></span>
      </div>`;
    }
    setHTML("deskNote", html);
  }

  /** Nota de la barra en la mesa BloFin: qué es y cómo va frente a la de memecoins. */
  function blofinNote() {
    let html = bfId() === "blofin8"
      ? `<b class="amber">Mesa BloFin 8 monedas · simulación</b> · la misma estrategia que «BloFin», pero cada semana elige las 8 monedas que mejor han pagado en el último mes (de 25 grandes). En la prueba de 3 años dio 11,6 % al año en el tramo de comprobación, frente al 6,1 % de BTC, ETH y SOL. Precios reales de BloFin, sin dinero ni órdenes.`
      : `<b class="amber">Mesa BloFin · simulación</b> · otra estrategia: compra BTC, ETH y SOL al contado y vende lo mismo en futuros para cobrar la financiación cada 8 h. Precios reales de BloFin, sin dinero ni órdenes.`;
    const c = desk.blofinCompare;
    if (c && c.memecoins && c.blofin) {
      const p = (x) => (x == null ? "–" : `${sgn(x)}${f2(x)} %`);
      const d = new Date(c.since);
      const since = isNaN(d) ? "" : d.toLocaleString("es-ES", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
      const m = c.memecoins, b = c.blofin;
      html += `<div class="desk-compare mono">
        <span class="lbl">DESDE ${esc(since)}</span>
        <span>MEMECOINS: <b class="${n(m.pnl) >= 0 ? "pos" : "neg"}">${sgn(n(m.pnl))}${f2(n(m.pnl))} $</b> (${p(m.pct)}) · ${nf0.format(n(m.closed))} ops</span>
        <span>${bfId() === "blofin8" ? "BLOFIN 8" : "BLOFIN"}: <b class="${n(b.pnl) >= 0 ? "pos" : "neg"}">${sgn(n(b.pnl))}${f2(n(b.pnl))} $</b> (${p(b.pct)}) · ${nf0.format(n(b.closed))} ops</span>
        ${c.blofinFija ? `<span>BLOFIN BTC·ETH·SOL (desde su inicio): <b class="${n(c.blofinFija.pnl) >= 0 ? "pos" : "neg"}">${sgn(n(c.blofinFija.pnl))}${f2(n(c.blofinFija.pnl))} $</b> (${p(c.blofinFija.pct)})</span>` : ""}
      </div>`;
    }
    return html;
  }

  /** Qué es la mesa Fer y cómo va frente a la principal desde el mismo día. */
  function ferNote(f) {
    let html = `<b class="amber">Mesa Fer · simulación</b> · memecoins con nuestra regla más estricta y lo mejor del documento de Fernando: pide vendedores distintos para no caer en monedas de las que no se puede salir, no repite un nombre con el que ya perdió y cobra comisiones más reales. Tiene su propio saldo.`;
    html += `<div class="muted">Ninguna de las dos reglas ha demostrado ganar con el histórico: es una prueba.${f ? ` A las ${nf0.format(n(f.reviewTrades, 30))} ventas, si pierde de media, se apaga sola.` : ""}</div>`;
    if (!f || !f.compare) return html;
    const d = new Date(f.since);
    const since = isNaN(d) ? "" : d.toLocaleString("es-ES", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    const p = (x) => (x == null ? "–" : `${sgn(x)}${f2(x)} %`);
    const side = (name, x) => `<span>${name}: <b class="${n(x.pnl) >= 0 ? "pos" : "neg"}">${sgn(n(x.pnl))}${f2(n(x.pnl))} $</b> (${p(x.pct)}) · ${n(x.closed) === 1 ? "1 venta" : `${nf0.format(n(x.closed))} ventas`}${x.meanPct == null ? "" : `, media ${p(x.meanPct)}`}</span>`;
    return `${html}<div class="desk-compare mono"><span class="lbl">DESDE ${esc(since)}</span>${side("FER", f.compare.fer)}${side("PRINCIPAL", f.compare.principal)}
      <b class="${f.paused ? "amber" : "pos"}">${f.paused ? (f.reviewedAt ? "APAGADA POR EL FRENO DE LAS 30 VENTAS" : "APAGADA") : "EN MARCHA"}</b></div>`;
  }

  /** Qué hace la mesa que compra de otra forma, cómo va frente a la principal y, si espera, qué tiene en espera. */
  function waitNote(w, waits) {
    let html = desk.mode === "espera2"
      ? `<b class="amber">Espera 2 min · simulación</b> · mismas reglas e importes que la principal, pero al dar la señal no compra: a los 2 minutos la vuelve a mirar y compra solo si sigue cumpliendo la regla y va más cara.`
      : desk.mode === "tendencia"
      ? `<b class="amber">Tendencia 3 h · simulación</b> · mismas reglas e importes que la principal y también compra a la primera, pero solo si la recta de tendencia de las últimas 3 horas sube.`
      : `<b class="amber">Caída y rebote · simulación</b> · mismas reglas e importes que la principal, pero al dar la señal no compra: espera a que caiga un 10 % y rebote un 10 %, como mucho 30 minutos.`;
    html += ` Tiene su propio saldo${w ? ` de ${nf0.format(n(w.capital))} $` : ""} y se enciende y apaga con la principal.`;
    const at = (t) => { const d = new Date(t); return isNaN(d) ? "" : d.toLocaleString("es-ES", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); };
    if (w && w.sides) {
      html += `<div class="desk-compare mono"><span class="lbl">DESDE ${esc(at(w.since))}</span>${w.sides.map(x => `<span${x.id === desk.mode ? ` class="me"` : ""}>${esc(x.label.toUpperCase())}: <b class="${n(x.pnl) >= 0 ? "pos" : "neg"}">${sgn(x.pnl)}${f2(x.pnl)} $</b> (${x.pct == null ? "–" : `${sgn(x.pct)}${f2(x.pct)} %`}) · ${n(x.closed) === 1 ? "1 venta" : `${nf0.format(n(x.closed))} ventas`}${n(x.closed) ? `, ${n(x.wins)} con ganancia` : ""}</span>`).join("")}</div>`;
    }
    if (waits) {
      html += `<div class="desk-compare mono"><span>${n(waits.signals) === 1 ? "1 señal" : `${nf0.format(n(waits.signals))} señales`} · ${n(waits.bought) === 1 ? "1 comprada" : `${nf0.format(n(waits.bought))} compradas`} · ${n(waits.skipped) === 1 ? "1 descartada" : `${nf0.format(n(waits.skipped))} descartadas`}</span>
        ${(waits.waiting || []).length ? `<span class="amber">EN ESPERA: ${waits.waiting.map(x => `${esc(x.symbol)} (hasta las ${hhmm(x.dueMs)})`).join(", ")}</span>` : ""}</div>`;
      if ((waits.last || []).length) html += `<div class="muted small">Últimas descartadas: ${waits.last.slice(0, 3).map(x => `${esc(x.symbol)} (${esc(x.why)})`).join(" · ")}</div>`;
    }
    return html;
  }

  const SCALP_NOTE = `<b class="amber">Mesa Scalping · simulación</b> · operaciones cortas, de una hora como mucho, en BTC, ETH y SOL. Busca los patrones de velas de tus láminas y entra solo si el libro de órdenes de BloFin los confirma. Precios reales, sin dinero ni órdenes.`;

  function invNote() {
    const has = window.CTInversiones && window.CTInversiones.data;
    let html = `<b class="amber">Mesa Inversiones · simulación</b> · la parte de inversión del documento de Fernando, copiada tal cual: fondos de bolsa, oro, bonos y bitcoin. Decide una vez al día y es para meses, no para horas. Precios reales, sin dinero ni órdenes.`;
    if (desk.inversionesError) html += `<div class="neg">${esc(desk.inversionesError)}</div>`;
    else if (!has) html += `<div class="muted">Cargando los datos…</div>`;
    return html;
  }

  /** Qué hace la simulación de memecoins grandes, cómo va y qué dio con el histórico. */
  function bigNote(big, cap) {
    let html = `<b class="amber">Memecoins grandes · simulación con ${nf0.format(cap)} $</b> · solo monedas conocidas (BONK, WIF, TRUMP, PENGU…). Compra cuando una cae un 8 % o más en 1 h y el SOL no sube en 24 h. Vende con stop del −20 %, trailing desde +30 % (−5 %) o a las 72 h. Tiene su propio saldo y no copia a la otra.`;
    html += `<div class="muted">En el histórico: +2 % de media por compra en los últimos 6 meses, pero con tan pocas compras (62) que puede ser suerte.</div>`;
    if (!big) return html;
    if (!big.since) return `${html}<div class="desk-compare mono"><b class="amber">PREPARADA, SIN ENCENDER</b></div>`;
    const pnl = n(big.total) - n(big.capital);
    const d = new Date(big.since);
    const since = isNaN(d) ? "" : d.toLocaleString("es-ES", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    return `${html}<div class="desk-compare mono"><span class="lbl">DESDE ${esc(since)}</span>
      <span><b class="${pnl >= 0 ? "pos" : "neg"}">${sgn(pnl)}${f2(pnl)} $</b> (${sgn(pnl)}${f2(pnl / n(big.capital) * 100)} %)</span>
      <span>${n(big.open)} abiertas · ${n(big.closed)} cerradas</span><b class="${big.paused ? "amber" : "pos"}">${big.paused ? "APAGADA" : "EN MARCHA"}</b></div>`;
  }

  /** Mesa con su propio botón de encender y apagar: Fer o memecoins grandes. */
  const switchable = () => (ferMode() ? { info: desk.fer, name: "la mesa Fer" } : bigMode() ? { info: desk.shadow && desk.shadow.big, name: "memecoins grandes" } : null);

  function renderBigButton() {
    const b = $("btnBig"), t = switchable(), big = t && t.info;
    b.hidden = !big || !pcLive() || !pcConfig().token;
    if (b.hidden || b.disabled) return;
    b.textContent = `${big.paused ? "▶ Encender" : "⏻ Apagar"} ${t.name}`;
    b.classList.toggle("btn-green", !!big.paused);
    b.classList.toggle("btn-amber-o", !big.paused);
  }

  async function toggleBig() {
    const t = switchable(), big = t && t.info, b = $("btnBig");
    if (!big || b.disabled) return;
    b.disabled = true;
    b.textContent = "…";
    try {
      const r = await pcApi("POST", "/api/control", { action: big.paused ? "resume" : "pause" });
      if (!r.ok) throw new Error(r.body.error || `HTTP ${r.status}`);
      big.paused = !!r.body.paused;
      if (!big.paused && !big.since) big.since = r.body.pausedChangedAt;
      pc.etag = null;
      b.disabled = false;
      renderDeskBar();
      refreshNow();
    } catch (err) {
      pushDiag("BIG_TOGGLE_FAIL", String(err));
      b.textContent = "No se pudo; toca para reintentar";
      b.disabled = false;
    }
  }

  function render() {
    if (PAGE) {
      if (remote && !ownMode()) { lastView = computeView(); renderPm(); }
      return;
    }
    renderDeskBar();
    if (window.CTEspera) window.CTEspera.render((desk.mode === "main" && remote && remote.espera) || null);
    if (!remote || ownMode()) return;
    const v = computeView();
    renderHeader(v);
    renderSentinel(v);
    renderBalance(v);
    renderCounters(v);
    renderAgents(v);
    renderChart(v);
    renderDex(v);
    renderOps(v);
    renderCapital(v);
    renderLog();
    renderEngine();
    renderPosModal(v);
  }

  function renderHeader(v) {
    const s = remote, c = cfg();
    const floor = n(s.capital.protectionFloor), aug = n(s.capital.augmentedCapital);
    const chip = $("guardChip");
    if (s.stormMode.active) {
      chip.className = "chip chip-red mono";
      setText("guardText", `TORMENTA ACTIVA · compras bloqueadas · Suelo ${nf0.format(floor)} $`);
    } else if (v.balance < floor * 1.03) {
      chip.className = "chip chip-amber mono";
      setText("guardText", `GUARDIA ALERTA · Saldo cerca del suelo ${nf0.format(floor)} $`);
    } else {
      chip.className = "chip chip-ghost mono";
      setText("guardText", `GUARDIA OK · Suelo ${nf0.format(floor)} $ / Tope ${nf0.format(aug)} $`);
    }
    chip.querySelector("i").className = s.stormMode.active ? "dot-bad" : (v.balance < floor * 1.03 ? "dot-warn" : "dot-ok");
    setText("feedSizing", `${nf0.format(c.allocPct * 100)}%`);
    setText("feedMaxPos", c.maxOpenPositions);
    setText("feedPoll", `${POLL_MS / 1000}s`);
    setText("rulesLine", `Vol1h ≥ ${nf0.format(c.minVolume1hUsd / 1000)}k · Liq ≥ ${nf0.format(c.minLiquidityUsd / 1000)}k · Base ${nf0.format(c.allocPct * 100)}% · SL -${nf0.format(c.stopLossPct * 100)}% · Trail +${nf0.format(c.trailActivatePct * 100)}%/-${nf0.format(c.trailRetracePct * 100)}%`);
  }

  function renderSentinel(v) {
    const s = remote, st = s.stormMode, c = cfg();
    const floor = n(s.capital.protectionFloor), aug = n(s.capital.augmentedCapital);
    $("sentinelDot").className = st.active ? "dot-bad" : "dot-ok";
    document.querySelector(".sentinel").classList.toggle("storm", !!st.active);
    setText("sentinelState", st.active ? "TORMENTA ACTIVA" : "VIGILANCIA PREVENTIVA");
    // Regla de salida: balance de las últimas N ficticias vendidas (nueva) o % de acierto en N (antigua).
    const nExit = n(st.exitTrades);
    const w = st.window || { count: 0, pnl: 0 };
    const exitRule = nExit > 0
      ? `hasta que las últimas ${nExit} compras ficticias vendidas sumen en positivo`
      : `hasta lograr ≥ ${nf0.format(c.stormExitWinRate * 100)} % de acierto en ${st.windowSize} operaciones ficticias`;
    setText("sentinelDesc", st.active
      ? `Compras reales bloqueadas: el saldo perforó el suelo de ${f2(floor)} $. Bot 7 opera en sombra ${exitRule}. ${st.lastEvaluation || ""}`
      : `Cortafuegos armado: si el saldo cae por debajo de ${f2(floor)} $ (−${nf0.format(c.drawdownLimitPct * 100)} % del capital de trabajo ${f2(aug)} $) se bloquean las compras y Bot 7 opera en sombra ${exitRule}.`);
    if (nExit > 0) {
      setText("tShadowOps", `${n(w.count)} / ${nExit}`);
      setText("tShadowWr", `${sgn(n(w.pnl))}${f2(n(w.pnl))} $`);
      $("tShadowWr").previousElementSibling.textContent = "BALANCE SOMBRA";
    } else {
      setText("tShadowOps", `${n(st.fictionalCount)} / ${st.windowSize}`);
      setText("tShadowWr", `${f1(st.fictionalWinRate)} %`);
      $("tShadowWr").previousElementSibling.textContent = "WIN RATE SOMBRA";
    }
    const margin = v.balance - floor;
    setText("tMargin", `${sgn(margin)}${f2(margin)} $`, margin >= 0 ? "up" : "down");
    $("tMargin").className = `val mono ${margin >= 0 ? "pos" : "neg"}`;
    setText("tAug", `${f2(aug)} $`);
  }

  function renderBalance(v) {
    const s = remote;
    const bal = $("balance");
    tweenNumber(bal, v.balance, f2);
    const pnl = v.balance - v.initial;
    const pct = v.initial ? (pnl / v.initial) * 100 : 0;
    bal.parentElement.classList.toggle("down", pnl < 0);
    $("pnlBox").classList.toggle("down", pnl < 0);
    setText("pnlLine", `${pnl >= 0 ? "▲" : "▼"} ${sgn(pnl)}${f2(pnl)} $ ${sgn(pct)}${f2(pct)} %`, pnl >= 0 ? "up" : "down");
    $("pnlLine").className = `mono pnl ${pnl >= 0 ? "pos" : "neg"}`;
    setText("cash", f2(v.cash));
    setText("invested", f2(v.invested), "up");
    setText("initial", f2(v.initial));
    setText("peak", f2(v.peak));
    const tick = Math.max(Date.parse(s.meta.updatedAt) || 0, net.price.lastOk || 0);
    setText("lastTick", tick ? hhmmss(tick) : "--:--:--");
  }

  function renderCounters(v) {
    const s = remote;
    const C = 2 * Math.PI * 32;
    $("donutFg").setAttribute("stroke-dasharray", `${(v.winRate / 100) * C} ${C}`);
    $("donutFg").style.opacity = v.closed.length ? 1 : 0;
    document.querySelector(".donut-bg").style.opacity = v.closed.length ? 0.85 : 0.2;
    setText("donutLabel", `${f1(v.winRate)} %`);
    setText("kWins", v.wins);
    setText("kTotal", v.closed.length);
    setText("kClosedOpen", `${v.closed.length} cerradas · ${s.positions.length} abiertas`);
    setText("kScanned", nf0.format(n(s.counters.scannedPairs)), "up");
    setText("kFiltered", nf0.format(n(s.counters.filteredPairs)), "up");
    setText("kPf", v.profitFactor == null ? "–" : (v.profitFactor === Infinity ? "∞" : f2(v.profitFactor)));
    $("kPf").className = `kv mono ${v.profitFactor != null && v.profitFactor >= 1 ? "pos" : "neg"}`;
    setText("kExp", v.expectancy == null ? "–" : `${sgn(v.expectancy)}${f2(v.expectancy)} $`);
    $("kExp").className = `kv mono ${n(v.expectancy) >= 0 ? "pos" : "neg"}`;
    setText("kDd", `-${f1(v.maxDd)} %`);
    setText("kCosts", `${f2(v.costs)} $`);
  }

  function lastLogOf(agent) {
    const all = mergedLogs();
    return all.find(l => l.agent === agent);
  }

  function renderAgents(v) {
    const s = remote, k = s.counters;
    const byId = Object.fromEntries(s.agents.map(a => [a.id, a]));
    const buys = s.trades.filter(t => !t.fictional).length + s.positions.length;
    const sells = s.trades.filter(t => !t.fictional).length;
    const spec = {
      SCOUT: [nf0.format(n(k.scannedPairs)), "pares escaneados"],
      FILTER: [`${nf0.format(n(k.filteredPairs))} / ${nf0.format(Math.max(0, n(k.scannedPairs) - n(k.filteredPairs)))}`, "pasan / descartados"],
      ANALYST: [nf0.format(n(byId.ANALYST && byId.ANALYST.count)), "candidatos puntuados"],
      EXECUTOR: [`${buys} / ${sells}`, "compras / ventas"],
      RISK: [nf0.format(n(byId.RISK && byId.RISK.count)), "stops y trailings"],
      LOGGER: [nf0.format(s.logs.length), "líneas auditadas"],
      BOT7_STORM: [s.stormMode.active ? "TORMENTA" : "GUARDIA", `suelo ${nf0.format(n(s.capital.protectionFloor))} $ / tope ${nf0.format(n(s.capital.augmentedCapital))} $`]
    };
    const html = AGENTS.map(id => {
      const a = byId[id] || { name: id, summary: "" };
      const last = lastLogOf(id);
      const lastTxt = id === "BOT7_STORM"
        ? (s.stormMode.lastEvaluation || a.summary)
        : (last ? `${hhmm(last.timestamp)} ${last.message}` : a.summary);
      const name = id === "BOT7_STORM" ? "SENTINEL · BOT 7" : a.name;
      return `<div class="agent ${id === "BOT7_STORM" ? "sentinel-card" : ""}">
        <div class="name"><i class="bg-${id}"></i><span>${esc(name)}</span></div>
        <div class="num">${esc(spec[id][0])}</div>
        <div class="sub">${esc(spec[id][1])}</div>
        <div class="last" title="${esc(lastTxt)}">${esc(lastTxt)}</div>
      </div>`;
    }).join("");
    setHTML("agentsGrid", html);
    const lastAct = mergedLogs()[0];
    setText("lastActivity", lastAct ? hhmmss(lastAct.timestamp) : "–");
  }

  // ---- curva de capital (canvas nítido con devicePixelRatio)
  let lastView = null;
  function renderChart(v) {
    lastView = v;
    const s = remote;
    setText("chartSub", `BASE ${nf0.format(v.initial)} $ · SUELO ${nf0.format(n(s.capital.protectionFloor))} $ · CAP. DE TRABAJO ${nf0.format(n(s.capital.augmentedCapital))} $`);
    const canvas = $("equityCanvas");
    const box = canvas.parentElement;
    const dpr = window.devicePixelRatio || 1;
    const W = box.clientWidth, H = box.clientHeight;
    if (!W || !H) return;
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const now = srvNow();
    const all = v.curve.slice();
    const first = all.length ? all[0].t : now;
    // Ventana visible: la del selector (5M, 15M…) o la del zoom (rueda, pellizco, arrastrar).
    let t0, t1;
    if (ui.eq) { t1 = now - ui.eq.back; t0 = t1 - ui.eq.span; }
    else { t1 = now; t0 = ui.chartMin ? now - ui.chartMin * 60e3 : Math.min(first, now - 60e3); }
    const before = all.filter(p => p.t < t0);
    let pts = all.filter(p => p.t >= t0 && p.t <= t1);
    if (before.length) pts.unshift(Object.assign({}, before[before.length - 1], { t: t0, live: true }));
    const after = all.find(p => p.t > t1);
    if (!pts.length) pts = (before.length ? before : all).slice(-1);
    // Con muchos puntos por segundo, se aclaran los "en vivo" para no saturar el dibujo.
    const maxPts = Math.max(200, Math.floor((box.clientWidth || 800) * 1.5));
    if (pts.length > maxPts) {
      const step = Math.ceil(pts.length / maxPts);
      pts = pts.filter((p, i) => !p.live || i % step === 0 || i === pts.length - 1);
    }
    const last = pts[pts.length - 1];
    const following = !ui.eq || ui.eq.back === 0;
    // Último punto siempre "ahora" con el saldo vivo (si se está mirando el presente)
    if (following && last && now - last.t > 500) pts.push({ t: now, equity: v.balance, floor: last.floor, live: true });
    else if (!following && after) pts.push(Object.assign({}, after, { live: true }));

    const floorNow = n(s.capital.protectionFloor);
    // La altura se ajusta al saldo visible; con «Niveles» entran también el suelo y el capital inicial.
    const visible = pts.filter(p => p.t <= t1);
    const vals = visible.map(p => p.equity).concat(ui.eqLevels ? visible.map(p => p.floor || floorNow).concat([v.initial]) : []);
    let minV = Math.min(...vals), maxV = Math.max(...vals);
    const padV = Math.max((maxV - minV) * 0.12, Math.abs(maxV) * 0.0004, 0.02);
    minV -= padV; maxV += padV;
    const L = 52, R = 14, T = 12, B = 24;
    const pw = W - L - R, ph = H - T - B;
    eqWin = { t0, t1, now, first, W, L, pw };
    const X = (t) => L + ((t - t0) / (t1 - t0)) * pw;
    const Y = (val) => T + ph - ((val - minV) / (maxV - minV)) * ph;
    const yDec = maxV - minV < 2 ? 2 : maxV - minV < 20 ? 1 : 0;
    const fmtY = (val) => val.toLocaleString("es-ES", { minimumFractionDigits: yDec, maximumFractionDigits: yDec });
    const spanMin = (t1 - t0) / 60e3;

    ctx.font = "10px ui-monospace, Menlo, Consolas, monospace";
    ctx.fillStyle = "#6b7789";
    ctx.strokeStyle = "rgba(255,255,255,0.05)";
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const val = minV + ((maxV - minV) * i) / 4;
      const y = Math.round(Y(val)) + 0.5;
      ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(W - R, y); ctx.stroke();
      ctx.fillText(`${fmtY(val)} $`, 4, y + 3);
    }
    const ticks = Math.max(2, Math.min(7, Math.floor(pw / 90)));
    for (let i = 0; i <= ticks; i++) {
      const t = t0 + ((t1 - t0) * i) / ticks;
      const x = X(t);
      const label = spanMin <= 20 ? hhmmss(t) : hhmm(t);
      const lw = ctx.measureText(label).width;
      ctx.fillText(label, Math.min(W - R - lw, Math.max(L - lw / 2, x - lw / 2)), H - 6);
    }
    // Niveles fuera de la altura visible: etiqueta en el borde con flecha.
    let edgeUp = 0, edgeDown = 0;
    const edge = (val, txt, color) => {
      if (val >= minV && val <= maxV) return false;
      const up = val > maxV;
      const lbl = `${up ? "▲" : "▼"} ${txt}`;
      ctx.fillStyle = color;
      ctx.fillText(lbl, W - R - ctx.measureText(lbl).width - 2, up ? T + 26 + 12 * edgeUp++ : T + ph - 4 - 12 * edgeDown++);
      return true;
    };
    // inicial
    ctx.save();
    if (!edge(v.initial, `inicial ${nf0.format(v.initial)} $`, "#8492a6")) {
      ctx.setLineDash([2, 4]);
      ctx.strokeStyle = "rgba(200,210,225,0.35)";
      ctx.beginPath(); ctx.moveTo(L, Y(v.initial)); ctx.lineTo(W - R, Y(v.initial)); ctx.stroke();
      ctx.fillStyle = "#8492a6";
      ctx.fillText(`inicial ${nf0.format(v.initial)} $`, W - R - 80, Y(v.initial) - 5);
    }
    edge(last ? (last.floor || floorNow) : floorNow, `suelo ${nf0.format(last ? (last.floor || floorNow) : floorNow)} $`, "rgba(245,176,65,0.9)");
    // Lo que sigue se recorta al área de la gráfica (con zoom hay trazos que se salen).
    ctx.beginPath(); ctx.rect(L, T - 2, pw, ph + 4); ctx.clip();
    // suelo
    ctx.setLineDash([6, 5]);
    ctx.strokeStyle = "rgba(245,176,65,0.75)";
    ctx.beginPath();
    pts.forEach((p, i) => { const y = Y(p.floor || floorNow); if (i) ctx.lineTo(X(p.t), y); else ctx.moveTo(X(p.t), y); });
    ctx.stroke();
    ctx.setLineDash([]);
    // área + línea de saldo
    const grad = ctx.createLinearGradient(0, T, 0, T + ph);
    grad.addColorStop(0, "rgba(74,222,128,0.16)");
    grad.addColorStop(1, "rgba(74,222,128,0)");
    ctx.beginPath();
    pts.forEach((p, i) => { if (i) ctx.lineTo(X(p.t), Y(p.equity)); else ctx.moveTo(X(p.t), Y(p.equity)); });
    ctx.lineTo(X(pts[pts.length - 1].t), T + ph);
    ctx.lineTo(X(pts[0].t), T + ph);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.beginPath();
    pts.forEach((p, i) => { if (i) ctx.lineTo(X(p.t), Y(p.equity)); else ctx.moveTo(X(p.t), Y(p.equity)); });
    ctx.strokeStyle = "#4ade80";
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.stroke();
    // puntos de ciclo del worker
    pts.forEach((p, i) => {
      if (p.live) return;
      const up = i === 0 || p.equity >= pts[i - 1].equity;
      ctx.beginPath();
      ctx.arc(X(p.t), Y(p.equity), 3.2, 0, Math.PI * 2);
      ctx.fillStyle = up ? "#4ade80" : "#f87171";
      ctx.fill();
    });
    ctx.restore();
    if (!following) {
      ctx.fillStyle = "#8492a6";
      const msg = "mirando el pasado · doble toque o ⟲ para volver";
      ctx.fillText(msg, L + 4, T + 10);
      return;
    }
    // línea vertical "ahora" con el reloj por segundos
    const lp = pts[pts.length - 1];
    const nx = X(lp.t);
    ctx.save();
    ctx.setLineDash([2, 3]);
    ctx.strokeStyle = "rgba(74,222,128,0.35)";
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(nx, T); ctx.lineTo(nx, T + ph); ctx.stroke();
    ctx.restore();
    const nowLbl = hhmmss(now);
    ctx.font = "bold 10px ui-monospace, Menlo, Consolas, monospace";
    const nlw = ctx.measureText(nowLbl).width + 10;
    ctx.fillStyle = "rgba(74,222,128,0.15)";
    ctx.fillRect(nx - nlw, T, nlw, 15);
    ctx.fillStyle = "#4ade80";
    ctx.fillText(nowLbl, nx - nlw + 5, T + 11);
    // halo que late cada segundo
    const beat = Math.floor(now / 1000) % 2 ? 0.35 : 1;
    ctx.beginPath();
    ctx.arc(nx, Y(lp.equity), 4 + 6 * (1 - beat), 0, Math.PI * 2);
    ctx.fillStyle = `rgba(74,222,128,${0.25 * beat})`;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(nx, Y(lp.equity), 4, 0, Math.PI * 2);
    ctx.fillStyle = "#0a0e15";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = v.balance >= v.initial ? "#4ade80" : "#f87171";
    ctx.stroke();
  }

  // ---- rendimiento por DEX
  function dexLookup() {
    const map = {};
    const s = remote;
    for (const p of allPositions()) if (p.pairAddress && p.dexId) map[p.pairAddress] = p.dexId;
    const cands = (s.workerTelemetry && s.workerTelemetry.candidateSample) || [];
    for (const c of cands) if (c.pairAddress && c.dexId) map[c.pairAddress] = c.dexId;
    return (x) => x.dexId || map[x.pairAddress] || "otro";
  }

  function renderDex(v) {
    const dexOf = dexLookup();
    const agg = {};
    for (const t of v.closed) {
      const d = dexOf(t);
      agg[d] = agg[d] || { n: 0, w: 0, closed: 0, pnl: 0 };
      agg[d].n++; agg[d].closed++; agg[d].pnl += n(t.pnlNet);
      if (n(t.pnlNet) > 0) agg[d].w++;
    }
    for (const p of v.pos) {
      const d = dexOf(p);
      agg[d] = agg[d] || { n: 0, w: 0, closed: 0, pnl: 0 };
      agg[d].n++; agg[d].pnl += p.pnl;
    }
    const rows = Object.entries(agg).sort((a, b) => b[1].pnl - a[1].pnl);
    const maxAbs = Math.max(1, ...rows.map(([, a]) => Math.abs(a.pnl)));
    setText("dexTop", rows.length ? `TOP: ${rows[0][0].toUpperCase()}` : "–");
    setHTML("dexList", rows.length ? rows.map(([d, a]) => {
      const wr = a.closed ? Math.round((a.w / a.closed) * 100) : 0;
      return `<div class="dex-item">
        <div class="dex-top"><span><b>${esc(d)}</b> <span class="muted">(${a.n}t · WR ${wr}%)</span></span><span class="${a.pnl >= 0 ? "pos" : "neg"}">${sgn(a.pnl)}${f2(a.pnl)} $</span></div>
        <div class="dex-bar"><div style="width:${Math.max(3, (Math.abs(a.pnl) / maxAbs) * 100).toFixed(1)}%;background:${a.pnl >= 0 ? "var(--green)" : "var(--red)"}"></div></div>
      </div>`;
    }).join("") : `<div class="muted small">Aún no hay operaciones que atribuir.</div>`);
  }

  // ---- operaciones: las 10 últimas en el resumen y todas las ventas, con filtros, en su ventana
  const LAST_OPS = 10;
  const stCls = (st) => st === "ABIERTA" ? "st-open" : st === "TRAILING" ? "st-trail" : st === "STOP" ? "st-stop" : st.includes("PEND") ? "st-pend" : "st-grey";
  const EXIT_NAMES = { STOP_LOSS: "STOP", TRAILING_STOP: "TRAILING", MAX_HOLD: "TOPE", MANUAL: "MANUAL" };
  /** Hora de una operación; si no es de hoy, con el día delante. */
  function whenTxt(d) {
    const x = toDate(d);
    if (!d || isNaN(x)) return "–";
    return x.getTime() >= startOfToday() ? hhmm(x) : `${x.toLocaleDateString("es-ES", { day: "numeric", month: "short" })} ${hhmm(x)}`;
  }
  function saleRow(t, id, dexOf) {
    return {
      id, when: t.time, sym: t.symbol || String(t.pair || "").split("/")[0], url: t.url, dex: dexOf(t), star: isStar(t),
      invested: n(t.entryAmount), net: n(t.pnlNet), pct: n(t.pnlPct), costs: n(t.fees) + n(t.slippage),
      status: t.fictional ? "SOMBRA" : (EXIT_NAMES[t.exitReason] || "CERRADA"),
      open: false, key: t.id, why: `${t.ruleLabel ? `Regla ${t.ruleLabel} · ` : ""}${t.reason || ""}${t.openedAt ? ` · comprada ${whenTxt(t.openedAt)}` : ""}`
    };
  }
  function opRowHtml(r) {
    const u = safeUrl(r.url);
    const symTxt = `${r.star ? "⭐ " : ""}${r.sym}`;
    const tok = u ? `<a href="${esc(u)}" target="_blank" rel="noopener"><b>${esc(symTxt)}</b></a>` : `<b>${esc(symTxt)}</b>`;
    const cls = r.net >= 0 ? "pos" : "neg";
    return `<tr class="op-row" ${r.open ? "data-pos" : "data-trade"}="${esc(r.key)}" title="Ver la ficha de la operación">
        <td class="c-id"><b>OP${String(r.id).padStart(3, "0")}</b></td>
        <td class="c-time">${esc(whenTxt(r.when))}</td>
        <td class="c-tok">${tok}</td>
        <td class="c-dex muted">${esc(r.dex)}</td>
        <td class="c-inv">${f2(r.invested)}</td>
        <td class="c-net ${cls}">${sgn(r.net)}${f2(r.net)}</td>
        <td class="c-pct ${cls}">${sgn(r.pct)}${f1(r.pct)} %</td>
        <td class="c-cost muted">${f2(r.costs)}</td>
        <td class="c-st"><span class="st ${stCls(r.status)}">${esc(r.status)}</span></td>
        <td class="why">${esc(r.why)}</td>
      </tr>`;
  }
  /** Las últimas 10, sin filtros: primero lo que sigue abierto y después las ventas, de la más nueva a la más antigua. */
  function renderOps(v) {
    const dexOf = dexLookup();
    const closedAll = remote.trades;
    const open = [...v.pos, ...v.fpos].map((p, i) => ({
      id: closedAll.length + i + 1,
      when: p.openedAt, sym: p.symbol || String(p.pair || "").split("/")[0], url: p.url, dex: dexOf(p), star: isStar(p),
      invested: n(p.cost), net: p.pnl, pct: p.pct, costs: n(p.feeIn) + n(p.slippageIn),
      status: p.fictional ? "SOMBRA" : p.status, open: true, key: p.id,
      why: p.status.includes("PEND")
        ? `${p.status === "STOP PEND." ? `Precio ${fmtPrice(p.livePrice)} bajo el stop ${fmtPrice(p.stopLvl)}` : `Precio ${fmtPrice(p.livePrice)} bajo el trailing ${fmtPrice(p.trailLvl)}`} · cierre en el próximo ciclo del worker.`
        : `${p.ruleLabel ? `Regla ${p.ruleLabel} · ` : ""}Entrada ${fmtPrice(p.entryPrice)} · ahora ${fmtPrice(p.livePrice)}${p.liveTs ? " (en vivo)" : ""} · máx ${fmtPrice(p.high)} · ${p.trailing ? `trailing ${fmtPrice(p.trailLvl)}` : `stop ${fmtPrice(p.stopLvl)}`}`
    }));
    const total = open.length + closedAll.length;
    const rows = [...open, ...closedAll.slice(0, Math.max(0, LAST_OPS - open.length)).map((t, i) => saleRow(t, closedAll.length - i, dexOf))].slice(0, LAST_OPS);
    setText("opsCount", total > rows.length ? `ÚLTIMAS ${rows.length} DE ${total}` : `${total} EN TOTAL`);
    setHTML("opsBody", rows.length ? rows.map(opRowHtml).join("") : `<tr><td colspan="10" class="muted">Todavía no hay operaciones en esta cartera.</td></tr>`);
    $("btnMoreOps").hidden = !closedAll.length;
    renderSales();
  }

  // Ventana «Ventas»: todas las que guarda el bot, con filtros que se combinan entre sí.
  const NO_FILTERS = { days: "all", res: "all", why: "all", rule: "all", q: "", sort: "new" };
  const sf = Object.assign({}, NO_FILTERS);
  const saleRes = (t) => (n(t.pnlNet) > 0 ? "win" : "loss");
  const saleWhy = (t) => EXIT_NAMES[t.exitReason] || "OTRO";
  const saleRule = (t) => t.ruleLabel || "Sin regla";
  /** Ventas que pasan los filtros. skip: filtro que no se aplica (para contar lo que saldría con cada opción). */
  function salesList(skip) {
    const from = { today: startOfToday(), 7: Date.now() - 7 * V.DAY, 30: Date.now() - 30 * V.DAY }[sf.days] || 0;
    const q = sf.q.trim().toLowerCase();
    return remote.trades.filter(t => !t.fictional
      && (skip === "days" || !from || Date.parse(t.time) >= from)
      && (skip === "res" || sf.res === "all" || saleRes(t) === sf.res)
      && (skip === "why" || sf.why === "all" || saleWhy(t) === sf.why)
      && (skip === "rule" || sf.rule === "all" || saleRule(t) === sf.rule)
      && (!q || `${t.symbol || ""} ${t.pair || ""}`.toLowerCase().includes(q)));
  }
  function renderSales() {
    if ($("salesModal").hidden || !remote) return;
    const all = remote.trades.filter(t => !t.fictional);
    const seg = (key, opts) => {
      const base = salesList(key), of = { res: saleRes, why: saleWhy, rule: saleRule }[key];
      setHTML(`sf-${key}`, opts.map(([k, label]) => {
        const c = !of ? "" : ` <i>${k === "all" ? base.length : base.filter(t => of(t) === k).length}</i>`;
        return `<button data-k="${esc(k)}"${sf[key] === k ? ' class="on" aria-pressed="true"' : ""}>${esc(label)}${c}</button>`;
      }).join(""));
    };
    const present = (of) => [...new Set(all.map(of))];
    seg("days", [["all", "TODO"], ["today", "HOY"], ["7", "7 DÍAS"], ["30", "30 DÍAS"]]);
    seg("res", [["all", "TODAS"], ["win", "GANADORAS"], ["loss", "PERDEDORAS"]]);
    const whys = ["TRAILING", "STOP", "TOPE", "MANUAL", "OTRO"].filter(w => present(saleWhy).includes(w) || sf.why === w);
    seg("why", [["all", "TODOS"], ...whys.map(w => [w, w])]);
    const rules = present(saleRule).sort();
    $("sfRuleRow").hidden = rules.length < 2 && sf.rule === "all";
    seg("rule", [["all", "TODAS"], ...rules.map(r => [r, r.toUpperCase()])]);
    seg("sort", [["new", "RECIENTES"], ["best", "MEJORES"], ["worst", "PEORES"]]);
    const filtered = Object.keys(NO_FILTERS).some(k => k !== "sort" && sf[k] !== NO_FILTERS[k]);
    $("sfClear").hidden = !filtered;
    $("sfCsv").hidden = !all.length;

    const list = salesList();
    if (sf.sort !== "new") list.sort((a, b) => (sf.sort === "best" ? -1 : 1) * (n(a.pnlNet) - n(b.pnlNet)));
    const net = list.reduce((a, t) => a + n(t.pnlNet), 0), wins = list.filter(t => n(t.pnlNet) > 0).length;
    setHTML("salesSum", list.length ? `<b>${list.length}${list.length < all.length ? ` de ${all.length}` : ""} venta${all.length === 1 ? "" : "s"}</b><b class="${net >= 0 ? "pos" : "neg"}">${sUsd(net)}</b><span class="muted">${f1(wins / list.length * 100)} % de acierto (${wins} de ${list.length})</span>` : "");
    const kept = n(remote.counters && remote.counters.closedTrades);
    setText("salesNote", kept > all.length ? `Se guardan aquí las ${all.length} ventas más recientes, de ${kept}.` : "");
    const dexOf = dexLookup(), idOf = new Map(remote.trades.map((t, i) => [t, remote.trades.length - i]));
    setHTML("salesBody", list.length ? list.map(t => opRowHtml(saleRow(t, idOf.get(t), dexOf))).join("")
      : `<tr><td colspan="10" class="muted">${all.length ? "Ninguna venta cumple estos filtros." : "Todavía no hay ventas en esta cartera."}</td></tr>`);
  }
  function openSales() {
    $("salesModal").hidden = false;
    document.body.classList.add("sheet-open");
    renderSales();
    $("salesModal").querySelector(".modal-card").scrollTop = 0;
  }
  function closeSales() {
    $("salesModal").hidden = true;
    if ($("posModal").hidden && ![...document.querySelectorAll(".sheet")].some(x => !x.hidden)) document.body.classList.remove("sheet-open");
  }

  // ---- capital de un vistazo (capital de trabajo, margen antes de tormenta, total, líquido, invertido, hoy y fichas por posición)
  const priceHist = {};          // addr -> [{t, p}] para el mini gráfico de cada ficha
  const usd = (v) => `${f2(v)} $`;
  const sUsd = (v) => `${sgn(v)}${f2(v)} $`;
  const sPct = (v) => `${sgn(v)}${f2(v)} %`;
  function startOfToday() { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); }

  function dayStats(v) {
    const s = remote, t0 = startOfToday();
    // Saldo al empezar el día: último punto de la curva antes de las 00:00; si no hay, el primero de hoy; si no, el inicial.
    const curve = s.equityCurve.map(p => ({ t: Date.parse(p.time), e: n(p.equity) })).filter(p => isFinite(p.t));
    const before = curve.filter(p => p.t < t0);
    const startEq = before.length ? before[before.length - 1].e : (curve.length ? curve[0].e : v.initial);
    const startIsInitial = !before.length && (!curve.length || s.meta.rangeStart && Date.parse(s.meta.rangeStart) >= t0);
    const base = startIsInitial ? v.initial : startEq;
    const today = v.closed.filter(t => Date.parse(t.time) >= t0);
    const realized = today.reduce((a, t) => a + n(t.pnlNet), 0);
    const unrealized = v.pos.reduce((a, p) => a + p.pnl, 0);
    const wins = today.filter(t => n(t.pnlNet) > 0).length;
    const best = today.reduce((b, t) => (!b || n(t.pnlNet) > n(b.pnlNet) ? t : b), null);
    const worst = today.reduce((b, t) => (!b || n(t.pnlNet) < n(b.pnlNet) ? t : b), null);
    const pnl = v.balance - base;
    return { base, pnl, pct: base ? (pnl / base) * 100 : 0, realized, unrealized, ops: today.length, wins, best, worst };
  }

  function tokenHue(sym) {
    let h = 0;
    for (const ch of String(sym)) h = (h * 31 + ch.charCodeAt(0)) % 360;
    return h;
  }

  function sparkline(points, up) {
    if (!points || points.length < 2) return `<svg class="spark" viewBox="0 0 80 22"><line x1="0" y1="11" x2="80" y2="11" class="spark-flat"/></svg>`;
    const ps = points.map(p => p.p);
    const min = Math.min(...ps), max = Math.max(...ps), span = max - min || 1;
    const d = ps.map((p, i) => `${((i / (ps.length - 1)) * 80).toFixed(1)},${(20 - ((p - min) / span) * 18).toFixed(1)}`).join(" ");
    return `<svg class="spark" viewBox="0 0 80 22" preserveAspectRatio="none"><polyline points="${d}" class="${up ? "spark-up" : "spark-down"}"/></svg>`;
  }

  function renderCapital(v) {
    const s = remote;
    const total = v.balance, cash = v.cash, inv = Math.max(0, total - cash);
    const vault = n(s.capital && s.capital.vault), vaultCap = n(s.capital && s.capital.vaultCap);
    const totalPnl = total + vault - v.initial, totalPct = v.initial ? (totalPnl / v.initial) * 100 : 0;
    const d = dayStats(v);
    const aug = Math.max(n(s.capital.augmentedCapital), v.initial);
    const floor = n(s.capital.protectionFloor);

    const totEl = $("capTotal");
    tweenNumber(totEl, total, (x) => `${f2(x)} $`);
    totEl.classList.toggle("neg", totalPnl < 0);
    totEl.classList.toggle("pos", totalPnl >= 0);
    setText("capTotalSub", `${totalPnl >= 0 ? "▲" : "▼"} ${sUsd(totalPnl)} (${sPct(totalPct)}) desde ${f2(v.initial)} $${vault > 0 ? " (con baúl)" : ""}`);
    $("capTotalSub").className = `cap-sub mono ${totalPnl >= 0 ? "pos" : "neg"}`;

    setText("capVault", usd(vault));
    const hasVault = s.capital && s.capital.vaultCap !== undefined;
    setText("capVaultSub", !hasVault
      ? "el motor del PC aún no lo aplica"
      : vaultCap > 0
        ? `lo que pasa de ${f2(vaultCap)} $ tras cada venta · total ${f2(total + vault)} $`
        : "sin tope: todo se vuelve a jugar");
    const cashPct = total ? (cash / total) * 100 : 100;
    setText("capCash", usd(cash), "up");
    setText("capCashPct", `${f1(cashPct)} % del total`);
    setText("capInv", usd(inv), "up");
    const openPnl = v.pos.reduce((a, p) => a + p.pnl, 0);
    setText("capInvSub", `${v.pos.length} ${v.pos.length === 1 ? "posición" : "posiciones"} · ${sUsd(openPnl)} latente`);
    $("capInvSub").className = `cap-sub mono ${openPnl >= 0 ? "pos" : "neg"}`;
    $("capBarCash").style.width = `${cashPct.toFixed(1)}%`;
    $("capBarInv").style.width = `${(100 - cashPct).toFixed(1)}%`;

    setText("capAug", usd(aug));
    const toAug = total - aug;
    setText("capAugSub", `${toAug >= 0 ? "en máximos" : `${sUsd(toAug)} para volver a subir`} · suelo ${f2(floor)} $`);
    $("capAugSub").className = `cap-sub mono ${toAug >= 0 ? "pos" : "muted"}`;

    // Margen hasta el suelo: lo que aún se puede perder antes de que salte el modo tormenta.
    const margin = total - floor, storm = !!(s.stormMode && s.stormMode.active);
    const marginPct = total ? (margin / total) * 100 : 0;
    const marEl = $("capMargin");
    setText(marEl, usd(margin));
    marEl.className = `cap-val mono ${margin > 0 ? "pos" : "neg"}`;
    setText("capMarginSub", storm
      ? `tormenta activa · ${margin <= 0 ? "bajo" : "sobre"} el suelo ${f2(floor)} $`
      : margin > 0
        ? `${f1(marginPct)} % del saldo · suelo ${f2(floor)} $`
        : `por debajo del suelo ${f2(floor)} $`);
    $("capMarginSub").className = `cap-sub mono ${storm || margin <= 0 ? "neg" : "muted"}`;
    $("capMarginTile").classList.toggle("cap-storm", storm || margin <= 0);

    const dayEl = $("capDay");
    setText(dayEl, `${d.pnl >= 0 ? "▲" : "▼"} ${sUsd(d.pnl)}`, d.pnl >= 0 ? "up" : "down");
    dayEl.className = `cap-val mono ${d.pnl >= 0 ? "pos" : "neg"}`;
    setText("capDaySub", `${sPct(d.pct)} · cerrado ${sUsd(d.realized)} · abierto ${sUsd(d.unrealized)}`);
    setText("capDayLabel", `HOY ${new Date().toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" }).toUpperCase()}`);
    const statsBits = [`${d.ops} cerradas hoy (${d.wins} G / ${d.ops - d.wins} P)`];
    if (d.best && n(d.best.pnlNet) > 0) statsBits.push(`mejor ${esc(d.best.symbol || String(d.best.pair).split("/")[0])} ${sUsd(d.best.pnlNet)}`);
    if (d.worst && n(d.worst.pnlNet) < 0) statsBits.push(`peor ${esc(d.worst.symbol || String(d.worst.pair).split("/")[0])} ${sUsd(d.worst.pnlNet)}`);
    statsBits.push(`saldo al empezar el día ${f2(d.base)} $`);
    setText("capDayStats", statsBits.join(" · "));

    // Fichas por posición
    const now = srvNow();
    const all = [...v.pos, ...v.fpos];
    for (const p of all) {
      const k = String(p.pairAddress || p.id).toLowerCase();
      // El motor guarda el recorrido de cada compra (ticks): la gráfica no se pierde al recargar.
      const t0 = Date.parse(p.openedAt) || now;
      const saved = Array.isArray(p.ticks) ? p.ticks.slice(-120).map(([dt, pct]) => ({ t: t0 + n(dt), p: n(p.entryPrice) * (1 + n(pct) / 100) })) : [];
      if (saved.length > 1 && (!priceHist[k] || priceHist[k].length < saved.length)) priceHist[k] = saved;
      const h = priceHist[k] || (priceHist[k] = [{ t: t0, p: n(p.entryPrice) }]);
      const last = h[h.length - 1];
      if (p.livePrice && (now - last.t > 2000 || last.p !== p.livePrice)) h.push({ t: now, p: p.livePrice });
      if (h.length > 120) h.splice(1, h.length - 120);
    }
    setHTML("posChips", all.length ? all.map(p => {
      const k = String(p.pairAddress || p.id).toLowerCase();
      const sym = p.symbol || String(p.pair || "").split("/")[0];
      const up = p.pnl >= 0;
      const hist = priceHist[k] || [];
      const prev = hist.length > 1 ? hist[hist.length - 2].p : null;
      const tickDir = prev == null ? "" : (p.livePrice > prev ? "▲" : p.livePrice < prev ? "▼" : "•");
      const name = `${isStar(p) ? "⭐ " : ""}${esc(sym)}`;
      const ruleTag = p.ruleLabel ? `<span class="pc-tag pc-rule">${esc(p.ruleLabel.toUpperCase())}</span>` : "";
      const tag = ruleTag + (p.fictional ? `<span class="pc-tag">SOMBRA</span>` : (p.status.includes("PEND") ? `<span class="pc-tag pc-warn">${esc(p.status)}</span>` : (p.trailing ? `<span class="pc-tag pc-trail">TRAILING</span>` : "")));
      return `<div class="pos-chip ${up ? "up" : "down"}${p.fictional ? " ghost" : ""}" data-pos="${esc(p.id)}" role="button" tabindex="0" title="Ver la ficha de la operación">
        <div class="pc-icon" style="--h:${tokenHue(sym)}">${esc(sym.slice(0, 2).toUpperCase())}</div>
        <div class="pc-body">
          <div class="pc-top"><b>${name}</b>${tag}<span class="pc-dir ${up ? "pos" : "neg"}">${tickDir}</span></div>
          <div class="pc-val mono">${f2(p.value)} $ <span class="muted">de ${f2(p.cost)} $</span></div>
          <div class="pc-pnl mono ${up ? "pos" : "neg"}">${sUsd(p.pnl)} · ${sgn(p.pct)}${f1(p.pct)} %</div>
        </div>
        ${sparkline(hist, up)}
      </div>`;
    }).join("") : `<div class="muted small">Sin posiciones abiertas ahora mismo: todo el capital está líquido.</div>`);
  }

  // ---- ficha de una operación abierta (al pinchar una tarjeta)
  const DEF_CANDLES = 90, MIN_CANDLES = 8;
  const pm = { page: !!PAGE, bf: null, bfPc: false, prog: true, trend: false, buyT: null, id: null, kind: "pos", tf: 1, view: null, cv: null, levels: false, actionsKey: null, armed: null, armTimer: null, busy: false, trade: null, explaining: false };

  function openPosModal(id, kind = "pos") {
    pm.id = id;
    pm.kind = kind;
    pm.trade = null;
    pm.view = null;
    $("pmExplain").hidden = kind !== "trade";
    setHTML("pmExplain", "");
    setHTML("pmActions", "");
    setHTML("pmChart", "");
    setHTML("pmFacts", "");
    pm.actionsKey = null;
    pm.armed = null;
    $("posModal").hidden = false;
    if (!pm.page) document.body.classList.add("sheet-open");
    if (kind === "trade") loadTrade(id);
    else renderPm();
  }
  /** Vuelve a pintar la ficha que esté abierta. */
  function renderPm() {
    if (!pm.id) return;
    if (pm.page && blofinMode()) return renderBlofinPos();
    if (!remote) return;
    if (pm.kind === "trade") renderTradeModal(); else renderPosModal(computeView());
  }

  /** Abre la posición en su propia pestaña; si ya estaba abierta, la trae delante. */
  function openPosTab(id, mesa) {
    mesa = mesa || (bigMode() ? "grandes" : desk.mode);
    const url = `./?pos=${encodeURIComponent(id)}&mesa=${mesa}`;
    const w = window.open(url, `pos-${mesa}-${id}`);
    if (w) w.focus(); else location.href = url;   // ventana emergente bloqueada: se abre aquí mismo
  }
  function closePosPage() {
    window.close();
    // Si la pestaña no la abrió la app, el navegador no deja cerrarla: se vuelve al resumen.
    setTimeout(() => { location.href = "./"; }, 200);
  }

  function closePosModal() {
    if (pm.page) return closePosPage();
    pm.id = null;
    $("posModal").hidden = true;
    if ($("salesModal").hidden && ![...document.querySelectorAll(".sheet")].some(x => !x.hidden)) document.body.classList.remove("sheet-open");
  }

  /** Reglas con las que se compró la posición (si el motor las guardó) sobre las generales. */
  const posRules = (p) => Object.assign({}, cfg(), p.rules || {});

  /**
   * Velas de tfMin minutos de una operación, en precio. Base: velas de 1 minuto del motor
   * (samples [t, o, h, l, c]) completadas con los precios al instante (ticks [ms, % entrada])
   * y el precio en vivo de esta pantalla.
   */
  function buildCandles({ samples = [], ticks = [], t0, entry, extra = [] }, tfMin) {
    const mins = new Map();
    for (const k of samples || []) {
      const m = Math.floor(n(k[0]) / 60000);
      if (n(k[1]) > 0) mins.set(m, { m, o: n(k[1]), h: n(k[2]), l: n(k[3]), c: n(k[4]), src: "vela" });
    }
    const pts = (ticks || []).map(([dt, pct]) => ({ t: t0 + n(dt), p: entry * (1 + n(pct) / 100) })).concat(extra);
    for (const x of pts.sort((a, b) => a.t - b.t)) {
      if (!(x.p > 0)) continue;
      const m = Math.floor(x.t / 60000);
      const k = mins.get(m);
      if (!k) mins.set(m, { m, o: x.p, h: x.p, l: x.p, c: x.p, src: "tick" });
      else if (k.src === "tick") { k.h = Math.max(k.h, x.p); k.l = Math.min(k.l, x.p); k.c = x.p; }
    }
    const one = [...mins.values()].sort((a, b) => a.m - b.m);
    const out = [];
    for (const k of one) {
      const b = Math.floor(k.m / tfMin) * tfMin;
      const last = out[out.length - 1];
      if (last && last.m === b) { last.h = Math.max(last.h, k.h); last.l = Math.min(last.l, k.l); last.c = k.c; }
      else out.push({ m: b, t: b * 60000, o: k.o, h: k.h, l: k.l, c: k.c });
    }
    return out;
  }

  /**
   * Gráfica de velas en % sobre la entrada. lines: [{pct, cls, label}]; vlines: [{t, cls, label}];
   * dim: velas a partir de esta hora en gris (lo que pasó después de vender).
   * Zoom: pm.view = {span, back, n} (velas visibles y cuántas quedan a la derecha). La altura se
   * ajusta a las velas que se ven; con «Niveles» también entran el stop, la entrada y el trailing.
   */
  function candleSvg(candles, entry, { lines = [], vlines = [], dim = null, marks = [], tf = 1, defSpan = 0, trend = false, now = 0, prog = [] } = {}) {
    if (!candles.length || !(entry > 0)) { pm.cv = null; return `<div class="muted small pm-empty">Todavía no hay precios guardados para dibujar esta operación.</div>`; }
    const N = candles.length;
    let vw = pm.view;
    const lastM = candles[N - 1].t / (tf * 60000);
    // Mirando el pasado, las velas nuevas no mueven la ventana.
    if (vw && vw.last === undefined) vw.last = lastM;
    if (vw && vw.last !== lastM) { if (vw.back > 0.5) vw.back += lastM - vw.last; vw.last = lastM; }
    if (!vw) vw = { span: clamp(defSpan || DEF_CANDLES, Math.min(MIN_CANDLES, N), N), back: 0 };
    if (vw.all) { vw.span = N; vw.back = 0; }   // TODO: sigue entera aunque lleguen más velas
    vw.span = clamp(vw.span, Math.min(MIN_CANDLES, N), N);
    vw.back = clamp(vw.back, 0, N - vw.span);
    const iEnd = N - Math.round(vw.back), iStart = Math.max(0, iEnd - Math.round(vw.span));
    const cut = candles.slice(iStart, iEnd);
    const whole = iStart === 0 && iEnd === N;
    const pc = (x) => (x / entry - 1) * 100;
    const W = Math.max(280, Math.round(($("pmChart") && $("pmChart").clientWidth) || 600) - 10), H = pm.page ? Math.round(clamp(window.innerHeight * 0.46, 260, 480)) : 220, L = 58, R = 10, T = 12, B = 22;
    pm.cv = { N, span: iEnd - iStart, back: N - iEnd, last: lastM, W, L, R, first: candles[0].t, step: tf * 60000 };
    const avgs = trend ? [["cd-fast", V.ema(candles, 9)], ["cd-slow", V.ema(candles, 21)]].map(([cls, e]) => [cls, e.slice(iStart, iEnd)]) : [];
    const ys = cut.flatMap(k => [pc(k.h), pc(k.l)]).concat(pm.levels ? lines.map(l => l.pct).concat([0]) : []);
    let lo = Math.min(...ys), hi = Math.max(...ys);
    const pad = (hi - lo) * 0.08 || Math.max(0.2, Math.abs(hi) * 0.02); lo -= pad; hi += pad;
    const step = tf * 60000;
    // La compra y la venta siempre se ven si se mira la operación entera.
    const vts = vlines.map(v => v.t).filter(Number.isFinite);
    const t0 = Math.min(cut[0].t, ...(whole ? vts : [])), t1 = Math.max(cut[cut.length - 1].t + step, ...(whole ? vts.map(t => t + 1000) : []));
    const X = (t) => L + ((t - t0) / (t1 - t0)) * (W - L - R);
    const Y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
    const cw = Math.max(1, Math.min(14, ((W - L - R) * step / (t1 - t0)) * 0.7));
    const body = cut.map(k => {
      const x = X(k.t + step / 2), up = k.c >= k.o;
      const cls = dim && k.t >= dim ? "cd-dim" : up ? "cd-up" : "cd-down";
      const yo = Y(pc(k.o)), yc = Y(pc(k.c));
      return `<g class="${cls}"><line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${Y(pc(k.h)).toFixed(1)}" y2="${Y(pc(k.l)).toFixed(1)}" class="cd-wick"/><rect x="${(x - cw / 2).toFixed(1)}" y="${Math.min(yo, yc).toFixed(1)}" width="${cw.toFixed(1)}" height="${Math.max(1, Math.abs(yc - yo)).toFixed(1)}"/></g>`;
    }).join("");
    // Niveles fuera de la altura visible: una etiqueta en el borde con flecha.
    const right = (v) => X(v.t) > W * 0.55;
    let nUp = vlines.some(v => v.t >= t0 && v.t <= t1 && right(v)) ? 1 : 0, nDown = 0;
    const hline = (l) => {
      if (l.pct > hi) return `<text x="${W - R - 2}" y="${T + 9 + 11 * nUp++}" text-anchor="end" class="pm-lbl ${l.cls}">▲ ${l.label}</text>`;
      if (l.pct < lo) return `<text x="${W - R - 2}" y="${H - B - 4 - 11 * nDown++}" text-anchor="end" class="pm-lbl ${l.cls}">▼ ${l.label}</text>`;
      return `<line x1="${L}" x2="${W - R}" y1="${Y(l.pct).toFixed(1)}" y2="${Y(l.pct).toFixed(1)}" class="pm-h ${l.cls}"/><text x="${L + 4}" y="${(Y(l.pct) + (l.cls === "pm-entry" ? 13 : -4)).toFixed(1)}" class="pm-lbl ${l.cls}">${l.label}</text>`;
    };
    // Tendencia: medias de 9 y 21 velas y la recta que mejor sigue al precio en lo que se ve.
    const poly = (cls, pts) => pts.length > 1 ? `<polyline class="cd-line ${cls}" points="${pts.map(([t, p]) => `${X(t).toFixed(1)},${Y(pc(p)).toFixed(1)}`).join(" ")}"/>` : "";
    const fit = trend ? V.fitLine(cut) : null;
    const over = avgs.map(([cls, e]) => poly(cls, cut.map((k, i) => [k.t + step / 2, e[i]]).filter(x => x[1] != null))).join("")
      + (fit ? poly("cd-fit", [[cut[0].t + step / 2, fit.a], [cut[cut.length - 1].t + step / 2, fit.a + fit.b * (cut.length - 1)]]) : "");
    // Líneas de progresión: cada una abarca solo sus últimos 10, 30 o 60 minutos.
    const progs = pm.prog ? prog.filter(x => x.pct != null).reverse().map(x => poly(`cd-p${x.min}`, [[x.t0, x.p0], [x.t1, x.p1]])).join("") : "";
    let nowTag = "";
    if (now > 0 && pc(now) >= lo && pc(now) <= hi) {
      const y = Y(pc(now)), cls = now >= entry ? "pm-now-up" : "pm-now-down";
      nowTag = `<line x1="${L}" x2="${W - R}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" class="pm-h ${cls}"/><text x="${W - R - 2}" y="${(y - 4).toFixed(1)}" text-anchor="end" class="pm-lbl ${cls}">ahora ${sgn(pc(now))}${f1(pc(now))} %</text>`;
    }
    const vline = (v) => v.t >= t0 && v.t <= t1 ? `<line x1="${X(v.t).toFixed(1)}" x2="${X(v.t).toFixed(1)}" y1="${T}" y2="${H - B}" class="pm-v ${v.cls}"/><text x="${(X(v.t) + (right(v) ? -3 : 3)).toFixed(1)}" y="${T + 9}"${right(v) ? ' text-anchor="end"' : ""} class="pm-lbl ${v.cls}">${v.label}</text>` : "";
    const dec = hi - lo < 3 ? 2 : 1;
    const axis = [hi - pad, (hi + lo) / 2, lo + pad].map(v => `<text x="${L - 6}" y="${(Y(v) + 3).toFixed(1)}" text-anchor="end" class="pm-axis">${sgn(v)}${v.toLocaleString("es-ES", { minimumFractionDigits: dec, maximumFractionDigits: dec })} %</text>`).join("");
    const span = Math.round((t1 - t0) / 60000);
    const nMid = Math.max(0, Math.floor((W - L - R) / 120) - 1);
    const mids = Array.from({ length: nMid }, (_, i) => t0 + ((t1 - t0) * (i + 1)) / (nMid + 1)).filter(t => X(t) < W - R - 150)
      .map(t => `<text x="${X(t).toFixed(1)}" y="${H - 6}" text-anchor="middle" class="pm-axis">${hhmm(t)}</text>`).join("");
    const early = vlines.filter(v => v.t < t0 && pm.page).map(v => `<text x="${L + 4}" y="${T + 9}" class="pm-lbl ${v.cls}">◀ ${v.label}</text>`).join("");
    const xlab = `${early}<text x="${L}" y="${H - 6}" class="pm-axis">${hhmm(t0)}</text>${mids}<text x="${W - R}" y="${H - 6}" text-anchor="end" class="pm-axis">${hhmm(t1)} · ${span >= 60 ? `${Math.floor(span / 60)} h ${span % 60} min` : `${span} min`}</text>`;
    const mk = marks.map(m => m.t >= t0 && m.t <= t1 ? `<circle cx="${X(m.t).toFixed(1)}" cy="${Y(pc(m.p)).toFixed(1)}" r="4" class="pm-add"><title>${esc(m.title || "")}</title></circle>` : "").join("");
    return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" class="pm-svg"><defs><clipPath id="pmClip"><rect x="${L}" y="0" width="${W - L - R}" height="${H}"/></clipPath></defs>${axis}${xlab}<g clip-path="url(#pmClip)">${vlines.map(vline).join("")}${body}${over}${progs}${mk}</g>${lines.map(hline).join("")}${nowTag}</svg>${pm.page ? miniMap(candles, iStart, iEnd, W, L, R) : ""}`
      + `<div class="muted small pm-note">${whole ? `Se ven las ${N} velas.` : `Velas ${iStart + 1}–${iEnd} de ${N}.`} Pellizca o usa la rueda para acercar y alejar; arrastra para moverte.</div>`;
  }

  /** Tira con las 24 horas enteras y el trozo que se ve marcado: se arrastra para desplazarse. */
  function miniMap(candles, iStart, iEnd, W, L, R) {
    const H = 34, N = candles.length, w = W - L - R;
    const lo = Math.min(...candles.map(k => k.l)), hi = Math.max(...candles.map(k => k.h));
    const x = (i) => L + (i / N) * w, y = (p) => 3 + (1 - (p - lo) / ((hi - lo) || 1)) * (H - 6);
    const every = Math.max(1, Math.floor(N / w));
    const pts = candles.filter((_, i) => i % every === 0 || i === N - 1).map((k, i) => `${x(Math.min(N - 1, i * every) + 0.5).toFixed(1)},${y(k.c).toFixed(1)}`).join(" ");
    const buy = pm.buyT != null ? (pm.buyT - candles[0].t) / (candles[1] ? candles[1].t - candles[0].t : 60000) : -1;
    return `<svg id="pmMini" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" class="pm-svg pm-mini"><rect x="${L}" y="0" width="${w}" height="${H}" class="mm-bg"/><polyline points="${pts}" class="mm-line"/>`
      + (buy >= 0 && buy <= N ? `<line x1="${x(buy).toFixed(1)}" x2="${x(buy).toFixed(1)}" y1="0" y2="${H}" class="pm-v pm-buy"/>` : "")
      + `<rect x="${x(iStart).toFixed(1)}" y="0.5" width="${Math.max(6, x(iEnd) - x(iStart)).toFixed(1)}" height="${H - 1}" class="mm-win"/></svg>`;
  }

  /**
   * Gráfica de la pestaña: velas de mercado de las últimas 24 h (o desde la compra, si es anterior) más
   * lo que sabe la pantalla. Deja en pm.trends las tendencias. local: velas de 1 min.
   */
  function pageChart(src, entry, t0, price, local, opts, flat) {
    const now = srvNow();
    const from = src.kind === "gt" ? Math.min(now - V.DAY, t0 - 3600e3) : now - V.DAY;
    const mk = V.get(src, pm.tf, from, renderPm);
    const candles = V.build(mk.rows, local, pm.tf, from, now);
    pm.buyT = t0;
    pm.market = mk.state;
    // Al abrir se ve desde un poco antes de la compra, sin que las velas queden diminutas.
    const wide = Math.floor((($("pmChart") && $("pmChart").clientWidth) || 600) / 5);
    const since = candles.filter(k => k.t >= t0).length;
    const defSpan = Math.round(clamp(since * 1.25, 60, Math.max(60, wide)));
    const e = entry > 0 ? entry : (candles.find(k => k.t + pm.tf * 60000 > t0) || candles[0] || {}).o;
    const prog = V.progress(V.closes(mk.rows, V.baseOf(pm.tf), local, now, price), now);
    renderTrends(prog, V.trends(candles, price, now, flat).filter(x => x.h > 1), candles.length && e > 0 ? (price / e - 1) * 100 : null, flat);
    return { svg: candleSvg(candles, e, Object.assign({ tf: pm.tf, defSpan, trend: pm.trend, now: price, prog, vlines: [{ t: t0, cls: "pm-buy", label: `compra ${hhmm(t0)}` }] }, opts(e))), candles };
  }
  /** Casillas de tendencia: las tres líneas de progresión (con su color) y, si está abierta, el cambio en 6 h, 24 h y desde la compra. */
  function renderTrends(prog, list, sinceBuy, flat) {
    const T = { sube: ["▲", "SUBE", "pos"], baja: ["▼", "BAJA", "neg"], lateral: ["▶", "LATERAL", "muted"] };
    const cell = (label, pct, key = "") => {
      const d = pct == null ? null : T[V.dirOf(pct, flat)];
      return `<div class="pm-tr"><div class="lbl">${key}${label}</div>${d ? `<b class="${d[2]}">${d[0]} ${d[1]}</b><span class="${d[2]}">${sgn(pct)}${f1(pct)} %</span>` : `<b class="muted">–</b><span class="muted">sin datos</span>`}</div>`;
    };
    setHTML("pmTrends", prog.map(x => cell(x.min === 60 ? "1 HORA" : `${x.min} MIN`, x.pct, pm.prog ? `<i class="k-p${x.min}"></i>` : "")).join("")
      + (list ? list.map(x => cell(`${x.h} H`, x.pct)).join("") + cell("DESDE LA COMPRA", sinceBuy) : ""));
  }
  function pageLegend(source) {
    return pm.market === "ok" ? `Velas de las últimas 24 horas: ${source}.`
      : pm.market === "error" ? `${source} no responde ahora mismo: se ve lo guardado por el bot. Se reintenta solo.`
        : `Pidiendo las velas de las últimas 24 horas a ${source}…`;
  }

  function posChartSvg(p) {
    const r = posRules(p);
    const entry = n(p.entryPrice);
    const t0 = Date.parse(p.openedAt) || n(p.openedAtMs);
    const extra = (priceHist[String(p.pairAddress || p.id).toLowerCase()] || []).filter(x => x.t >= t0).slice();
    if (p.livePrice) extra.push({ t: srvNow(), p: p.livePrice });
    if (!(p.path && p.path.samples && p.path.samples.length) && !(p.ticks && p.ticks.length)) extra.unshift({ t: t0, p: entry });
    const local = (tf) => buildCandles({ samples: p.path && p.path.samples, ticks: p.ticks, t0, entry, extra }, tf);
    const stopPct = -r.stopLossPct * 100, armPct = r.trailActivatePct * 100;
    const lines = [{ pct: 0, cls: "pm-entry", label: `entrada ${fmtPrice(entry)}` }, { pct: stopPct, cls: "pm-stop", label: `stop ${sgn(stopPct)}${f1(stopPct)} %` }];
    if (p.trailing) { const tp = (p.trailLvl / entry - 1) * 100; lines.push({ pct: tp, cls: "pm-trail", label: `trailing ${sgn(tp)}${f1(tp)} %` }); }
    else lines.push({ pct: armPct, cls: "pm-arm", label: `arma trailing +${f1(armPct)} %` });
    const marks = (p.adds || []).map(a => ({ t: Date.parse(a.at) || a.atMs, p: n(a.price), title: `Compra manual ${usd(a.amount)} a ${fmtPrice(a.price)}` }));
    if (pm.page && p.pairAddress) return pageChart({ kind: "gt", key: p.pairAddress }, entry, t0, n(p.livePrice), local(1), () => ({ lines, marks }), 1).svg;
    return candleSvg(local(pm.tf), entry, { lines, marks, tf: pm.tf });
  }

  /** Pestaña de una moneda de la mesa BloFin: contado y corto a la vez, así que manda la financiación. */
  function renderBlofinPos() {
    const s = pm.bf;
    if (!s) return;
    const p = (s.positions || []).find(x => x.id === pm.id);
    if (!p) {
      setHTML("pmFacts", `<div class="muted">Esta posición ya no está abierta.</div>`);
      for (const id of ["pmChart", "pmLegend", "pmTrends", "pmActions"]) setHTML(id, "");
      return;
    }
    const f4 = (v) => `${sgn(v)}${n(v).toLocaleString("es-ES", { minimumFractionDigits: 4, maximumFractionDigits: 4 })}`;
    const px = (v) => n(v).toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const t0 = Date.parse(p.openedAt), pct = n(p.capital) ? n(p.pnl) / n(p.capital) * 100 : 0, up = n(p.pnl) >= 0;
    const icon = $("pmIcon");
    icon.textContent = String(p.coin).slice(0, 3);
    icon.style.setProperty("--h", tokenHue(String(p.coin)));
    setText("pmTitle", `${p.coin} · contado + corto`);
    setHTML("pmTag", `<span class="pc-tag">BLOFIN · SIMULADO</span>`);
    setText("pmValueLbl", "VALE AHORA");
    setText("pmValue", usd(p.equity));
    setText("pmPnl", `${sUsd(p.pnl)} · ${sgn(pct)}${f2(pct)} %`);
    $("pmPnl").className = `pm-pnl mono ${up ? "pos" : "neg"}`;
    document.title = `${p.coin} ${sUsd(p.pnl)} · BloFin`;
    const evs = (s.events || []).filter(e => e.coin === p.coin && Date.parse(e.time) >= t0 - 1000);
    const open = evs.find(e => e.type === "abrir");
    const price = n(p.markPrice);
    const chart = pageChart({ kind: "blofin", key: p.instId || `${p.coin}-USDT` }, n(open && open.price), t0, price, [{ t: srvNow(), o: price, h: price, l: price, c: price }], (e) => ({
      lines: [{ pct: 0, cls: "pm-entry", label: `entrada ${px(e)}` }].concat(p.liqPrice ? [{ pct: (p.liqPrice / e - 1) * 100, cls: "pm-stop", label: `liquidación del corto ${px(p.liqPrice)}` }] : []),
      marks: evs.filter(x => x.type === "rebalanceo").map(x => ({ t: Date.parse(x.time), p: n(x.price), title: x.detail }))
    }), 0.3);
    setHTML("pmChart", chart.svg);
    setText("pmLegend", pageLegend("BloFin"));
    const rows = [
      ["Compra", `${new Date(t0).toLocaleDateString("es-ES", { day: "numeric", month: "short" })} ${hhmmss(t0)} · hace ${ago(srvNow() - t0)}`],
      ["Capital puesto", usd(p.capital)],
      ["Precio entrada", open ? `${px(open.price)} $` : "–"],
      ["Precio ahora", `${px(price)} $`],
      ["Comprado al contado", `${String(p.qty).replace(".", ",")} ${esc(p.coin)} · ${usd(p.spotValue)}`],
      ["Vendido en futuros", usd(p.shortValue)],
      ["Margen del corto", `${usd(p.margin)}${p.effLeverage == null ? "" : ` · ${f2(p.effLeverage)}x`}`],
      ["Liquidación del corto", p.liqPrice ? `si sube a ${px(p.liqPrice)} $ (${sgn(p.liqPrice / price - 1)}${f1((p.liqPrice / price - 1) * 100)} %)` : "–"],
      ["Financiación", p.fundingRate == null ? "–" : `${f4(p.fundingRate * 100)} % cada 8 h (${sgn(p.fundingAprPct)}${f1(p.fundingAprPct)} % al año)`],
      ["Próximo cobro", p.nextFundingTime ? `${hhmm(p.nextFundingTime)} · estimado ${f4(p.nextPaymentEst)} $` : "–"],
      ["Cobrado hasta ahora", `${f4(p.fundingCollected)} $ en ${n(p.payments)} cobros`],
      ["Rebalanceos", String(n(p.rebalances))],
      ["Comisiones", `${f4(-n(p.fees))} $`]
    ];
    setHTML("pmFacts", rows.map(([k, val]) => `<div class="pm-row"><span class="muted">${esc(k)}</span><span>${val}</span></div>`).join(""));
    setHTML("pmActions", `<p class="muted small">Que ${esc(p.coin)} suba o baje casi no cambia el resultado: lo que gana el contado lo pierde el corto. La ganancia sale de la financiación. La mesa es automática y no tiene botones.</p>`
      + (evs.length ? `<h4>Movimientos</h4>${evs.slice(0, 12).map(e => `<div class="pm-ev small"><span class="mono muted">${hhmm(e.time)}</span> <b>${esc(String(e.type).toUpperCase())}</b> ${esc(e.detail)}</div>`).join("")}` : ""));
  }

  // ---- zoom de las gráficas: rueda del ratón, pellizco con dos dedos, arrastrar y botones
  /**
   * Engancha los gestos a un elemento. h.zoom(factor, fx): factor > 1 aleja, fx es la posición
   * (0–1 del ancho) que queda quieta. h.pan(dx): desplazamiento en fracción del ancho. h.reset().
   */
  function chartGestures(el, h) {
    const ptr = new Map();
    let pinch = 0, lastX = 0, moved = false;
    const frac = (x) => { const r = el.getBoundingClientRect(); return r.width ? (x - r.left) / r.width : 0.5; };
    el.addEventListener("wheel", (e) => {
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { e.preventDefault(); h.pan(-e.deltaX / (el.clientWidth || 1)); return; }
      e.preventDefault();
      h.zoom(Math.exp(clamp(e.deltaY, -200, 200) * 0.0025), frac(e.clientX));
    }, { passive: false });
    el.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      ptr.set(e.pointerId, e.clientX);
      if (ptr.size === 2) { const [a, b] = [...ptr.values()]; pinch = Math.abs(a - b) || 1; }
      lastX = e.clientX; moved = false;
      try { el.setPointerCapture(e.pointerId); } catch (_) {}
      el.classList.add("dragging");
    });
    el.addEventListener("pointermove", (e) => {
      if (!ptr.has(e.pointerId)) return;
      ptr.set(e.pointerId, e.clientX);
      if (ptr.size >= 2) {
        const [a, b] = [...ptr.values()];
        const d = Math.abs(a - b) || 1;
        if (pinch) h.zoom(pinch / d, frac((a + b) / 2));
        pinch = d;
      } else {
        const dx = e.clientX - lastX;
        if (Math.abs(dx) < 1) return;
        moved = true;
        h.pan(dx / (el.clientWidth || 1));
        lastX = e.clientX;
      }
    });
    const end = (e) => {
      ptr.delete(e.pointerId);
      pinch = 0;
      if (ptr.size === 1) lastX = [...ptr.values()][0];
      if (!ptr.size) el.classList.remove("dragging");
    };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
    // En el móvil, con dos dedos sobre la gráfica no se hace zoom a la página entera.
    el.addEventListener("touchmove", (e) => { if (e.touches.length > 1 || moved) e.preventDefault(); }, { passive: false });
    el.addEventListener("dblclick", (e) => { e.preventDefault(); h.reset(); });
  }

  /** Tira de las 24 h: tocar lleva la ventana ahí y arrastrar la mueve. */
  function bindMini() {
    const box = $("pmChart");
    let on = false;
    const go = (e) => {
      const c = pm.cv, r = $("pmMini") && $("pmMini").getBoundingClientRect();
      if (!c || !r || !r.width) return;
      const f = clamp(((e.clientX - r.left) / r.width * c.W - c.L) / (c.W - c.L - c.R), 0, 1);
      const span = pm.view ? pm.view.span : c.span;
      pm.view = { span, back: clamp(c.N - f * c.N - span / 2, 0, c.N - span), last: c.last };
      rerenderPm();
    };
    const mini = (e) => e.target.closest && e.target.closest("#pmMini");
    // En captura: así el gesto de la gráfica principal no se entera.
    box.addEventListener("pointerdown", (e) => { if (!mini(e)) return; on = true; e.stopImmediatePropagation(); e.preventDefault(); try { box.setPointerCapture(e.pointerId); } catch (_) {} go(e); }, true);
    box.addEventListener("pointermove", (e) => { if (on) { e.stopImmediatePropagation(); go(e); } }, true);
    for (const t of ["pointerup", "pointercancel"]) box.addEventListener(t, () => { on = false; }, true);
  }

  let pmRaf = 0;
  function rerenderPm() {
    if (pmRaf) return;
    pmRaf = requestAnimationFrame(() => {
      pmRaf = 0;
      renderPm();
    });
  }
  function pmZoom(factor, fx) {
    const c = pm.cv; if (!c) return;
    const pw = c.W - c.L - c.R;
    const f = clamp((fx * (c.W + 10) - 4 - c.L) / pw, 0, 1);
    const cur = pm.view || { span: c.span, back: c.back };
    const anchor = c.N - cur.back - cur.span + f * cur.span;
    const span = clamp(cur.span * factor, Math.min(MIN_CANDLES, c.N), c.N);
    const start = clamp(anchor - f * span, 0, c.N - span);
    pm.view = { span, back: c.N - span - start, last: c.last };
    rerenderPm();
  }
  function pmPan(dx) {
    const c = pm.cv; if (!c) return;
    const cur = pm.view || { span: c.span, back: c.back };
    const pw = c.W - c.L - c.R;
    pm.view = { span: cur.span, back: clamp(cur.back + dx * cur.span * (c.W + 10) / pw, 0, c.N - cur.span), last: c.last };
    rerenderPm();
  }
  function pmZoomCmd(cmd) {
    if (cmd === "in") pmZoom(0.6, 1);
    else if (cmd === "out") pmZoom(1 / 0.6, 1);
    else if (cmd === "all") { const c = pm.cv; if (c) { pm.view = { span: c.N, back: 0, last: c.last, all: true }; rerenderPm(); } }
    else if (cmd === "reset") { pm.view = null; rerenderPm(); }
    else if (cmd === "buy") {
      // La compra, centrada.
      const c = pm.cv; if (!c || pm.buyT == null) return;
      const at = (pm.buyT - c.first) / c.step;
      pm.view = { span: c.span, back: clamp(c.N - at - c.span / 2, 0, c.N - c.span), last: c.last };
      rerenderPm();
    } else if (cmd === "prog" || cmd === "trend") {
      // Las líneas de progresión y las medias comparten colores: al poner unas se quitan las otras.
      const on = !pm[cmd];
      pm.prog = cmd === "prog" && on; pm.trend = cmd === "trend" && on;
      for (const z of ["prog", "trend"]) $("pmZoom").querySelector(`[data-z="${z}"]`).classList.toggle("on", pm[z]);
      $("pmKey").hidden = !pm.trend;
      rerenderPm();
    }
    else if (cmd === "levels") { pm.levels = !pm.levels; $("pmZoom").querySelector('[data-z="levels"]').classList.toggle("on", pm.levels); rerenderPm(); }
  }

  // Curva de capital: ui.eq = {span, back} en ms (back = cuánto se ha ido hacia atrás desde ahora).
  let eqWin = null;
  function eqZoom(factor, fx) {
    const w = eqWin; if (!w) return;
    const f = clamp((fx * w.W - w.L) / w.pw, 0, 1);
    const anchor = w.t0 + f * (w.t1 - w.t0);
    const maxSpan = Math.max(w.now - w.first, w.t1 - w.t0, 60e3);
    const span = clamp((w.t1 - w.t0) * factor, 20e3, maxSpan);
    let t1 = Math.min(w.now, anchor - f * span + span);
    const back = w.now - t1 < span * 0.02 ? 0 : w.now - t1;
    ui.eq = { span, back };
    if (lastView) renderChart(lastView);
  }
  function eqPan(dx) {
    const w = eqWin; if (!w) return;
    const span = w.t1 - w.t0;
    const back = clamp((ui.eq ? ui.eq.back : w.now - w.t1) + dx * span * w.W / w.pw, 0, Math.max(0, w.now - w.first - span));
    ui.eq = { span, back: back < span * 0.02 ? 0 : back };
    if (lastView) renderChart(lastView);
  }
  function eqZoomCmd(cmd) {
    if (cmd === "in") eqZoom(0.6, 1);
    else if (cmd === "out") eqZoom(1 / 0.6, 1);
    else if (cmd === "reset") { ui.eq = null; if (lastView) renderChart(lastView); }
    else if (cmd === "levels") { ui.eqLevels = !ui.eqLevels; $("eqZoom").querySelector('[data-z="levels"]').classList.toggle("on", ui.eqLevels); if (lastView) renderChart(lastView); }
  }

  /** Quién puede mandar órdenes: hace falta el PC conectado y la clave o la sesión de socio. */
  function canTrade() { return pcLive() && !!pcConfig().token; }
  /** Botones de comprar y vender: solo en la mesa de verdad (la simulación copia lo que hagas en ella). */
  function canAct() { return canTrade() && desk.mode === "main"; }

  function renderPosModal(v) {
    if (!pm.id || $("posModal").hidden) return;
    if (pm.kind === "trade") return renderTradeModal();
    setText("pmValueLbl", "VALE AHORA");
    const p = [...v.pos, ...v.fpos].find(x => x.id === pm.id);
    if (!p) {
      // Se ha vendido con la pestaña abierta: se enseña la ficha de la venta (la última, si fue por partes).
      const sold = pm.page && [...remote.trades, ...(remote.fictionalTradesLog || [])].filter(t => String(t.id).startsWith(pm.id)).sort((a, b) => Date.parse(b.time) - Date.parse(a.time))[0];
      if (sold) { document.body.classList.add("pos-sold"); document.title = `${sold.symbol || sold.pair} · vendida`; return openPosModal(sold.id, "trade"); }
      setHTML("pmTrends", "");
      setHTML("pmFacts", `<div class="muted">Esta operación ya no está abierta${remote.trades.some(t => String(t.id).startsWith(pm.id)) ? ": se ha vendido (la tienes en Operaciones)." : "."}</div>`);
      setHTML("pmActions", "");
      setHTML("pmChart", "");
      setHTML("pmLegend", "");
      pm.actionsKey = null;
      return;
    }
    const r = posRules(p);
    const sym = p.symbol || String(p.pair || "").split("/")[0];
    const up = p.pnl >= 0;
    const icon = $("pmIcon");
    icon.textContent = sym.slice(0, 2).toUpperCase();
    icon.style.setProperty("--h", tokenHue(sym));
    setText("pmTitle", `${isStar(p) ? "⭐ " : ""}${p.pair || sym}`);
    setHTML("pmTag", p.fictional ? `<span class="pc-tag">SOMBRA · BOT 7</span>` : (p.status.includes("PEND") ? `<span class="pc-tag pc-warn">${esc(p.status)}</span>` : (p.trailing ? `<span class="pc-tag pc-trail">TRAILING</span>` : `<span class="pc-tag">ABIERTA</span>`)));
    setText("pmValue", usd(p.value));
    const pnlEl = $("pmPnl");
    setText(pnlEl, `${sUsd(p.pnl)} · ${sgn(p.pct)}${f1(p.pct)} %`);
    pnlEl.className = `pm-pnl mono ${up ? "pos" : "neg"}`;
    setHTML("pmChart", posChartSvg(p));
    const nTicks = Array.isArray(p.ticks) ? p.ticks.length : 0;
    if (pm.page) document.title = `${sym} ${sgn(p.pct)}${f1(p.pct)} % · posición`;
    setText("pmLegend", pm.page && p.pairAddress ? pageLegend("GeckoTerminal") : nTicks > 1 ? `Recorrido guardado por el bot: ${nf0.format(nTicks)} precios desde la compra.` : "Recorrido: velas de 1 minuto y precios vistos en esta pantalla.");

    const entry = n(p.entryPrice);
    const t0 = Date.parse(p.openedAt);
    const pth = p.path || {};
    const maxUp = entry ? (Math.max(n(pth.high), n(p.high)) / entry - 1) * 100 : 0;
    const maxDown = entry && n(pth.low) ? (n(pth.low) / entry - 1) * 100 : null;
    const d = p.decision || {};
    const fees = n(p.feeIn) + n(p.slippageIn);
    const rows = [
      ["Compra", `${isFinite(t0) ? `${new Date(t0).toLocaleDateString("es-ES", { day: "numeric", month: "short" })} ${hhmmss(t0)} · hace ${ago(srvNow() - t0)}` : "–"}`],
      ["Pagado", `${usd(p.cost)}${(p.adds || []).length ? ` (${p.adds.length} compra${p.adds.length > 1 ? "s" : ""} manual${p.adds.length > 1 ? "es" : ""})` : ""}`],
      ["Precio entrada", fmtPrice(entry)],
      ["Precio ahora", `${fmtPrice(p.livePrice)}${p.liveTs ? ` · hace ${ago(Date.now() - p.liveTs)}` : ""}${p.liveSource ? ` · ${esc(p.liveSource)}` : ""}`],
      ["Máximo", `${fmtPrice(Math.max(n(pth.high), n(p.high)))} (${sgn(maxUp)}${f1(maxUp)} %)${pth.highAt ? ` a las ${hhmm(pth.highAt)}` : ""}`],
      ["Mínimo", maxDown == null ? "–" : `${fmtPrice(pth.low)} (${sgn(maxDown)}${f1(maxDown)} %)${pth.lowAt ? ` a las ${hhmm(pth.lowAt)}` : ""}`],
      [p.trailing ? "Trailing" : "Stop", p.trailing
        ? `vende si cae a ${fmtPrice(p.trailLvl)} (−${nf0.format(r.trailRetracePct * 100)} % desde el máximo)`
        : `vende si cae a ${fmtPrice(p.stopLvl)} (−${nf0.format(r.stopLossPct * 100)} %) · trailing al llegar a ${fmtPrice(entry * (1 + r.trailActivatePct))} (+${nf0.format(r.trailActivatePct * 100)} %)`],
      ["Cantidad", `${nf0.format(n(p.qty))} ${esc(sym)}`],
      ["Costes de entrada", `${usd(fees)} (comisión y slippage)`]
    ];
    if (d.filter) rows.push(["Por qué se compró", `vol 1h ${nf0.format(n(d.filter.volumeH1))} $ · liq ${nf0.format(n(d.filter.liquidityUsd))} $${d.analyst ? ` · #${d.analyst.rank} de ${d.analyst.of} candidatos` : ""}`]);
    for (const a of p.adds || []) rows.push(["Compra manual", `${hhmm(a.at)} · ${usd(a.amount)} a ${fmtPrice(a.price)} (${sgn(a.pctFromEntry)}${f1(a.pctFromEntry)} %)${a.by ? ` · ${esc(a.by)}` : ""}`]);
    const u = safeUrl(p.url);
    setHTML("pmFacts", rows.map(([k, val]) => `<div class="pm-row"><span class="muted">${esc(k)}</span><span>${val}</span></div>`).join("")
      + (u ? `<div class="pm-row"><span class="muted">Gráfico</span><a href="${esc(u)}" target="_blank" rel="noopener">Ver en DexScreener ↗</a></div>` : ""));

    renderPosActions(p, v);
  }

  // ---- ficha de una operación cerrada: gráfica del diario y explicación (Gemini en el PC)
  async function pcApi(method, pathq, body, timeoutMs) {
    if (copyMode()) pathq += `${pathq.includes("?") ? "&" : "?"}desk=${deskParam()}`;
    const res = await fetchWithTimeout(`${pcUrl()}${pathq}`, {
      method, headers: Object.assign({ Authorization: `Bearer ${pcConfig().token}` }, body ? { "Content-Type": "application/json" } : {}),
      body: body ? JSON.stringify(body) : undefined
    }, timeoutMs);
    const j = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, body: j };
  }

  async function loadTrade(id) {
    renderTradeModal();
    if (!canTrade()) return;
    try {
      const r = await pcApi("GET", `/api/trade?id=${encodeURIComponent(id)}`);
      if (pm.id !== id) return;
      pm.trade = r.ok ? r.body : { error: r.body.error || `HTTP ${r.status}` };
      renderTradeModal();
      if (r.ok && !r.body.explanation && r.body.ai && r.body.ai.configured) explainTrade(false);
    } catch (err) {
      if (pm.id === id) { pm.trade = { error: "El PC no responde ahora mismo." }; renderTradeModal(); }
    }
  }

  async function explainTrade(force) {
    const id = pm.id;
    if (!id || pm.explaining) return;
    pm.explaining = true;
    renderTradeModal();
    try {
      const r = await pcApi("POST", "/api/trade/explain", { id, force: !!force }, 45000);
      if (pm.id !== id || !pm.trade) return;
      if (r.ok) { pm.trade.explanation = r.body.explanation; pm.trade.ai = Object.assign({}, pm.trade.ai, r.body.ai); pm.trade.explainError = null; }
      else pm.trade.explainError = r.body.error || `HTTP ${r.status}`;
    } catch (_) {
      if (pm.trade) pm.trade.explainError = "No hubo respuesta a tiempo. Prueba otra vez.";
    } finally {
      pm.explaining = false;
      if (pm.id === id) renderTradeModal();
    }
  }

  async function saveGeminiKey() {
    const key = ($("pmGemKey") && $("pmGemKey").value || "").trim();
    if (!key) { toast("Pega la clave de Gemini."); return; }
    try {
      const r = await pcApi("POST", "/api/admin/gemini", { apiKey: key });
      if (!r.ok) { toast(r.body.error || `El PC respondió HTTP ${r.status}.`); return; }
      toast("Clave de Gemini guardada en el PC.");
      if (pm.trade) { pm.trade.ai = Object.assign({}, pm.trade.ai, r.body); explainTrade(true); }
    } catch (_) { toast("No se pudo contactar con el PC."); }
  }

  /** Gráfica de una venta: una hora antes de vender (o desde la compra), la hora de después en gris y las líneas de progresión hasta la venta. */
  function tradeChart(ch, pool) {
    const HOUR = 3600e3;
    const entry = n(ch.entryPrice), exit = n(ch.exitPrice);
    const t0 = Date.parse(ch.openedAt), tEnd = Date.parse(ch.closedAt);
    if (!isFinite(t0) || !isFinite(tEnd)) return { svg: candleSvg([], 0), prog: V.progress([], 0), legend: "" };
    const from = Math.min(t0 - 10 * 60e3, tEnd - HOUR);
    const own = [...(ch.preEntry || []), ...(ch.samples || [])];
    // Al diario le puede faltar parte de la hora anterior a la venta: se completa con velas de mercado.
    const covered = own.some(k => n(k[0]) <= tEnd - HOUR + 6 * 60e3) && (ch.after || []).length > 0;
    const mk = !covered && pool ? V.around(pool, tEnd, () => { if (pm.kind === "trade") renderPm(); }) : { rows: [], state: "ok" };
    const market = mk.rows.map(k => [k.t, k.o, k.h, k.l, k.c]);
    const all = [...market, ...own, ...(ch.after || []).filter(k => n(k[0]) > tEnd)].filter(k => n(k[0]) >= from && n(k[0]) <= tEnd + HOUR);
    const series = (tf) => buildCandles({ samples: all, ticks: ch.ticks, t0, entry, extra: exit ? [{ t: tEnd, p: exit }] : [] }, tf);
    const one = series(1);
    const prog = V.progress(V.closes([], 1, one, tEnd, exit), tEnd);
    const candles = series(pm.tf);
    const after = candles.filter(k => k.t > tEnd).length;
    const r = Object.assign({}, cfg(), ch.rules || {});
    const stopPct = -r.stopLossPct * 100;
    // Al abrir se ve la hora anterior a la venta y lo de después; la compra también, si no fue hace mucho.
    const before = clamp((tEnd - t0) / 60000 + 10, 65, 120) / pm.tf;
    return {
      prog,
      svg: candleSvg(candles, entry, {
        lines: [{ pct: 0, cls: "pm-entry", label: `entrada ${fmtPrice(entry)}` }, { pct: stopPct, cls: "pm-stop", label: `stop ${sgn(stopPct)}${f1(stopPct)} %` }],
        vlines: [{ t: t0, cls: "pm-buy", label: "compra" }, { t: tEnd, cls: "pm-sell", label: "venta" }],
        dim: after ? tEnd + 1 : null, tf: pm.tf, defSpan: Math.round(after + before), prog
      }),
      legend: [
        "Líneas: hacia dónde iba el precio en los 10, 30 y 60 minutos antes de vender.",
        after ? "En gris: lo que hizo en la hora siguiente a la venta." : "",
        mk.state === "cargando" ? "Pidiendo a GeckoTerminal las velas que faltan…" : mk.state === "error" ? "GeckoTerminal no responde ahora mismo: se reintenta solo." : ""
      ].filter(Boolean).join(" ")
    };
  }

  function renderTradeModal() {
    if (!pm.id || pm.kind !== "trade" || !remote) return;
    const d = pm.trade && !pm.trade.error ? pm.trade : null;
    const t = (d && d.trade) || remote.trades.find(x => x.id === pm.id) || (remote.fictionalTradesLog || []).find(x => x.id === pm.id);
    if (!t) { setHTML("pmFacts", `<div class="muted">No encuentro esa operación.</div>`); return; }
    const sym = t.symbol || String(t.pair || "").split("/")[0];
    const icon = $("pmIcon");
    icon.textContent = sym.slice(0, 2).toUpperCase();
    icon.style.setProperty("--h", tokenHue(sym));
    setText("pmTitle", `${isStar(t) ? "⭐ " : ""}${t.pair || sym}`);
    const kindTag = t.fictional ? "SOMBRA · BOT 7" : ({ STOP_LOSS: "STOP", TRAILING_STOP: "TRAILING", MANUAL: "MANUAL", MAX_HOLD: "TOPE" }[t.exitReason] || "CERRADA");
    setHTML("pmTag", `<span class="pc-tag ${n(t.pnlNet) > 0 ? "pc-trail" : "pc-warn"}">${esc(kindTag)} · CERRADA</span>`);
    setText("pmValueLbl", "RESULTADO");
    const up = n(t.pnlNet) > 0;
    setText("pmValue", sUsd(t.pnlNet));
    $("pmValue").className = `cap-big mono ${up ? "pos" : "neg"}`;
    const pnlEl = $("pmPnl");
    setText(pnlEl, `${sgn(t.pnlPct)}${f1(t.pnlPct)} %`);
    pnlEl.className = `pm-pnl mono ${up ? "pos" : "neg"}`;

    // Gráfica: del diario del PC (velas y precios guardados) y, en gris, lo que pasó después de vender.
    // Sin el diario (sin conexión con el PC) se dibuja con las velas de mercado.
    const noPc = !canTrade() || !!(pm.trade && pm.trade.error);
    const ch = (d && d.chart) || (d || noPc ? { entryPrice: t.entryPrice, exitPrice: t.exitPrice, openedAt: t.openedAt, closedAt: t.time } : null);
    const g = ch && tradeChart(ch, t.pairAddress);
    if (g) {
      setHTML("pmChart", g.svg);
      setText("pmLegend", g.legend);
      renderTrends(g.prog, null, null, 1);
    } else {
      setHTML("pmTrends", "");
      setHTML("pmChart", `<div class="muted small pm-empty">Cargando la gráfica del diario del PC…</div>`);
      setText("pmLegend", "");
    }

    const rows = [
      ["Compra", t.openedAt ? `${hhmmss(t.openedAt)} · ${fmtPrice(t.entryPrice)}` : fmtPrice(t.entryPrice)],
      ["Venta", `${t.time ? hhmmss(t.time) : "–"} · ${fmtPrice(t.exitPrice)}`],
      ["En cartera", t.holdMinutes != null ? `${nf0.format(n(t.holdMinutes))} min` : "–"],
      ["Pagado / recibido", `${usd(t.entryAmount)} → ${usd(t.exitAmount)}`],
      ["Máximo", t.highPrice && t.entryPrice ? `${fmtPrice(t.highPrice)} (${sgn((t.highPrice / t.entryPrice - 1) * 100)}${f1((t.highPrice / t.entryPrice - 1) * 100)} %)` : "–"],
      ["Motivo del bot", esc(t.reason || "–")],
      ["Costes", usd(n(t.fees) + n(t.slippage))]
    ];
    const u = safeUrl(t.url);
    setHTML("pmFacts", rows.map(([k, val]) => `<div class="pm-row"><span class="muted">${esc(k)}</span><span>${val}</span></div>`).join("")
      + (u ? `<div class="pm-row"><span class="muted">Gráfico</span><a href="${esc(u)}" target="_blank" rel="noopener">Ver en DexScreener ↗</a></div>` : ""));
    renderTradeActions(t);

    // Explicación
    const ex = d && d.explanation;
    const ai = (d && d.ai) || {};
    let html = "";
    const block = (e, label) => `
      <div class="pm-ex"><b>¿Por qué se compró?</b><p>${esc(e.compra)}</p></div>
      <div class="pm-ex"><b>¿Por qué se vendió?</b><p>${esc(e.venta)}</p></div>
      ${e.leccion ? `<div class="pm-ex"><b>Lección</b><p>${esc(e.leccion)}</p></div>` : ""}
      <div class="muted small mono">${label}</div>`;
    if (!d) html = "";
    else if (pm.explaining) html = `<div class="muted pm-ex-wait">✨ Gemini está redactando la explicación…</div>`;
    else if (ex && ex.source === "gemini") html = block(ex, `Redactado por Gemini (${esc(ex.model || "")})${ex.withAfter ? " con lo que pasó después de vender" : ""} · <button class="linkbtn" data-ex="again">volver a explicar</button>`);
    else {
      const fb = ex || d.fallback;
      if (fb) html = block(fb, "Texto del bot, sin IA.");
      if (pm.trade.explainError) html += `<p class="neg small">${esc(pm.trade.explainError)}</p>`;
      if (ai.configured) html += `<button class="btn btn-green mono pm-big" data-ex="again">✨ Explicar con Gemini</button>`;
      else if (ai.canSetKey) html += `
        <div class="pm-gem">
          <p class="small">Para que Gemini lo explique en lenguaje sencillo, pega una clave de la API de Gemini. Se crea gratis en <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> y se guarda solo en el PC del bot.</p>
          <div class="pm-buy"><input id="pmGemKey" class="search mono" type="password" placeholder="clave de Gemini (AIza…)" autocomplete="off" /><button class="btn btn-green mono" data-ex="key">Guardar</button></div>
        </div>`;
      else html += `<p class="muted small">Las explicaciones con Gemini se activan cuando el administrador guarda la clave en el PC.</p>`;
    }
    const box = $("pmExplain");
    if (!box.contains(document.activeElement) || document.activeElement.id !== "pmGemKey") setHTML(box, html);
  }

  /** Por qué no hay botones de comprar y vender en las mesas simuladas. */
  function simActionsNote() {
    if (waitMode()) return "Esta mesa compra y vende sola. No admite órdenes a mano, para que la prueba sea limpia.";
    if (ferMode()) return "Mesa Fer: compra y vende sola con sus reglas. No admite órdenes a mano, para que la prueba sea limpia.";
    if (bigMode()) return "Memecoins grandes: compra y vende sola con sus reglas. No admite órdenes a mano.";
    return `Simulación con ${simCapital()} $: no tiene botones propios. Lo que hagas en «Con ${nf0.format(desk.mainCap)} $» se copia aquí en la misma proporción.`;
  }

  /** Recompra del par de una venta hecha. Solo se repinta cuando cambia lo que se puede hacer. */
  function renderTradeActions(t) {
    const s = remote;
    const storm = !!(s.stormMode && s.stormMode.active);
    const cash = n(s.capital.cash);
    const open = (s.positions || []).find(p => (t.pairAddress && p.pairAddress === t.pairAddress) || (t.tokenAddress && p.tokenAddress === t.tokenAddress));
    const state = t.fictional ? "ghost" : !t.pairAddress ? "nopair" : open ? `open:${open.id}` : copyMode() ? "sim" : !canTrade() ? "nopc" : storm ? "storm" : "ok";
    const key = `${t.id}|${state}|${pm.busy}|${pm.armed || ""}`;
    if (pm.actionsKey !== key) {
      pm.actionsKey = key;
      if (state === "ghost" || state === "nopair") setHTML("pmActions", "");
      else if (open) setHTML("pmActions", `<h4>Recomprar</h4><p class="muted small">${esc(t.symbol || "Este par")} ya está abierto otra vez. <button class="linkbtn" data-openpos="${esc(open.id)}">Abrir su ficha</button> para comprar más o vender.</p>`);
      else if (state === "sim") setHTML("pmActions", `<p class="muted small">${simActionsNote()}</p>`);
      else if (state === "nopc") setHTML("pmActions", `<p class="muted small">Para recomprar hace falta el bot del PC encendido y conectado, con tu clave o tu sesión de socio.</p>`);
      else if (state === "storm") setHTML("pmActions", `<h4>Recomprar</h4><p class="muted small">En modo tormenta las compras están bloqueadas.</p>`);
      else {
        const sugg = Math.max(1, Math.min(cash, n(t.entryAmount) || 10));
        const prev = $("pmAmount") ? $("pmAmount").value : "";
        setHTML("pmActions", `
          <h4>Recomprar ${esc(t.symbol || "")}</h4>
          <div class="pm-buy">
            <input id="pmAmount" class="search mono" type="number" inputmode="decimal" min="1" step="0.5" value="${esc(prev || sugg.toFixed(2))}" aria-label="Importe en dólares" />
            <span class="mono muted">$</span>
            ${[5, 10, 20].map(x => `<button class="btn mono" data-amt="${x}">${x} $</button>`).join("")}
            ${n(t.entryAmount) > 0 ? `<button class="btn mono" data-amt="${n(t.entryAmount).toFixed(2)}">como antes</button>` : ""}
          </div>
          <button class="btn mono btn-green pm-big${pm.armed === "rebuy" ? " armed" : ""}" data-act="rebuy" ${pm.busy ? "disabled" : ""}>${pm.armed === "rebuy" ? "¿Seguro? Pulsa otra vez" : "Recomprar"}</button>
          <div class="muted small mono" id="pmCash"></div>
          <p class="muted small">Abre una posición nueva en este par al precio en vivo (se vendió a ${fmtPrice(t.exitPrice)}), con comisión y slippage simulados. El stop y el trailing cuentan desde la nueva entrada, con las reglas de su nivel. Solo usa la liquidez libre, nunca el baúl.</p>`);
      }
    }
    if ($("pmCash")) setText("pmCash", `Libre para comprar: ${usd(cash)}`);
  }

  /** Botones de comprar más y vender. Solo se repintan cuando cambia lo que se puede hacer. */
  function renderPosActions(p, v) {
    const s = remote;
    const storm = !!(s.stormMode && s.stormMode.active);
    const can = canAct();
    const cash = n(s.capital.cash);
    const vault = n(s.capital.vault);
    const state = p.fictional ? "ghost" : copyMode() ? "sim" : !can ? "nopc" : "ok";
    const key = `${p.id}|${state}|${storm}|${pm.busy}|${pm.armed || ""}`;
    if (pm.actionsKey !== key) {
      pm.actionsKey = key;
      if (state === "ghost") {
        setHTML("pmActions", `<p class="muted small">Es una compra ficticia del Bot 7 (modo tormenta): no lleva dinero y no se puede ampliar ni vender a mano.</p>`);
      } else if (state === "sim") {
        setHTML("pmActions", `<p class="muted small">${simActionsNote()}</p>`);
      } else if (state === "nopc") {
        setHTML("pmActions", `<p class="muted small">Para comprar más o vender a mano hace falta el bot del PC encendido y conectado, con tu clave o tu sesión de socio.</p>`);
      } else {
        const sugg = Math.max(1, Math.min(cash, Math.round(n(v.balance) * n(cfg().allocPct || 0.1) * 100) / 100));
        const prev = $("pmAmount") ? $("pmAmount").value : "";
        const arm = (what, label, cls) => `<button class="btn mono ${cls}${pm.armed === what ? " armed" : ""}" data-act="${what}" ${pm.busy ? "disabled" : ""}>${pm.armed === what ? `¿Seguro? Pulsa otra vez` : label}</button>`;
        setHTML("pmActions", `
          <h4>Comprar más</h4>
          ${storm ? `<p class="muted small">En modo tormenta las compras están bloqueadas.</p>` : `
          <div class="pm-buy">
            <input id="pmAmount" class="search mono" type="number" inputmode="decimal" min="1" step="0.5" value="${esc(prev || sugg.toFixed(2))}" aria-label="Importe en dólares" />
            <span class="mono muted">$</span>
            ${[5, 10, 20].map(x => `<button class="btn mono" data-amt="${x}">${x} $</button>`).join("")}
          </div>
          ${arm("buy", "Comprar más", "btn-green pm-big")}`}
          <div class="muted small mono" id="pmCash"></div>
          <h4>Vender</h4>
          <div class="pm-sell">
            ${arm("sell-0.25", "25 %", "btn-red")}${arm("sell-0.5", "50 %", "btn-red")}${arm("sell-1", "Todo", "btn-red pm-big")}
          </div>
          <p class="muted small">Se hace al precio en vivo en la siguiente revisión del bot (cada segundo), con comisión y slippage simulados. Comprar más no cambia el stop ni el trailing: siguen contando desde la primera entrada.</p>`);
      }
    }
    if ($("pmCash")) setText("pmCash", `Libre para comprar: ${usd(cash)}${vault > 0 ? ` · el baúl (${usd(vault)}) no se usa` : ""}`);
  }

  async function posOrder(act) {
    if (!pm.id || pm.busy) return;
    if (pm.armed !== act) {
      // Primer toque: arma el botón; el segundo (en 4 s) confirma.
      pm.armed = act;
      clearTimeout(pm.armTimer);
      pm.armTimer = setTimeout(() => { pm.armed = null; if (remote) renderPosModal(computeView()); }, 4000);
      renderPosModal(computeView());
      return;
    }
    clearTimeout(pm.armTimer);
    pm.armed = null;
    const body = { id: pm.id, device: deviceLabel() };
    if (act === "buy" || act === "rebuy") {
      const amt = Number(String($("pmAmount") && $("pmAmount").value || "").replace(",", "."));
      if (!(amt >= 1)) { toast("Escribe cuánto comprar (mínimo 1 $)."); renderPosModal(computeView()); return; }
      Object.assign(body, { action: act, amount: amt });
    } else Object.assign(body, { action: "sell", fraction: Number(act.split("-")[1]) });
    pm.busy = true;
    renderPosModal(computeView());
    try {
      const res = await fetchWithTimeout(`${pcUrl()}/api/position`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${pcConfig().token}` },
        body: JSON.stringify(body)
      }, 20000);
      const j = await res.json().catch(() => ({}));
      if (res.status === 401) toast("Clave o sesión incorrecta. Revísala en ⚙ Configuración o vuelve a entrar.");
      else if (!res.ok) toast(j.error || `El PC respondió HTTP ${res.status}.`);
      else toast(`${j.message || "Orden hecha"} (simulado).`);
      pushDiag("POS_ORDER", { action: body.action, status: res.status });
    } catch (err) {
      toast("No se pudo contactar con el PC. Mira la ficha antes de repetir: puede que la orden sí llegara.");
      pushDiag("POS_ORDER_FAIL", String(err));
    } finally {
      pm.busy = false;
      pc.etag = null;
      refreshNow();
    }
  }

  // ---- log de agentes
  function mergedLogs() {
    if (!remote) return [];
    return [...live.logs, ...pc.lines, ...remote.logs]
      .sort((a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0));
  }

  function renderLogChips() {
    const ids = ["TODOS", ...AGENTS, "LIVE", "PC"];
    setHTML("logChips", ids.map(id => `<button data-agent="${id}" class="${ui.logAgent === id ? "on" : ""}">${id === "BOT7_STORM" ? "SENTINEL" : id}</button>`).join(""));
  }

  function renderLog() {
    const q = ui.logQuery.toLowerCase();
    const rows = mergedLogs().filter(l =>
      (ui.logAgent === "TODOS" || l.agent === ui.logAgent) &&
      (!q || `${l.agent} ${l.message}`.toLowerCase().includes(q))).slice(0, 400);
    setText("logCount", `${rows.length} LÍNEAS`);
    const list = $("logList");
    const keepScroll = list.scrollTop > 8;
    const prevH = list.scrollHeight, prevTop = list.scrollTop;
    const html = rows.map(l => {
      const key = `${l.timestamp}|${l.agent}|${l.message}`;
      const fresh = !firstLogRender && !seenLogKeys.has(key);
      seenLogKeys.add(key);
      const label = l.agent === "BOT7_STORM" ? "SENTINEL" : l.agent;
      return `<div class="log-line lv-${esc(l.level || "INFO")}${fresh ? " fresh" : ""}"><span class="t">${esc(hhmmss(l.timestamp))}</span><span class="a c-${esc(l.agent)}">[${esc(label)}]</span><span class="m">${esc(l.message)}</span></div>`;
    }).join("") || `<div class="muted small">Sin líneas para este filtro${ui.logQuery ? ` («${esc(ui.logQuery)}»). Pulsa ✕ para verlo todo.` : "."}</div>`;
    setHTML(list, html);
    if (keepScroll) list.scrollTop = prevTop + (list.scrollHeight - prevH);
    firstLogRender = false;
  }

  // ---- motor de refresco + reloj
  function nextWorkerSlot(now) {
    const d = new Date(now);
    for (let i = 0; i < 3; i++) {
      for (const m of [7, 37]) {
        const c = new Date(d);
        c.setHours(d.getHours() + i, m, 0, 0);
        if (c.getTime() > now) return c.getTime();
      }
    }
    return now + 30 * 60e3;
  }

  function renderEngine() {
    const now = srvNow();
    const bar = $("engineBar"), dot = $("engineDot"), chip = $("liveChip");
    const stateDown = net.state.fails >= 3 || (!navigator.onLine);
    let status;
    if (ui.paused) {
      status = "En pausa. Pulsa «Reanudar auto-refresco» para seguir sincronizando.";
      dot.className = "pulse amber-dot idle";
      chip.className = "chip chip-grey mono";
      setText("liveChipText", "AUTO-REFRESCO EN PAUSA");
    } else if (ownMode() && net.state.lastOk && !net.state.fails) {
      status = "Mesa al día.";
      dot.className = "pulse amber-dot";
      chip.className = "chip chip-green mono";
      setText("liveChipText", "AUTO-REFRESCO ACTIVO");
    } else if (!remote) {
      status = net.state.fails ? `Conectando con el estado del worker… (reintento ${net.state.fails})` : "Conectando con el estado del worker…";
      dot.className = "pulse amber-dot warn";
      chip.className = "chip chip-amber mono";
      setText("liveChipText", "CONECTANDO…");
    } else {
      const upd = Date.parse(remote.meta.updatedAt) || 0;
      const onPc = pcLive();
      const parts = [onPc
        ? `EN VIVO desde ${pc.info.host}: ${pc.info.paused ? "BOT EN PAUSA" : `bot en marcha, última revisión hace ${ago(now - upd)}`}`
        : `Datos del worker de las ${hhmm(upd)} (hace ${ago(now - upd)})`];
      if (!onPc && pcUrl() && pc.needsKey && pc.alive) parts.push("el PC de casa está en marcha: escribe su clave en ⚙ Configuración para verlo en vivo");
      else if (!onPc && pcUrl() && pc.fails) parts.push("el PC de casa no responde: se muestra la última foto publicada");
      if (net.price.total) {
        parts.push(net.price.lastOk && net.price.fails === 0
          ? `precios en vivo hace ${ago(now - net.price.lastOk)}`
          : (net.price.lastOk ? `precios en vivo hace ${ago(now - net.price.lastOk)}, reintentando` : "precios en vivo: esperando a DexScreener; se muestra el último precio del worker"));
      } else {
        parts.push("sin posiciones abiertas que seguir");
      }
      if (stateDown) parts.push(navigator.onLine ? "reconectando con GitHub Pages" : "sin conexión: se reanuda solo al volver la red");
      if (!onPc && now - upd > 75 * 60e3) parts.push("el worker lleva un rato sin publicar (GitHub retrasa a veces los cron)");
      status = parts.join(" · ");
      const warn = stateDown; // un DexScreener bloqueado no es una avería: se sigue con el precio del worker
      dot.className = `pulse amber-dot${warn ? " warn" : ""}`;
      chip.className = `chip ${warn ? "chip-amber" : "chip-green"} mono`;
      setText("liveChipText", warn ? "RECONECTANDO…" : (onPc ? `EN VIVO · ${pc.info.host}` : "AUTO-REFRESCO ACTIVO"));
    }
    bar.classList.toggle("warn", net.state.fails > 0 || net.price.fails > 0);
    setText("engineStatus", status);
    const lat = net.price.latency != null ? net.price.latency : net.state.latency;
    setText("engLatency", lat != null ? `${lat} ms` : "–");
    setText("engSyncs", net.state.syncs);
    setText("engPrices", net.price.total ? `${net.price.ok}/${net.price.total}` : "–");
    setText("engRetries", net.retries);
    const pcNext = pcLive() && !pc.info.paused && Date.parse(pc.info.nextFullAt);
    const slot = pcNext || nextWorkerSlot(now);
    setText("engNext", pcLive() && pc.info.paused ? "en pausa" : `${hhmmss(slot)} (en ${ago(Math.max(0, slot - now))})`);
    renderPcControls();
    if (remote) setText("footData", `worker v${esc(remote.meta.version)} · run #${(remote.workerTelemetry && remote.workerTelemetry.githubRunNumber) || "–"} · ${remote.meta.updatedAt}`);
  }

  function tick() {
    const now = srvNow();
    setText("clock", hhmmss(now));
    setText("chartClock", hhmmss(now));
    renderEngine();
    // Un punto nuevo en la curva cada segundo, aunque el saldo no cambie.
    if (PAGE) return;
    if (remote && lastView && !document.hidden) {
      secPoints.push({ t: now, equity: Math.round(lastView.balance * 100) / 100 });
      if (secPoints.length > 8 * 3600) secPoints.splice(0, secPoints.length - 8 * 3600);
      const lastT = Date.parse(remote.equityCurve.length ? remote.equityCurve[remote.equityCurve.length - 1].time : 0) || 0;
      while (secPoints.length && secPoints[0].t <= lastT) secPoints.shift();
      lastView.curve = equityPoints(lastView.balance);
      renderChart(lastView);
    }
  }

  // ---------------------------------------------------------------- acciones
  function setPaused(p) {
    ui.paused = p;
    $("btnPause").textContent = p ? "▶ Reanudar auto-refresco" : "❚❚ Pausar auto-refresco";
    $("btnPause").className = `btn mono ${p ? "btn-amber-o" : "btn-green"}`;
    if (p) {
      clearTimeout(net.state.timer);
      clearTimeout(net.price.timer);
    } else {
      refreshNow();
    }
    renderEngine();
  }

  function renderPcControls() {
    const on = pcLive();
    const paused = on && pc.info.paused;
    const bot = $("btnBot"), scan = $("btnScan");
    // Solo la mesa de verdad: la simulación se enciende con ella, y Fer y grandes tienen su propio botón en la barra.
    bot.hidden = !on || desk.mode !== "main";
    scan.hidden = !on || paused || desk.mode !== "main";
    $("btnWorker").hidden = on;
    bot.disabled = scan.disabled = pc.busy;
    bot.textContent = paused ? "⏻ Encender bot" : "⏻ Apagar bot";
    bot.title = paused ? "Enciende el bot: vuelve a buscar y comprar (simulado)" : "Apaga el bot: no compra nada más, pero sigue vigilando lo abierto hasta venderlo";
    bot.className = `btn mono ${paused ? "btn-green" : "btn-amber-o"}`;
    setText("feedWorker", on ? `EN ${pc.info.host} · ${pc.info.fastSeconds} S / ${Math.round(pc.info.scanSeconds / 60)} MIN${paused ? " · APAGADO" : ""}` : "CADA 30 MIN");
    // Salir de la tormenta a mano: solo con el PC conectado, la clave puesta y la tormenta activa.
    const se = $("btnStormExit");
    if (se) {
      se.hidden = !(on && desk.mode === "main" && pcConfig().token && remote && remote.stormMode && remote.stormMode.active);
      se.disabled = pc.busy;
    }
    setText("feedPoll", on ? `${PC_POLL_MS / 1000}s` : `${POLL_MS / 1000}s`);
  }

  function deviceLabel() {
    const ua = navigator.userAgent;
    if (/iPad|Macintosh.*Mobile/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "iPad";
    if (/iPhone|Android/.test(ua)) return "móvil";
    return "navegador";
  }

  async function pcControl(action) {
    const base = pcUrl();
    const token = pcConfig().token;
    if (!base || !pcLive()) { toast("El PC de casa no responde ahora mismo."); return; }
    if (!token) {
      openRules();
      setText("pcFeedback", "Escribe la clave del PC para usar los botones del bot.");
      return;
    }
    pc.busy = true;
    renderPcControls();
    try {
      const res = await fetchWithTimeout(`${base}/api/control`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action, device: deviceLabel() })
      });
      const j = await res.json().catch(() => ({}));
      if (res.status === 401) { toast("Clave del PC incorrecta. Revísala en ⚙ Configuración."); openRules(); }
      else if (!res.ok) toast(j.error || `El PC respondió HTTP ${res.status}.`);
      else {
        pc.info = Object.assign({}, pc.info, j);
        pc.etag = null;
        toast(action === "pause" ? "Bot apagado: no comprará nada; vigila lo abierto hasta venderlo."
          : action === "resume" ? "Bot encendido: busca candidatas ahora mismo."
          : action === "storm-exit" ? "Tormenta terminada a mano: vuelven las compras simuladas."
          : "Búsqueda lanzada en el PC.");
      }
      pushDiag("PC_CONTROL", { action, status: res.status });
    } catch (err) {
      toast("No se pudo contactar con el PC. Prueba de nuevo en un momento.");
      pushDiag("PC_CONTROL_FAIL", String(err));
    } finally {
      pc.busy = false;
      refreshNow();
    }
  }

  function download(name, text, type) {
    const blob = new Blob([text], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const stamp = () => new Date().toISOString().replace(/[:.]/g, "-");

  function exportCsv() {
    if (!remote) return;
    const cols = ["time", "openedAt", "pair", "dexId", "mode", "entryPrice", "exitPrice", "highPrice", "entryAmount", "exitAmount", "pnlNet", "pnlPct", "fees", "slippage", "exitReason", "reason"];
    const q = (x) => `"${String(x == null ? "" : x).replace(/"/g, '""')}"`;
    const dexOf = dexLookup();
    const lines = [cols.join(";"), ...remote.trades.map(t => cols.map(c => q(c === "dexId" ? dexOf(t) : t[c])).join(";"))];
    download(`cryptotrading-operaciones-${stamp()}.csv`, "﻿" + lines.join("\n"), "text/csv;charset=utf-8");
  }

  function exportJson() {
    const report = {
      reportGeneratedAt: new Date().toISOString(),
      frontendVersion: APP_VERSION,
      userAgent: navigator.userAgent,
      network: { state: Object.assign({}, net.state, { timer: undefined }), price: Object.assign({}, net.price, { timer: undefined }), retries: net.retries },
      live, state: remote, diagLogs: diag
    };
    download(`cryptotrading-v${APP_VERSION}-full-log-${stamp()}.json`, JSON.stringify(report, null, 2), "application/json;charset=utf-8");
  }

  function ghConfig() {
    try { return JSON.parse(localStorage.getItem(STORAGE_GH_KEY) || "{}"); } catch (_) { return {}; }
  }

  async function launchWorker() {
    const c = ghConfig();
    if (!c.repo || !c.token) {
      openRules();
      setText("ghFeedback", "Guarda el repo y un token para poder lanzar el worker desde aquí.");
      return;
    }
    const btn = $("btnWorker");
    btn.disabled = true;
    try {
      const res = await fetchWithTimeout(`https://api.github.com/repos/${c.repo}/actions/workflows/${c.workflow || "worker-pipeline.yml"}/dispatches`, {
        method: "POST",
        headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${c.token}`, "X-GitHub-Api-Version": "2022-11-28", "Content-Type": "application/json" },
        body: JSON.stringify({ ref: "main" })
      });
      if (res.status === 204 || res.ok) toast("Ciclo lanzado en GitHub Actions. Los datos nuevos aparecerán solos en 1–2 minutos.");
      else toast(`GitHub respondió HTTP ${res.status}. Revisa el token en ⚙ Configuración.`);
      pushDiag("GH_DISPATCH", { status: res.status });
    } catch (err) {
      toast("No se pudo contactar con GitHub. Prueba de nuevo en un momento.");
      pushDiag("GH_DISPATCH_FAIL", String(err));
    } finally {
      setTimeout(() => { btn.disabled = false; }, 4000);
    }
  }

  function openRules() {
    const c = cfg();
    const rules = [
      `Universo: tokens graduados de pump.fun en Solana (DexScreener + GeckoTerminal).`,
      `Filtro: volumen 1h ≥ $${nf0.format(c.minVolume1hUsd)} y liquidez ≥ $${nf0.format(c.minLiquidityUsd)}.`,
      `Tamaño: ${nf0.format(c.allocPct * 100)} % del saldo por entrada · máximo ${c.maxOpenPositions} posiciones abiertas.`,
      `Stop duro: −${nf0.format(c.stopLossPct * 100)} % desde la entrada.`,
      `Trailing: se arma a +${nf0.format(c.trailActivatePct * 100)} % y cierra al retroceder ${nf0.format(c.trailRetracePct * 100)} % desde el máximo.`,
      ...(c.entryWait ? [c.entryWait.kind === "wait"
        ? `Espera: no compra al dar la señal; a los ${n(c.entryWait.min)} minutos vuelve a mirar la regla y compra solo si la cumple y el precio ha subido.`
        : `Espera: no compra al dar la señal; compra si cae un ${nf0.format(n(c.entryWait.dropPct) * 100)} % desde el máximo y rebota un ${nf0.format(n(c.entryWait.reboundPct) * 100)} %, en ${n(c.entryWait.maxWaitMin)} minutos como mucho.`] : []),
      ...(ferMode() ? [
        `Vendedores (Fernando): en la última hora, ${nf0.format(n(c.minSellsH1))} ventas o más, 1 por cada ${nf0.format(1 / n(c.minSellsPerBuy, 1))} compras, y ${nf0.format(n(c.minSellersH1))} vendedores distintos o más, 1 por cada ${nf0.format(1 / n(c.minSellersPerBuyer, 1))} compradores. Sin el dato, no compra.`,
        `Subida en 6 h: entre el ${nf0.format(n(c.minRise6hPct) * 100)} % y el ${nf0.format(n(c.maxRise6hPct) * 100)} %. Edad del par: ${nf0.format(n(c.minPairAgeMin))} minutos o más.`,
        `Nombres repetidos (Fernando): no compra otra moneda con el nombre de una con la que ya perdió.`,
        `Tiempo: cierra a los ${nf0.format(n(c.maxHoldMin))} minutos si no gana al menos un ${nf0.format(n(c.maxHoldBelowPct) * 100)} %. Si vacían el fondo de la moneda, vende por lo que den.`
      ] : []),
      ferMode() ? `Costes simulados (Fernando): comisión del 0,30 % al 1,25 % por lado según el valor de la moneda, slippage ${f2(c.slippagePct * 100)} % y lo que mueve el precio cada compra.` : `Costes simulados: comisión ${f2(c.feePct * 100)} % y slippage ${f2(c.slippagePct * 100)} % por lado.`,
      (remote && remote.stormMode && n(remote.stormMode.exitTrades) > 0)
        ? `Suelo: −${nf0.format(c.drawdownLimitPct * 100)} % del capital de trabajo (con baúl, su tope es el capital inicial). Al perforarlo, Bot 7 (Tormenta) bloquea compras hasta que las últimas ${n(remote.stormMode.exitTrades)} compras ficticias vendidas sumen en positivo (o hasta pulsar «Salir de tormenta»).`
        : `Suelo: −${nf0.format(c.drawdownLimitPct * 100)} % del capital de trabajo (con baúl, su tope es el capital inicial). Al perforarlo, Bot 7 (Tormenta) bloquea compras hasta ≥ ${nf0.format(c.stormExitWinRate * 100)} % de acierto en ${c.stormWindowSize} operaciones ficticias.`,
      `Refresco: estado del worker y precios en vivo cada ${POLL_MS / 1000} s; el worker decide entradas y salidas cada ~30 min.`
    ];
    setHTML("rulesList", rules.map(r => `<li>${esc(r)}</li>`).join(""));
    const g = ghConfig();
    if (g.repo) $("ghRepo").value = g.repo;
    if (g.workflow) $("ghWorkflow").value = g.workflow;
    if (g.token) $("ghToken").value = g.token;
    const pcc = pcConfig();
    $("pcToken").value = pcc.token || "";
    $("pcUrl").value = pcc.url || "";
    setText("pcFeedback", pcLive() ? `Conectado con ${pc.info.host} (${pcUrl()}).` : (pcUrl() ? `El PC no responde en ${pcUrl()}.` : "El PC no ha publicado todavía su dirección."));
    renderNotify();
    $("rulesModal").hidden = false;
  }

  /** Canal de avisos al móvil (ntfy): solo llega con la clave del PC. */
  function renderNotify() {
    const n = pcLive() && pc.info.notify;
    const box = $("notifyBox");
    if (!box) return;
    if (!n || !n.topic) {
      setHTML("notifyBox", `<span class="muted">${pcLive() ? "El bot del PC aún no tiene avisos (actualízalo)." : "Conecta con el PC (con su clave) para ver el canal de avisos."}</span>`);
      return;
    }
    const host = String(n.server || "https://ntfy.sh").replace(/^https?:\/\//, "");
    setHTML("notifyBox",
      `<div>Canal: <b class="mono">${esc(n.topic)}</b> <button class="btn mono" id="btnCopyTopic">Copiar</button></div>` +
      `<div class="small">En la app ntfy: «+» → escribe el canal${host !== "ntfy.sh" ? ` (servidor ${esc(host)})` : ""} → Suscribirse. ` +
      `<a href="ntfy://${esc(host)}/${esc(n.topic)}">Abrir en la app</a> · <a href="${esc(n.url)}" target="_blank" rel="noopener">ver en la web</a></div>`);
    $("btnCopyTopic").addEventListener("click", () => {
      (navigator.clipboard ? navigator.clipboard.writeText(n.topic) : Promise.reject()).then(() => toast("Canal copiado."), () => toast(n.topic));
    });
  }

  // Navegación inferior del móvil: marca la sección visible.
  function bindMobileNav() {
    const nav = $("mnav");
    if (!nav || !("IntersectionObserver" in window)) return;
    const links = [...nav.querySelectorAll("a")];
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        links.forEach(a => a.classList.toggle("on", a.getAttribute("href") === `#${e.target.id}`));
      }
    }, { rootMargin: "-35% 0px -55% 0px" });
    links.forEach(a => { const t = document.querySelector(a.getAttribute("href")); if (t) io.observe(t); });
  }

  function bind() {
    bindMobileNav();
    $("stratSwitch").addEventListener("click", (e) => {
      const b = e.target.closest("[data-strat]");
      if (b) setDesk("sim", b.dataset.strat);
    });
    $("btnBig").addEventListener("click", toggleBig);
    $("deskSwitch").addEventListener("click", (e) => {
      const b = e.target.closest("[data-desk]");
      if (b) setDesk(b.dataset.desk);
    });
    $("btnPause").addEventListener("click", () => setPaused(!ui.paused));
    $("btnRefresh").addEventListener("click", () => { toast("Actualizando…"); refreshNow(); });
    $("btnWorker").addEventListener("click", launchWorker);
    $("btnBot").addEventListener("click", () => pcControl(pc.info && pc.info.paused ? "resume" : "pause"));
    $("btnStormExit").addEventListener("click", () => {
      if (window.confirm("¿Salir del modo tormenta ahora? El bot volverá a comprar (simulado) y el nuevo suelo será un 10 % por debajo del saldo actual.")) pcControl("storm-exit");
    });
    $("btnScan").addEventListener("click", () => pcControl("scan-now"));
    $("btnSavePc").addEventListener("click", () => {
      localStorage.setItem(STORAGE_PC_KEY, JSON.stringify({ token: $("pcToken").value.trim(), url: $("pcUrl").value.trim() }));
      pc.etag = null;
      setText("pcFeedback", "Guardado en este navegador.");
      refreshNow();
    });
    $("btnCsv").addEventListener("click", exportCsv);
    $("btnJson").addEventListener("click", exportJson);
    $("btnRules").addEventListener("click", openRules);
    const chipOpen = (e) => {
      const chip = e.target.closest("[data-pos]");
      if (!chip || (e.type === "keydown" && e.key !== "Enter" && e.key !== " ")) return;
      e.preventDefault();
      openPosTab(chip.getAttribute("data-pos"));
    };
    $("posChips").addEventListener("click", chipOpen);
    const opsClick = (e) => {
      if (e.target.closest("a")) return;
      const row = e.target.closest("[data-pos],[data-trade]");
      if (!row) return;
      if (row.hasAttribute("data-trade")) openPosModal(row.getAttribute("data-trade"), "trade");
      else openPosTab(row.getAttribute("data-pos"));
    };
    $("opsBody").addEventListener("click", opsClick);
    $("posChips").addEventListener("keydown", chipOpen);
    $("btnClosePos").addEventListener("click", closePosModal);
    $("posModal").addEventListener("click", (e) => {
      if (e.target.id === "posModal") { if (!pm.page) closePosModal(); return; }
      const tf = e.target.closest("[data-tf]");
      if (tf) {
        const prevTf = pm.tf;
        pm.tf = Number(tf.getAttribute("data-tf")) || 1;
        // Se sigue mirando el mismo tramo de tiempo con velas más gordas o más finas.
        if (pm.view && prevTf !== pm.tf) pm.view = { span: pm.view.span * prevTf / pm.tf, back: pm.view.back * prevTf / pm.tf, last: undefined };
        document.querySelectorAll("#pmTf [data-tf]").forEach(b => b.classList.toggle("on", b === tf));
        renderPm();
        return;
      }
      const z = e.target.closest("#pmZoom [data-z]");
      if (z) { pmZoomCmd(z.getAttribute("data-z")); return; }
      const ex = e.target.closest("[data-ex]");
      if (ex) { if (ex.getAttribute("data-ex") === "key") saveGeminiKey(); else explainTrade(true); return; }
      const amt = e.target.closest("[data-amt]");
      if (amt) { $("pmAmount").value = amt.getAttribute("data-amt"); return; }
      const act = e.target.closest("[data-act]");
      if (act && !act.disabled) posOrder(act.getAttribute("data-act"));
      const op = e.target.closest("[data-openpos]");
      if (op) { if (pm.page) location.href = `./?pos=${encodeURIComponent(op.getAttribute("data-openpos"))}&mesa=${PAGE.mesa}`; else openPosTab(op.getAttribute("data-openpos")); }
    });
    document.addEventListener("keydown", (e) => { if (e.key !== "Escape" || pm.page) return; if (pm.id) closePosModal(); else if (!$("salesModal").hidden) closeSales(); });
    $("btnCloseRules").addEventListener("click", () => { $("rulesModal").hidden = true; });
    $("rulesModal").addEventListener("click", (e) => { if (e.target.id === "rulesModal") $("rulesModal").hidden = true; });
    $("btnSaveGh").addEventListener("click", () => {
      localStorage.setItem(STORAGE_GH_KEY, JSON.stringify({ repo: $("ghRepo").value.trim(), workflow: $("ghWorkflow").value.trim(), token: $("ghToken").value.trim() }));
      setText("ghFeedback", "Guardado en este navegador.");
    });
    $("rangeSwitch").addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      ui.rangeH = Number(b.dataset.range);
      $("rangeSwitch").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b));
      render();
    });
    $("viewSwitch").addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      ui.view = b.dataset.view;
      $("viewSwitch").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b));
      document.body.classList.toggle("view-log", ui.view === "log");
      render();
    });
    $("btnMoreOps").addEventListener("click", openSales);
    $("btnCloseSales").addEventListener("click", closeSales);
    $("sfCsv").addEventListener("click", exportCsv);
    $("sfClear").addEventListener("click", () => { Object.assign(sf, NO_FILTERS, { sort: sf.sort }); $("sfQuery").value = ""; renderSales(); });
    $("sfQuery").addEventListener("input", (e) => { sf.q = e.target.value; renderSales(); });
    $("salesModal").addEventListener("click", (e) => {
      if (e.target.id === "salesModal") { closeSales(); return; }
      const b = e.target.closest("[data-sf] button");
      if (b) { sf[b.closest("[data-sf]").getAttribute("data-sf")] = b.getAttribute("data-k"); renderSales(); }
    });
    $("salesBody").addEventListener("click", opsClick);
    $("logChips").addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      ui.logAgent = b.dataset.agent;
      renderLogChips();
      renderLog();
    });
    // El buscador empieza vacío y en solo lectura para que el navegador no lo autorrellene.
    const search = $("logSearch");
    search.value = "";
    const unlock = () => search.removeAttribute("readonly");
    search.addEventListener("focus", unlock);
    search.addEventListener("pointerdown", unlock);
    search.addEventListener("input", (e) => {
      ui.logQuery = e.target.value;
      $("logSearchClear").hidden = !ui.logQuery;
      renderLog();
    });
    $("logSearchClear").addEventListener("click", () => {
      search.value = ""; ui.logQuery = ""; $("logSearchClear").hidden = true; renderLog();
    });
    $("chartRange").addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      ui.chartMin = Number(b.dataset.min);
      ui.eq = null;
      $("chartRange").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b));
      if (lastView) renderChart(lastView);
    });

    // Pestaña oculta: no se consulta nada. Al volver, refresco inmediato.
    document.addEventListener("visibilitychange", () => { if (!document.hidden && !ui.paused) refreshNow(); });
    window.addEventListener("online", () => { if (!ui.paused) refreshNow(); });
    window.addEventListener("offline", renderEngine);
    chartGestures($("equityCanvas").parentElement, { zoom: eqZoom, pan: eqPan, reset: () => eqZoomCmd("reset") });
    $("eqZoom").addEventListener("click", (e) => { const z = e.target.closest("[data-z]"); if (z) eqZoomCmd(z.getAttribute("data-z")); });
    chartGestures($("pmChart"), { zoom: pmZoom, pan: pmPan, reset: () => pmZoomCmd("reset") });
    bindMini();
    if ("ResizeObserver" in window) new ResizeObserver(() => lastView && renderChart(lastView)).observe($("equityCanvas").parentElement);
  }

  // Puente para socios.js (cuentas de socio, bienvenida y Ajustes).
  window.CTDesk = {
    pcUrl, toast, openRules,
    getState: () => remote,
    openPosTab,
    loadEndpoint: () => loadEndpoint(true),
    resetPc() { pc.etag = null; pc.info = null; pc.consoleAfter = 0; pc.lines = []; refreshNow(); },
    setView(view) {
      const b = $("viewSwitch").querySelector(`button[data-view="${view}"]`);
      if (b) b.click();
    }
  };

  window.addEventListener("DOMContentLoaded", () => {
    bind();
    if (PAGE) {
      document.body.classList.add("pos-page");
      pm.tf = 5;
      document.querySelectorAll("#pmTf [data-tf]").forEach(b => b.classList.toggle("on", b.getAttribute("data-tf") === "5"));
      $("btnClosePos").textContent = "✕ Cerrar";
      openPosModal(PAGE.id);
      setText("pmTitle", "Cargando la posición…");
      window.addEventListener("resize", rerenderPm);
    }
    renderLogChips();
    tick();
    setInterval(tick, 1000);
    if (ownMode()) document.body.classList.add("desk-blofin");
    pollState().then(pollPrices);
    if (!PAGE) probeBlofin();
  });

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js?v=4.0.0", { updateViaCache: "none" })
      .then((reg) => { swReg = reg; }).catch(() => null));
  }

  // ---------------------------------------------------------------- actualización automática
  // Cada 2 min (y al volver a la pestaña) se baja index.html sin caché y se comparan las versiones
  // (?v=…) de los ficheros que carga con las de esta página. Si GitHub Pages publica una nueva,
  // la página se recarga sola; si hay una ficha o un formulario abierto, espera a que se cierre.
  let swReg = null;
  let updatePending = false;
  const UPDATE_CHECK_MS = 120000;
  const assetVersions = (root) => Array.from(root.querySelectorAll("script[src], link[rel=stylesheet][href]"))
    .map((el) => el.getAttribute("src") || el.getAttribute("href")).filter((u) => /[?&]v=/.test(u)).sort().join("|");
  const myAssets = assetVersions(document);
  const busy = () => {
    const a = document.activeElement;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return true;
    if (PAGE) return pm.busy || !!pm.armed;
    return document.body.classList.contains("sheet-open") || !!document.querySelector(".modal:not([hidden]), .sheet:not([hidden])");
  };
  function applyUpdate() {
    if (!updatePending || busy()) return;
    try { if (swReg) swReg.update(); } catch (e) { /* sin service worker */ }
    location.reload();
  }
  async function checkForUpdate() {
    if (updatePending) return applyUpdate();
    try {
      const res = await fetch(`./index.html?t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) return;
      const html = await res.text();
      const theirs = assetVersions(new DOMParser().parseFromString(html, "text/html"));
      if (theirs && myAssets && theirs !== myAssets) {
        updatePending = true;
        if (typeof toast === "function") toast("Hay una versión nueva de la app: actualizando…");
        setTimeout(applyUpdate, 2500);
      }
    } catch (e) { /* sin red: se reintenta en el siguiente ciclo */ }
  }
  setInterval(checkForUpdate, UPDATE_CHECK_MS);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") checkForUpdate(); });
})();
