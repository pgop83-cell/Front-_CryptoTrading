/*
 * Mesa Scalping (SIMULADA) · patrones de velas de 5 min confirmados con el libro de órdenes de BloFin.
 * Pinta el estado que publica el bot del PC (GET /api/state?desk=scalping o state/latest-scalping.json).
 * No manda órdenes: no hay botones. En Android es Scalping.kt, con los mismos apartados y textos.
 */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const n = (v, d = 0) => { const x = Number(v); return Number.isFinite(x) ? x : d; };
  const nf = (a, b = a) => new Intl.NumberFormat("es-ES", { minimumFractionDigits: a, maximumFractionDigits: b });
  const nf2 = nf(2), nf0 = nf(0), nf3 = nf(3);
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const sgn = (x) => (x > 0 ? "+" : x < 0 ? "−" : "");
  const usd = (x) => `${nf2.format(n(x))} $`;
  /** Los resultados son de céntimos: por debajo de 1 $ se enseñan con 3 decimales. */
  const susd = (x) => `${sgn(n(x))}${(Math.abs(n(x)) < 1 ? nf3 : nf2).format(Math.abs(n(x)))} $`;
  const pct = (x, dec = 2) => (x == null ? "–" : `${sgn(n(x))}${nf(dec).format(Math.abs(n(x)))} %`);
  const cls = (x) => (n(x) > 0 ? "pos" : n(x) < 0 ? "neg" : "");
  const when = (iso) => { const d = new Date(iso); return isNaN(d) ? "–" : d.toLocaleString("es-ES", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); };
  const px = (x) => (x == null ? "–" : nf2.format(n(x)));
  function setHTML(id, html) { const el = $(id); if (el && el.innerHTML !== html) el.innerHTML = html; }

  const st = { data: null, source: "" };
  const REASON = { objetivo: ["st-trail", "OBJETIVO"], stop: ["st-stop", "STOP"], tiempo: ["st-grey", "TIEMPO"] };
  const dirChip = (dir) => `<span class="st ${dir > 0 ? "st-trail" : "st-stop"}">${dir > 0 ? "▲ ALZA" : "▼ BAJA"}</span>`;
  const table = (heads, bodyId) => `<div class="table-wrap"><table class="mono"><thead><tr>${heads.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody id="${bodyId}"></tbody></table></div>`;

  function build() {
    const sec = $("scDesk");
    if (sec.childElementCount) return;
    sec.innerHTML = `
      <section class="card bf-capital">
        <div class="card-h"><span><b>Capital de un vistazo</b> <span class="chip chip-amber mono">SIMULADO · SIN DINERO REAL</span></span><span class="lbl" id="scUpdated">–</span></div>
        <div class="cap-tiles sc-tiles" id="scTiles"></div>
      </section>
      <div class="bf-row">
        <section class="card bf-chartcard"><div class="card-h"><b>Curva de capital</b><span class="lbl" id="scSince">–</span></div><div class="bf-chart"><canvas id="scCanvas"></canvas></div></section>
        <section class="card bf-countcard"><div class="card-h"><b>¿Ayuda el libro de órdenes?</b></div><div id="scLab"></div></section>
      </div>
      <section class="card bf-table"><div class="card-h"><b>Ahora mismo</b><span class="lbl">EL LIBRO: DE −100 (TODO VENTAS) A +100 (TODO COMPRAS)</span></div>${table(["MONEDA", "PRECIO", "LIBRO", "ÚLTIMO MINUTO", "ESTADO", "DETALLE"], "scNowBody")}</section>
      <section class="card bf-table"><div class="card-h"><span><b>Operaciones cerradas</b> <span class="lbl" id="scTradesCount">–</span></span></div>${table(["HORA", "MONEDA", "PATRÓN", "ENTRADA", "SALIDA", "DURÓ", "SALIÓ POR", "COMISIONES", "RESULTADO"], "scTradesBody")}</section>
      <section class="card bf-table"><div class="card-h"><b>Qué hace cada patrón</b><span class="lbl">MOVIMIENTO A FAVOR A LOS 15 MIN, SE OPERE O NO</span></div>${table(["PATRÓN", "VECES", "ACIERTA", "MEDIA", "LIBRO A FAVOR", "LIBRO EN CONTRA"], "scLabBody")}</section>
      <section class="card"><div class="card-h"><b>Reglas de la mesa Scalping</b></div><ul class="rules" id="scRules"></ul></section>`;
  }

  const tile = (k, label, val, sub, big) => `<div class="cap-tile ${k}"><div class="lbl">${label}</div><div class="${big ? "cap-big" : "cap-val"} mono">${val}</div><div class="cap-sub mono">${sub}</div></div>`;
  function renderTiles(d) {
    const c = d.capital, k = d.counters;
    const brake = c.floorHit ? ["PARADA", "tocó el suelo: ya no abre", "neg"] : c.dayStop ? ["HASTA MAÑANA", `perdió el ${nf0.format(n(c.dailyLossPct) * 100)} % hoy`, "neg"] : ["EN MARCHA", `para si pierde ${nf0.format(n(c.dailyLossPct) * 100)} % en un día o baja de ${usd(c.floor)}`, "pos"];
    setHTML("scTiles", [
      tile("cap-total", "CAPITAL TOTAL", usd(c.current), `<span class="${cls(c.pnlUsd)}">${susd(c.pnlUsd)} (${pct(c.pnlPct)})</span> desde ${usd(c.initial)}`, true),
      tile("", "RESULTADO DE HOY", `<span class="${cls(c.todayPnlUsd)}">${susd(c.todayPnlUsd)}</span>`, `caída máx. ${pct(-n(c.maxDrawdownPct))}`),
      tile("", "OPERACIONES", nf0.format(n(k.closedTrades)), k.winPct == null ? "todavía ninguna cerrada" : `${nf0.format(n(k.wins))} ganadas · ${nf0.format(n(k.winPct))} %`),
      tile("", "COMISIONES", susd(-n(k.fees)), `sin ellas iría ${susd(n(k.gross))}`),
      tile("", "SEÑALES", nf0.format(n(k.signals)), `${nf0.format(n(k.bookAgainst))} descartadas por el libro · ${nf0.format(n(k.missed))} sin entrar`),
      tile("cap-floor", "FRENO", `<span class="${brake[2]}">${brake[0]}</span>`, brake[1])
    ].join(""));
  }

  function renderLab(d) {
    const l = d.lab || {};
    const row = (name, cnt, v) => `<div><b>${name}</b><span class="${cls(v)}">${pct(v, 3)}</span><span class="muted">${nf0.format(n(cnt))} veces</span></div>`;
    setHTML("scLab", `<p class="small muted">Lo que se mueve el precio a favor a los 15 min de cada patrón. Para ganar tiene que superar las comisiones: al menos ${nf2.format(n(l.costPct))} %.</p>
      <div class="inv-rank sc-lab mono">${row("Libro a favor", l.favN, l.favPct)}${row("Libro en contra", l.againstN, l.againstPct)}${row("Todos", l.n, l.movePct)}</div>
      <p class="small muted">${n(l.favN) < 200 ? "Aún hay pocos casos: hasta unos 200 con el libro a favor, la diferencia puede ser suerte." : "Compara «a favor» y «en contra»: si salen parecidos, el libro no aporta nada."}</p>`);
    setHTML("scLabBody", (l.patterns || []).map((p) => `<tr><td><b>${esc(p.name)}</b> ${p.used ? `<span class="st st-open">SE OPERA</span>` : ""}</td><td>${nf0.format(n(p.n))}</td><td>${nf0.format(n(p.upPct))} %</td><td class="${cls(p.movePct)}">${pct(p.movePct, 3)}</td>
      <td class="${cls(p.favPct)}">${pct(p.favPct, 3)} <span class="muted">(${n(p.favN)})</span></td><td class="${cls(p.againstPct)}">${pct(p.againstPct, 3)} <span class="muted">(${n(p.againstN)})</span></td></tr>`).join("") ||
      `<tr><td colspan="6" class="bf-empty">Los primeros datos salen a los 15 min del primer patrón.</td></tr>`);
  }

  /** Qué pasa ahora en una moneda: posición, orden puesta, señal a la espera o nada. */
  function nowOf(d, coin) {
    const p = (d.positions || []).find((x) => x.coin === coin);
    if (p) return [`<span class="st st-open">DENTRO</span> ${dirChip(p.dir)}`, `${esc(p.patterns.join(" + "))} · entró a ${px(p.entry)} con ${usd(p.notional)} · objetivo ${px(p.take)} · stop ${px(p.stop)} · <b class="${cls(p.pnl)}">${susd(p.pnl)}</b>`];
    const o = (d.orders || []).find((x) => x.coin === coin);
    if (o) return [`<span class="st st-pend">ORDEN PUESTA</span> ${dirChip(o.dir)}`, `${esc(o.patterns.join(" + "))} · límite a ${px(o.price)}, esperando turno`];
    const w = (d.waiting || []).find((x) => x.coin === coin);
    if (w) return [`<span class="st st-pend">SEÑAL</span> ${dirChip(w.dir)}`, `${esc(w.patterns.join(" + "))} · esperando a que el libro lo confirme`];
    return [`<span class="st st-grey">MIRANDO</span>`, "sin señal"];
  }
  function renderNow(d) {
    const live = st.source === "pc";
    const lean = (x) => (x == null || !live ? "–" : `<span class="${cls(x)}">${sgn(x)}${nf0.format(Math.abs(x) * 100)}</span>`);
    setHTML("scNowBody", (d.market || []).map((m) => { const [a, b] = nowOf(d, m.coin); return `<tr><td><b>${esc(m.coin)}</b></td><td>${m.live ? px(m.price) : `<span class="amber">sin datos</span>`}</td><td>${lean(m.imbalance)}</td><td>${lean(m.flow)}</td><td>${a}</td><td class="why">${b}</td></tr>`; }).join(""));
  }

  function renderTrades(d) {
    const list = d.trades || [];
    setHTML("scTradesCount", `${nf0.format(n(d.counters.closedTrades))} EN TOTAL${n(d.counters.closedTrades) > list.length ? ` · SE VEN LAS ${list.length} ÚLTIMAS` : ""}`);
    setHTML("scTradesBody", list.map((t) => { const r = REASON[t.reason] || ["st-grey", String(t.reason).toUpperCase()]; return `<tr><td>${when(t.time)}</td><td><b>${esc(t.coin)}</b> ${dirChip(t.dir)}</td><td>${esc((t.patterns || []).join(" + "))}</td><td>${px(t.entry)}</td><td>${px(t.exit)}</td><td>${nf0.format(n(t.holdMinutes))} min</td><td><span class="st ${r[0]}">${esc(r[1])}</span></td><td class="muted">${susd(-n(t.fees))}</td><td class="${cls(t.pnlNet)}"><b>${susd(t.pnlNet)}</b> (${pct(t.pnlPct)})</td></tr>`; }).join("") ||
      `<tr><td colspan="9" class="bf-empty">Todavía no ha cerrado ninguna. Puede pasar horas sin operar: necesita un patrón y que el libro lo confirme.</td></tr>`);
  }

  function renderRules(d) {
    const c = d.meta.config || {}, p = (x) => `${nf(0, 2).format(n(x) * 100)} %`;
    setHTML("scRules", [
      ["Señal", `al cerrar cada vela de ${n(c.candleMinutes)} min busca los patrones de tus láminas. Opera ${(d.meta.patternNames || []).length}: ${esc((d.meta.patternNames || []).join(", ").toLowerCase())}.`],
      ["Confirmación", `durante ${n(c.confirmSeconds)} s mira el libro de órdenes. Entra solo si lo pendiente se inclina un ${p(c.minImbalance)} a favor y las operaciones del último minuto también.`],
      ["Entrada", `orden límite en el mejor precio, un tercio del capital por moneda y sin apalancar. Hace cola como una de verdad; si en ${n(c.orderSeconds)} s no entra, se cancela.`],
      ["Salida", `objetivo de ${nf(0, 1).format(n(c.takeAtr))} veces el rango medio de las velas (mínimo ${p(c.minTakePct)}), stop de ${nf(0, 1).format(n(c.stopAtr))} vez ese rango o ${n(c.maxHoldMinutes)} min.`],
      ["Comisiones", `${p(c.makerFeePct)} con orden límite y ${p(c.takerFeePct)} a mercado, las de BloFin. No cuenta la financiación de los futuros.`],
      ["Frenos", `si pierde un ${p(c.dailyLossPct)} en un día, no abre más hasta mañana. Si pierde un ${p(c.floorPct)} en total, deja de abrir.`],
      ["Qué esperar", "en 3 años de velas, estos patrones solos perdieron de media un 0,10 % por operación, y ninguna de 120 variantes ganó. La prueba es ver si el libro de órdenes lo cambia."],
      ["Precios reales, dinero ficticio", "lee la API pública de BloFin. No hay cuenta, ni clave, ni órdenes."]
    ].map(([k, v]) => `<li><b>${k}:</b> ${v}</li>`).join(""));
  }

  function renderChart(d) {
    const cv = $("scCanvas");
    if (!cv || !cv.parentElement) return;
    const w = cv.parentElement.clientWidth, h = cv.parentElement.clientHeight;
    if (!w || !h) return;
    const dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const ctx = cv.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.font = "10px ui-monospace, Menlo, monospace";
    ctx.fillStyle = "#7d8a9e";
    const pts = (d.equityCurve || []).map((p) => ({ t: Date.parse(p.time), v: n(p.equity) })).filter((p) => Number.isFinite(p.t));
    if (pts.length < 2) { ctx.fillText("La curva aparece con los primeros minutos de datos.", 10, h / 2); return; }
    const init = n(d.capital.initial), pad = { l: 52, r: 10, t: 10, b: 20 };
    let lo = Math.min(init, ...pts.map((p) => p.v)), hi = Math.max(init, ...pts.map((p) => p.v));
    const span = Math.max(hi - lo, init * 0.002);
    lo -= span * 0.12; hi += span * 0.12;
    const t0 = pts[0].t, t1 = pts[pts.length - 1].t;
    const X = (t) => pad.l + (t - t0) / Math.max(1, t1 - t0) * (w - pad.l - pad.r), Y = (v) => pad.t + (1 - (v - lo) / (hi - lo)) * (h - pad.t - pad.b);
    ctx.strokeStyle = "#1c2431"; ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) { const v = lo + (hi - lo) * i / 4, y = Math.round(Y(v)) + 0.5; ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke(); ctx.fillText(nf2.format(v), 4, y + 3); }
    ctx.fillText(when(t0), pad.l, h - 5);
    ctx.fillText(when(t1), w - pad.r - ctx.measureText(when(t1)).width, h - 5);
    ctx.setLineDash([2, 4]); ctx.strokeStyle = "#4a5568"; ctx.beginPath(); ctx.moveTo(pad.l, Y(init)); ctx.lineTo(w - pad.r, Y(init)); ctx.stroke(); ctx.setLineDash([]);
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(X(p.t), Y(p.v)) : ctx.moveTo(X(p.t), Y(p.v))));
    ctx.strokeStyle = pts[pts.length - 1].v >= init ? "#4ade80" : "#f87171"; ctx.lineWidth = 2; ctx.stroke();
  }

  function render(data, opts = {}) {
    if (!data || !data.capital || !data.lab) return;
    st.data = data;
    if (opts.source) st.source = opts.source;
    build();
    $("scDesk").hidden = false;
    setHTML("scUpdated", `${st.source === "pc" ? "EN VIVO DESDE EL PC" : "FOTO PUBLICADA"} · ${when(data.meta.updatedAt)}`);
    setHTML("scSince", `DESDE ${when(data.meta.startedAt)}`);
    renderTiles(data);
    renderLab(data);
    renderNow(data);
    renderTrades(data);
    renderRules(data);
    renderChart(data);
  }

  function clear() {
    st.data = null;
    const sec = $("scDesk");
    if (sec) sec.hidden = true;
  }

  window.addEventListener("resize", () => st.data && renderChart(st.data));
  window.CTScalping = { render, clear, get data() { return st.data; } };
})();
