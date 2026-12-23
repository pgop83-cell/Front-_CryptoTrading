/*
 * Mesa BloFin (SIMULADA) · cobrar la financiación de futuros perpetuos.
 * Pinta el estado que publica el bot del PC (GET /api/state?desk=blofin|blofin8 o state/latest-<id>.json)
 * con el mismo formato que la mesa de memecoins: capital de un vistazo, curva, contadores,
 * posiciones, operaciones y reglas. No manda órdenes: no hay botones.
 */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const n = (v, d = 0) => { const x = Number(v); return Number.isFinite(x) ? x : d; };
  const nf2 = new Intl.NumberFormat("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const nf4 = new Intl.NumberFormat("es-ES", { minimumFractionDigits: 4, maximumFractionDigits: 4 });
  const nf0 = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0 });
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const sgn = (x) => (x > 0 ? "+" : x < 0 ? "−" : "");
  const usd = (x) => `${nf2.format(n(x))} $`;
  const susd = (x) => `${sgn(n(x))}${nf2.format(Math.abs(n(x)))} $`;
  // Los cobros de financiación son de céntimos: con 4 decimales se ven.
  const susd4 = (x) => `${sgn(n(x))}${(Math.abs(n(x)) < 1 ? nf4 : nf2).format(Math.abs(n(x)))} $`;
  const pct = (x, dec = 2) => (x == null ? "–" : `${sgn(n(x))}${Math.abs(n(x)).toFixed(dec).replace(".", ",")} %`);
  const cls = (x) => (n(x) > 0 ? "pos" : n(x) < 0 ? "neg" : "");
  const price = (x) => { const v = n(x); return v >= 1000 ? nf0.format(v) : v >= 10 ? nf2.format(v) : nf4.format(v); };
  const hhmm = (iso) => { const d = new Date(iso); return isNaN(d) ? "–" : d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }); };
  const ddhh = (iso) => { const d = new Date(iso); return isNaN(d) ? "–" : d.toLocaleString("es-ES", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); };
  const coin = (c) => `<span class="bf-coin ${esc(c)}">${esc(String(c).slice(0, 3))}</span>${esc(c)}`;
  function setHTML(id, html) { const el = $(id); if (el && el.innerHTML !== html) el.innerHTML = html; }

  const st = { data: null, filter: "all", source: "", nowFn: () => Date.now(), timer: null };

  function tile(cls2, label, hint, val, sub, big) {
    return `<div class="cap-tile ${cls2}"><div class="lbl">${label}${hint ? ` <span class="cap-hint">${hint}</span>` : ""}</div>` +
      `<div class="${big ? "cap-big" : "cap-val"} mono">${val}</div><div class="cap-sub mono">${sub}</div></div>`;
  }

  function countdown(iso) {
    const t = Date.parse(iso);
    if (!Number.isFinite(t)) return "–";
    const s = Math.max(0, Math.round((t - st.nowFn()) / 1000));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    return `${h ? `${h} h ` : ""}${String(m).padStart(2, "0")} min ${String(r).padStart(2, "0")} s`;
  }

  function renderTiles(d) {
    const c = d.capital || {}, cnt = d.counters || {};
    const init = n(c.initial), cur = n(c.current);
    const ageDays = (st.nowFn() - Date.parse(d.meta && d.meta.startedAt)) / 86400000;
    const toFloor = cur - n(c.floor);
    const lev = (d.positions || []).map(p => n(p.effLeverage)).filter(Boolean);
    const levTxt = lev.length ? `apalancamiento ${lev.map(x => x.toFixed(2).replace(".", ",")).join(" · ")}x` : "sin cortos abiertos";
    const html = [
      tile("cap-total", "CAPITAL TOTAL", "", usd(cur), `<span class="${cls(c.pnlUsd)}">${susd(c.pnlUsd)} (${pct(c.pnlPct)})</span> desde ${usd(init)} · máx. ${usd(c.peak)}`, true),
      tile("cap-fund", "FINANCIACIÓN COBRADA", "lo que gana la estrategia", `<span class="${cls(c.fundingTotal)}">${susd4(c.fundingTotal)}</span>`, `${n(cnt.payments)} liquidaciones · ${n(cnt.negativePayments)} pagadas`),
      tile("cap-day", "RESULTADO DE HOY", "", `<span class="${cls(c.todayPnlUsd)}">${c.todayPnlUsd == null ? "–" : susd4(c.todayPnlUsd)}</span>`, `financiación de hoy ${susd4(c.fundingToday)}`),
      tile("", "CONTADO", d.selection ? `${(d.selection.chosen || []).length} monedas compradas` : "BTC, ETH y SOL comprados", usd(c.spot), init > 0 ? `${nf0.format(n(c.spot) / Math.max(cur, 1e-9) * 100)} % del capital` : "–"),
      tile("cap-margin", "MARGEN DE LOS CORTOS", "garantía en futuros", usd(c.margin), levTxt),
      tile("", "LÍQUIDO (LIBRE)", "", usd(c.cash), `comisiones pagadas ${susd4(-n(c.fees))}`),
      tile("cap-floor", "MARGEN HASTA EL SUELO", `suelo −${nf0.format(n(c.floorPct) * 100)} %`, c.floorHit ? `<span class="neg">TOCADO</span>` : usd(toFloor), c.floorHit ? `cerrado el ${ddhh(c.floorHit.time)}` : `suelo ${usd(c.floor)} · caída máx. ${pct(-n(c.maxDrawdownPct))}`)
    ].join("");
    setHTML("bfTiles", html);
    const tot = Math.max(1e-9, n(c.spot) + n(c.margin) + n(c.cash));
    $("bfBarSpot").style.width = `${n(c.spot) / tot * 100}%`;
    $("bfBarMargin").style.width = `${Math.max(0, n(c.margin)) / tot * 100}%`;
    $("bfBarCash").style.width = `${Math.max(0, n(c.cash)) / tot * 100}%`;
    const pace = ageDays >= 3 && c.aprSinceStartPct != null ? ` · ritmo anual desde el inicio ${pct(c.aprSinceStartPct, 1)}` : "";
    setHTML("bfSince", `DESDE ${esc(ddhh(d.meta && d.meta.startedAt))}`);
    setHTML("bfChartInfo", `INICIO ${usd(init)} · AHORA ${usd(cur)}${pace ? esc(pace).toUpperCase() : ""}`);
  }

  function renderNext() {
    const d = st.data;
    if (!d) return;
    const pos = d.positions || [];
    const est = pos.reduce((s, p) => s + n(p.nextPaymentEst), 0);
    const txt = d.nextFundingTime
      ? `PRÓXIMO COBRO A LAS ${hhmm(d.nextFundingTime)} (en ${countdown(d.nextFundingTime)}) · ESTIMADO <b class="${cls(est)}">${susd4(est)}</b>`
      : "SIN COBROS PENDIENTES";
    setHTML("bfNext", txt);
  }

  function renderCounters(d) {
    const c = d.counters || {}, cap = d.capital || {};
    const box = (lbl, v, s, k = "") => `<div><div class="lbl">${lbl}</div><div class="v ${k}">${v}</div><div class="s">${s}</div></div>`;
    const pays = n(c.payments), neg = n(c.negativePayments);
    setHTML("bfCounters", [
      box("COBROS", nf0.format(pays - neg), `de ${nf0.format(pays)} liquidaciones (cada 8 h por moneda)`, "pos"),
      box("PAGOS", nf0.format(neg), "veces que la tasa fue negativa", neg ? "neg" : ""),
      box("REBALANCEOS", nf0.format(n(c.rebalances)), "para volver a 2x cuando el precio se mueve mucho"),
      box("LIQUIDACIONES", nf0.format(n(c.liquidations)), "cortos cerrados por falta de margen", n(c.liquidations) ? "neg" : ""),
      box("COMISIONES", susd4(-n(c.fees)), "contado 0,1 % · futuros 0,02 %", "neg"),
      box("CAÍDA MÁXIMA", pct(-n(cap.maxDrawdownPct)), "desde el máximo del capital", n(cap.maxDrawdownPct) > 0.5 ? "neg" : "")
    ].join(""));
  }

  function renderPositions(d) {
    const rows = (d.positions || []).map(p => {
      const apr = p.fundingAprPct == null ? "" : ` <span class="muted">(${pct(p.fundingAprPct, 1)} al año)</span>`;
      const rate = p.fundingRate == null ? "–" : `<span class="${cls(p.fundingRate)}">${sgn(n(p.fundingRate))}${(Math.abs(n(p.fundingRate)) * 100).toFixed(4).replace(".", ",")} %</span>${apr}`;
      const lev = p.effLeverage == null ? "–" : `${n(p.effLeverage).toFixed(2).replace(".", ",")}x`;
      const dist = p.liqPrice && p.markPrice ? ` <span class="muted">(${pct((p.liqPrice / p.markPrice - 1) * 100, 0)})</span>` : "";
      return `<tr class="op-row" data-pos="${esc(p.id)}" tabindex="0" title="Ver el gráfico y el detalle">
        <td><b>${coin(p.coin)}</b></td>
        <td>${esc(String(p.qty).replace(".", ","))}</td>
        <td>${usd(p.spotValue)}</td>
        <td>${usd(p.margin)} <span class="muted">(${p.marginPct == null ? "–" : `${String(p.marginPct).replace(".", ",")} %`})</span></td>
        <td>${lev}</td>
        <td>${price(p.markPrice)}</td>
        <td>${p.liqPrice ? price(p.liqPrice) : "–"}${dist}</td>
        <td>${rate}</td>
        <td>${p.nextFundingTime ? hhmm(p.nextFundingTime) : "–"} <span class="${cls(p.nextPaymentEst)}">${p.nextPaymentEst == null ? "" : susd4(p.nextPaymentEst)}</span></td>
        <td class="${cls(p.fundingCollected)}">${susd4(p.fundingCollected)} <span class="muted">· ${n(p.payments)}</span></td>
        <td class="${cls(p.pnl)}"><b>${susd(p.pnl)}</b></td>
      </tr>`;
    }).join("");
    setHTML("bfPosBody", rows || `<tr><td colspan="11" class="bf-empty">${d.capital && d.capital.floorHit ? "La mesa tocó el suelo y lo cerró todo." : (d.selection ? "Sin posiciones todavía: la mesa abre las monedas elegidas en cuanto lee los precios de BloFin." : "Sin posiciones todavía: la mesa abre las tres monedas en cuanto lee los precios de BloFin.")}</td></tr>`);
    setHTML("bfPosCount", `${(d.positions || []).length} ABIERTAS`);
  }

  const TYPE = {
    abrir: ["st-open", "ABRIR"], cobro: ["st-fund", "COBRO"], pago: ["st-pay", "PAGO"],
    rebalanceo: ["st-pend", "REBALANCEO"], cerrar: ["st-grey", "CERRAR"], seleccion: ["st-pend", "CAMBIO SEMANAL"]
  };

  function renderOps(d) {
    const all = d.events || [];
    const f = st.filter;
    const list = all.filter(e => f === "all" || (f === "funding" ? e.type === "cobro" || e.type === "pago" : e.type !== "cobro" && e.type !== "pago")).slice(0, 200);
    const rows = list.map(e => {
      const t = TYPE[e.type] || ["st-grey", String(e.type).toUpperCase()];
      const amt = e.type === "cobro" || e.type === "pago" ? `<span class="${cls(e.amount)}">${susd4(e.amount)}</span>`
        : e.type === "cerrar" ? `${usd(e.amount)} <span class="${cls(e.pnl)}">(${susd(e.pnl)})</span>` : e.amount == null ? "–" : usd(e.amount);
      return `<tr><td>${esc(ddhh(e.time))}</td><td><span class="st ${t[0]}">${t[1]}</span></td><td>${e.coin ? coin(e.coin) : "–"}</td>` +
        `<td>${amt}</td><td class="muted">${e.fee ? susd4(-n(e.fee)) : "–"}</td><td class="why">${esc(e.detail)}</td></tr>`;
    }).join("");
    setHTML("bfOpsBody", rows || `<tr><td colspan="6" class="bf-empty">Todavía no hay operaciones.</td></tr>`);
    setHTML("bfOpsCount", `${list.length} DE ${all.length}`);
  }

  function renderRules(d) {
    const c = (d.meta && d.meta.config) || {};
    const L = n(c.leverage, 2), band = n(c.rebalanceBand, 2);
    const coins = (c.coins || []).join(", ");
    const r = c.rotation;
    const items = r ? [
      `<b>Qué hace:</b> la misma estrategia que la mesa «BloFin» (contado + corto en futuros para cobrar la financiación), pero con más monedas. Cada ${nf0.format(n(r.everyDays))} días mira cuánto han pagado de media en los últimos ${nf0.format(n(r.lookbackDays))} días estas ${(c.coins || []).length}: ${esc(coins)}, y se queda con las ${nf0.format(n(r.top))} que mejor pagan.`,
      `<b>Cambio semanal:</b> las que salen se cierran y su dinero se reparte entre las que entran; las que siguen no se tocan. Solo entran monedas con un mes entero de historial y con la media positiva; si pagan menos de ${nf0.format(n(r.top))}, el resto espera en líquido.`,
      `<b>Capital:</b> ${usd(c.initialCapital)}, 1/${nf0.format(n(r.top))} para cada moneda. De cada parte, dos tercios al contado y un tercio de margen del corto, que va a ${L}x.`,
      `<b>Rebalanceo, liquidación y suelo:</b> los mismos que la otra mesa: vuelve a ${L}x si el corto sale de ${String(L / band).replace(".", ",")}x–${String(L * band).replace(".", ",")}x, cierra una moneda si su margen baja del ${String(n(c.maintenancePct) * 100).replace(".", ",")} % y lo cierra todo si el capital cae un ${nf0.format(n(c.floorPct) * 100)} %.`,
      `<b>Comisiones simuladas:</b> ${String(n(c.spotFeePct) * 100).replace(".", ",")} % al contado y ${String(n(c.perpFeePct) * 100).replace(".", ",")} % en futuros, también en cada cambio semanal.`,
      `<b>Precios reales, dinero ficticio:</b> lee la API pública de BloFin. No hay cuenta, ni clave, ni órdenes.`,
      `<b>Por qué esta regla:</b> prueba de tres años (dic. 2023 – dic. 2026) con las 30 monedas más grandes de diciembre de 2023, incluidas las que ya no cotizan. Elegida con el primer año y medio; en el año y medio reservado para comprobar dio un 11,6 % al año, frente al 6,1 % de BTC, ETH y SOL. Gana menos cada año (2024 +21 %, 2025 +15 %, 2026 +8 %) porque la financiación ha bajado.`,
      `<b>Riesgo extra:</b> monedas más pequeñas pueden dar subidas bruscas que obligan a rebalancear (en la prueba no hubo liquidaciones a ${L}x).`
    ] : [
      `<b>Qué hace:</b> compra ${esc(coins)} al contado y vende la misma cantidad en futuros perpetuos de BloFin. Lo que gana una pata lo pierde la otra, así que el precio no importa.`,
      `<b>De dónde sale la ganancia:</b> la financiación. BloFin la liquida cada 8 h (01:00, 09:00 y 17:00 en España en invierno). Si la tasa es positiva, el corto cobra; si es negativa, paga.`,
      `<b>Capital:</b> ${usd(c.initialCapital)} repartidos a partes iguales. De cada parte, dos tercios al contado y un tercio de margen del corto, que va a ${L}x.`,
      `<b>Rebalanceo automático:</b> si el apalancamiento real del corto sale de ${String(L / band).replace(".", ",")}x–${String(L * band).replace(".", ",")}x (la moneda subió o bajó mucho), recoloca la moneda para volver a ${L}x. Sin esto, la subida de 2024 habría liquidado el corto en la prueba de tres años.`,
      `<b>Liquidación:</b> si el margen de un corto baja del ${String(n(c.maintenancePct) * 100).replace(".", ",")} % de lo que mueve, se cierra esa moneda y se vuelve a abrir con lo que queda.`,
      `<b>Suelo:</b> si el capital cae un ${nf0.format(n(c.floorPct) * 100)} % por debajo del inicial, se cierra todo y no se reabre.`,
      `<b>Comisiones simuladas:</b> ${String(n(c.spotFeePct) * 100).replace(".", ",")} % al contado y ${String(n(c.perpFeePct) * 100).replace(".", ",")} % en futuros (órdenes que esperan en el libro, nivel VIP0 de BloFin).`,
      `<b>Precios reales, dinero ficticio:</b> lee la API pública de BloFin (precio índice para el contado, precio de marca para el corto, tasa de financiación y su historial). No hay cuenta, ni clave, ni órdenes.`,
      `<b>Resultado esperado</b> según la prueba de tres años: entre el 2 % y el 13 % al año según el ciclo del mercado, con caídas de menos del 1,5 %. En 2026 la financiación está baja (1,7–5,3 % al año).`
    ];
    setHTML("bfRules", items.map(x => `<li>${x}</li>`).join(""));
    setHTML("bfRulesTitle", r ? "Reglas de la mesa BloFin 8 monedas" : "Reglas de la mesa BloFin");
  }

  /** Mesa de 8 monedas: qué monedas ha elegido esta semana y cuánto pagaba cada una. */
  function renderSelection(d) {
    const sec = $("bfSelSection");
    const s = d.selection;
    if (sec) sec.hidden = !s;
    if (!s) return;
    const rows = (s.ranking || []).map((x, i) => `<tr class="${x.chosen ? "" : "muted"}">
        <td>${i + 1}</td><td><b>${coin(x.coin)}</b></td>
        <td class="${cls(x.aprPct)}">${x.aprPct == null ? "–" : pct(x.aprPct, 1)}</td>
        <td>${x.chosen ? `<span class="st st-open">ELEGIDA</span>` : x.enough === false ? "sin un mes de historial" : n(x.aprPct) <= 0 ? "paga negativo" : "fuera"}</td>
      </tr>`).join("");
    setHTML("bfSelBody", rows || `<tr><td colspan="4" class="bf-empty">Todavía no ha elegido: lo hace al arrancar, con el historial de financiación de BloFin.</td></tr>`);
    setHTML("bfSelInfo", `${s.at ? `ELEGIDAS EL ${esc(ddhh(s.at))}` : "SIN ELEGIR"}${s.next ? ` · PRÓXIMO CAMBIO ${esc(ddhh(s.next))}` : ""}`);
    setHTML("bfSelTitle", `Las ${nf0.format(n(s.top))} que mejor pagan · media de ${nf0.format(n(s.lookbackDays))} días`);
  }

  function renderChart(d) {
    const cv = $("bfCanvas");
    if (!cv || !cv.parentElement) return;
    const w = cv.parentElement.clientWidth, h = cv.parentElement.clientHeight;
    if (!w || !h) return;
    const dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const ctx = cv.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const pts = (d.equityCurve || []).map(p => [Date.parse(p.time), n(p.equity)]).filter(p => Number.isFinite(p[0]));
    const init = n(d.capital && d.capital.initial);
    ctx.font = "10px ui-monospace, Menlo, monospace";
    if (pts.length < 2) {
      ctx.fillStyle = "#7d8a9e";
      ctx.fillText("La curva aparece con los primeros minutos de datos.", 10, h / 2);
      return;
    }
    const pad = { l: 58, r: 10, t: 10, b: 20 };
    const t0 = pts[0][0], t1 = pts[pts.length - 1][0];
    let lo = Math.min(init, ...pts.map(p => p[1])), hi = Math.max(init, ...pts.map(p => p[1]));
    const span = Math.max(hi - lo, init * 0.002, 0.01);
    lo -= span * 0.15; hi += span * 0.15;
    const X = (t) => pad.l + (t - t0) / Math.max(1, t1 - t0) * (w - pad.l - pad.r);
    const Y = (v) => pad.t + (1 - (v - lo) / (hi - lo)) * (h - pad.t - pad.b);
    ctx.strokeStyle = "#1c2431"; ctx.fillStyle = "#7d8a9e"; ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const v = lo + (hi - lo) * i / 4, y = Math.round(Y(v)) + 0.5;
      ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke();
      ctx.fillText(nf2.format(v), 4, y + 3);
    }
    ctx.setLineDash([4, 4]); ctx.strokeStyle = "#7d8a9e";
    ctx.beginPath(); ctx.moveTo(pad.l, Y(init)); ctx.lineTo(w - pad.r, Y(init)); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillText(new Date(t0).toLocaleString("es-ES", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }), pad.l, h - 5);
    const endLbl = new Date(t1).toLocaleString("es-ES", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    ctx.fillText(endLbl, w - pad.r - ctx.measureText(endLbl).width, h - 5);
    const up = pts[pts.length - 1][1] >= init;
    const col = up ? "74,222,128" : "248,113,113";
    const g = ctx.createLinearGradient(0, pad.t, 0, h - pad.b);
    g.addColorStop(0, `rgba(${col},.22)`); g.addColorStop(1, `rgba(${col},0)`);
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1]))));
    ctx.lineTo(X(t1), h - pad.b); ctx.lineTo(X(t0), h - pad.b); ctx.closePath();
    ctx.fillStyle = g; ctx.fill();
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1]))));
    ctx.strokeStyle = `rgb(${col})`; ctx.lineWidth = 2; ctx.stroke();
  }

  function render(data, opts = {}) {
    if (!data || !data.capital) return;
    st.data = data;
    if (opts.source) st.source = opts.source;
    if (opts.nowFn) st.nowFn = opts.nowFn;
    const sec = $("blofinDesk");
    if (sec) sec.hidden = false;
    const upd = data.meta && data.meta.updatedAt;
    setHTML("bfUpdated", `${st.source === "pc" ? "EN VIVO DESDE EL PC" : "FOTO PUBLICADA"} · ${esc(ddhh(upd))}`);
    renderTiles(data);
    renderNext();
    renderCounters(data);
    renderPositions(data);
    renderSelection(data);
    renderOps(data);
    renderRules(data);
    renderChart(data);
    if (!st.timer) st.timer = setInterval(renderNext, 1000);
  }

  function clear() {
    st.data = null;
    clearInterval(st.timer);
    st.timer = null;
    const sec = $("blofinDesk");
    if (sec) sec.hidden = true;
  }

  function bind() {
    const open = (e) => {
      const row = e.target.closest("[data-pos]");
      if (!row || (e.type === "keydown" && e.key !== "Enter" && e.key !== " ")) return;
      e.preventDefault();
      window.CTDesk.openPosTab(row.getAttribute("data-pos"), st.data && st.data.selection ? "blofin8" : "blofin");
    };
    $("bfPosBody").addEventListener("click", open);
    $("bfPosBody").addEventListener("keydown", open);
    const f = $("bfOpsFilter");
    if (f) f.addEventListener("click", (e) => {
      const b = e.target.closest("[data-f]");
      if (!b) return;
      st.filter = b.dataset.f;
      f.querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b));
      if (st.data) renderOps(st.data);
    });
    window.addEventListener("resize", () => st.data && renderChart(st.data));
  }
  window.addEventListener("DOMContentLoaded", bind);

  window.CTBlofin = { render, clear, get data() { return st.data; } };
})();
