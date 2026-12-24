/*
 * Mesa Inversiones (SIMULADA) · fondos de bolsa, oro, bonos y bitcoin.
 * Pinta el estado que publica el bot del PC (GET /api/state?desk=inversiones o
 * state/latest-inversiones.json). No manda órdenes: no hay botones.
 */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const n = (v, d = 0) => { const x = Number(v); return Number.isFinite(x) ? x : d; };
  const nf2 = new Intl.NumberFormat("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const nf0 = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0 });
  const nfq = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 6 });
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const sgn = (x) => (x > 0 ? "+" : x < 0 ? "−" : "");
  const usd = (x) => `${nf2.format(n(x))} $`;
  const susd = (x) => `${sgn(n(x))}${nf2.format(Math.abs(n(x)))} $`;
  const num1 = (x, dec = 1) => n(x).toFixed(dec).replace(".", ",");
  const pct = (x, dec = 2) => (x == null ? "–" : `${sgn(n(x))}${num1(Math.abs(n(x)), dec)} %`);
  const cls = (x) => (n(x) > 0 ? "pos" : n(x) < 0 ? "neg" : "");
  const ddhh = (iso) => { const d = new Date(iso); return isNaN(d) ? "–" : d.toLocaleString("es-ES", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); };
  const day = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || "")); return m ? `${m[3]}/${m[2]}/${m[1]}` : "–"; };
  const lbl = (s) => (s === "BTC-USD" ? "BTC" : s);
  function setHTML(id, html) { const el = $(id); if (el && el.innerHTML !== html) el.innerHTML = html; }

  const st = { data: null, source: "" };

  const tile = (k, label, val, sub, big) => `<div class="cap-tile ${k}"><div class="lbl">${label}</div>` +
    `<div class="${big ? "cap-big" : "cap-val"} mono">${val}</div><div class="cap-sub mono">${sub}</div></div>`;

  function renderTiles(d) {
    const c = d.capital, b = d.benchmark, cur = Math.max(1e-9, n(c.current));
    const diff = b ? n(c.pnlPct) - n(b.pnlPct) : null;
    setHTML("invTiles", [
      tile("cap-total", "CAPITAL TOTAL", usd(c.current), `<span class="${cls(c.pnlUsd)}">${susd(c.pnlUsd)} (${pct(c.pnlPct)})</span> desde ${usd(c.initial)}`, true),
      tile("", "SI TODO FUERA AL S&amp;P 500", b ? usd(b.value) : "–", b ? `<span class="${cls(b.pnlPct)}">${pct(b.pnlPct)}</span> · la mesa va <span class="${cls(diff)}">${pct(diff)}</span>` : "todavía sin datos"),
      tile("cap-day", "RESULTADO DE HOY", c.todayPnlUsd == null ? "–" : `<span class="${cls(c.todayPnlUsd)}">${susd(c.todayPnlUsd)}</span>`, d.market && d.market.open ? "bolsa de Nueva York abierta" : "bolsa de Nueva York cerrada"),
      tile("", "INVERTIDO", usd(c.invested), `${nf0.format(n(c.invested) / cur * 100)} % del capital`),
      tile("", "REFUGIO (BIL)", usd(c.refuge), `letras del Tesoro · suelto ${usd(c.cash)}`),
      tile("cap-floor", "FRENO", c.brake ? `<span class="neg">PUESTO</span>` : usd(c.brakeAt), c.brake ? "todo en refugio" : `si baja de ahí, todo a refugio · caída máx. ${pct(-n(c.maxDrawdownPct))}`)
    ].join(""));
    const w = (x) => `${Math.max(0, n(x)) / cur * 100}%`;
    $("invBarInv").style.width = w(c.invested);
    $("invBarRef").style.width = w(c.refuge);
    $("invBarCash").style.width = w(c.cash);
  }

  function renderCounters(d) {
    const c = d.counters || {}, m = d.market || {};
    const box = (l, v, s, k = "") => `<div><div class="lbl">${l}</div><div class="v ${k}">${v}</div><div class="s">${s}</div></div>`;
    setHTML("invCounters", [
      box("COMPRAS Y VENTAS", nf0.format(n(c.trades)), "desde el inicio"),
      box("DIVIDENDOS", susd(c.dividends), "cobrados de los fondos", cls(c.dividends)),
      box("COMISIONES", susd(-n(c.fees)), "bitcoin 0,25 % · fondos 0", n(c.fees) ? "neg" : ""),
      box("CAÍDA MÁXIMA", pct(-n(d.capital.maxDrawdownPct)), "desde el máximo", n(d.capital.maxDrawdownPct) > 5 ? "neg" : ""),
      box("ÚLTIMA DECISIÓN", day(m.lastSession).slice(0, 5), "con los precios del cierre anterior"),
      box("ELECCIÓN DEL MES", day(m.choiceAt).slice(0, 5), "se cambia una vez al mes")
    ].join(""));
    setHTML("invSince", `DESDE ${esc(ddhh(d.meta && d.meta.startedAt))}`);
  }

  // ---- las cuatro partes: qué ha elegido cada una y por qué
  const chip = (on, txt) => `<span class="st ${on ? "st-open" : "st-grey"}">${txt}</span>`;
  function rankRows(p) {
    if (!(p.ranking || []).length) return `<p class="muted small">Todavía no ha elegido.</p>`;
    return `<div class="inv-rank mono">${p.ranking.map((x) => `<div class="${x.used ? "" : "muted"}"><b>${esc(lbl(x.sym))}</b><span class="${x.used ? cls(x.scorePct) : ""}">${pct(x.scorePct, 1)}</span>${x.used ? chip(true, "ELEGIDO") : x.chosen ? chip(false, "NO SUBE") : `<i></i>`}</div>`).join("")}</div>`;
  }
  function partBody(p) {
    if (p.id === "A") return `<p class="small muted">Se queda con los 2 que más han subido en 3, 6 y 12 meses. El que no sube, a refugio.</p>${rankRows(p)}`;
    if (p.id === "B") {
      const tip = p.tipPct == null ? "" : `<p class="small">Señal general (TIP): <b class="${cls(p.tipPct)}">${pct(p.tipPct, 1)}</b>. ${n(p.tipPct) > 0 ? "Se puede invertir." : `Toca protegerse${p.refuge ? ` en ${esc(lbl(p.refuge))}` : ""}.`}</p>`;
      return `<p class="small muted">Se queda con los 4 mejores de 8, solo si la señal general es buena.</p>${tip}${rankRows(p)}`;
    }
    if (p.id === "C") return `<p class="small muted">Compra tras una caída corta (RSI por debajo de 15) si la tendencia larga es buena, y vende al recuperarse (por encima de 70).</p>` +
      `<div class="inv-rank mono">${(p.signals || []).map((x) => `<div><b>${esc(x.sym)}</b><span>${x.rsi == null ? "–" : `RSI ${num1(x.rsi)}`}</span>${chip(x.inside, x.inside ? "DENTRO" : "FUERA")}</div>`).join("")}</div>`;
    return `<p class="small muted">Cada media de precios controla un tercio: dentro si bitcoin está por encima.${p.close ? ` Último cierre: ${nf0.format(n(p.close))} $.` : ""}</p>` +
      `<div class="inv-rank mono">${(p.means || []).map((x) => `<div><b>${x.n} días</b><span>${nf0.format(n(x.sma))} $</span>${chip(x.inside, x.inside ? "DENTRO" : "FUERA")}</div>`).join("") || `<p class="muted small">Todavía sin datos.</p>`}</div>`;
  }
  function renderParts(d) {
    setHTML("invParts", (d.parts || []).map((p) => `<section class="card"><div class="card-h"><b>${esc(p.name)}</b><span class="lbl">${nf0.format(n(p.weightPct))} % DEL CAPITAL</span></div>${partBody(p)}</section>`).join(""));
  }

  function renderPositions(d) {
    const list = d.positions || [];
    setHTML("invPosBody", list.map((p) => `<tr>
        <td><b>${esc(p.label)}</b> <span class="muted">${esc(p.name)}</span></td>
        <td>${usd(p.value)}</td>
        <td>${num1(p.weightPct)} % <span class="muted">/ ${num1(p.targetPct)} %</span></td>
        <td>${nfq.format(n(p.qty))}</td>
        <td>${p.price == null ? "–" : usd(p.price)}</td>
        <td>${n(p.qty) ? usd(p.cost) : "–"}</td>
        <td class="${cls(p.pnl)}">${n(p.qty) ? `<b>${susd(p.pnl)}</b> (${pct(p.pnlPct)})` : "–"}</td>
      </tr>`).join("") || `<tr><td colspan="7" class="bf-empty">Sin posiciones todavía: compra en la próxima sesión de la bolsa de Nueva York.</td></tr>`);
    setHTML("invPosCount", `${list.filter((p) => n(p.qty) > 0).length} ABIERTAS`);
  }

  const TYPE = { compra: ["st-open", "COMPRA"], venta: ["st-grey", "VENTA"], dividendo: ["st-fund", "DIVIDENDO"], freno: ["st-pay", "FRENO"] };
  function renderOps(d) {
    const list = (d.events || []).slice(0, 200);
    setHTML("invOpsBody", list.map((e) => {
      const t = TYPE[e.type] || ["st-grey", String(e.type || "").toUpperCase()];
      return `<tr><td>${esc(ddhh(e.time))}</td><td><span class="st ${t[0]}">${esc(t[1])}</span></td><td>${e.sym ? `<b>${esc(lbl(e.sym))}</b>` : "–"}</td>` +
        `<td>${e.amount == null ? "–" : usd(e.amount)}</td><td class="${cls(e.pnl)}">${e.pnl == null ? "–" : susd(e.pnl)}</td><td class="muted">${n(e.fee) ? susd(-n(e.fee)) : "–"}</td><td class="why">${esc(e.detail)}</td></tr>`;
    }).join("") || `<tr><td colspan="7" class="bf-empty">Todavía no hay operaciones.</td></tr>`);
    setHTML("invOpsCount", `${nf0.format((d.events || []).length)} ANOTADAS`);
  }

  function renderFernando(d) {
    const f = d.fernando || {}, rows = f.rows || [];
    const line = (when, x, extra) => `<tr><td>${when}</td><td><b>${nf2.format(n(x.value))}</b></td><td>${nf2.format(n(x.spy))}</td>${extra}</tr>`;
    const now = f.now ? line("Ahora", f.now, `<td>–</td><td>–</td>`) : "";
    setHTML("invFerBody", now + rows.slice().reverse().map((x) => line(esc(ddhh(x.time)), x, `<td>${nf0.format(n(x.trades))}</td><td>${pct(-n(x.maxDrawdownPct))}</td>`)).join("") ||
      `<tr><td colspan="5" class="bf-empty">Empieza el ${esc(ddhh(f.from))}. Desde ese día todo cuenta desde 100 y cada viernes a las 22:00 se guarda una fila para mandársela a Fernando.</td></tr>`);
  }

  function renderRules(d) {
    const c = (d.meta && d.meta.config) || {};
    const p100 = (x) => `${String(Math.round(n(x) * 10000) / 100).replace(".", ",")} %`;
    setHTML("invRules", [
      `<b>Reparto:</b> 30 % a los 2 mejores de 5 fondos, 30 % a los 4 mejores de 8, 20 % a rebotes de la bolsa y 20 % a bitcoin. Lo que no está invertido espera en BIL, letras del Tesoro de EE. UU.`,
      `<b>Cuándo decide:</b> una vez al día, con los cierres del día anterior, y compra con la bolsa de Nueva York abierta. Los fondos de las dos primeras partes se eligen una vez al mes.`,
      `<b>Ajustes pequeños:</b> solo recoloca cuando algo se separa un ${p100(c.rebalanceBand)} de su objetivo, para no operar por operar.`,
      `<b>Freno:</b> si la cartera cae un ${p100(c.brakePct)} desde su máximo, todo a refugio hasta que el S&P 500 recupere su media de 200 días.`.replace("S&P", "S&amp;P"),
      `<b>Costes:</b> ${p100(c.btcFeePct)} en cada compra o venta de bitcoin. Los fondos van sin comisión, como en el documento.`,
      `<b>Precios reales, dinero ficticio:</b> ${esc((d.meta && d.meta.source) || "Yahoo Finance")}. No hay cuenta, ni clave, ni órdenes.`,
      `<b>Origen:</b> reglas del documento de Fernando sin cambiar nada, para poder comparar las dos versiones.`
    ].map((x) => `<li>${x}</li>`).join(""));
  }

  function renderChart(d) {
    const cv = $("invCanvas");
    if (!cv || !cv.parentElement) return;
    const w = cv.parentElement.clientWidth, h = cv.parentElement.clientHeight;
    if (!w || !h) return;
    const dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const ctx = cv.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.font = "10px ui-monospace, Menlo, monospace";
    const pts = (d.equityCurve || []).map((p) => ({ t: Date.parse(p.time), v: n(p.equity), s: p.spy == null ? null : n(p.spy) })).filter((p) => Number.isFinite(p.t));
    const init = n(d.capital.initial);
    if (pts.length < 2) {
      ctx.fillStyle = "#7d8a9e";
      ctx.fillText("La curva aparece con las primeras horas de datos.", 10, h / 2);
      return;
    }
    const pad = { l: 62, r: 10, t: 10, b: 20 };
    const t0 = pts[0].t, t1 = pts[pts.length - 1].t;
    const all = pts.flatMap((p) => (p.s == null ? [p.v] : [p.v, p.s])).concat(init);
    let lo = Math.min(...all), hi = Math.max(...all);
    const span = Math.max(hi - lo, init * 0.004);
    lo -= span * 0.12; hi += span * 0.12;
    const X = (t) => pad.l + (t - t0) / Math.max(1, t1 - t0) * (w - pad.l - pad.r);
    const Y = (v) => pad.t + (1 - (v - lo) / (hi - lo)) * (h - pad.t - pad.b);
    ctx.strokeStyle = "#1c2431"; ctx.fillStyle = "#7d8a9e"; ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const v = lo + (hi - lo) * i / 4, y = Math.round(Y(v)) + 0.5;
      ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke();
      ctx.fillText(nf2.format(v), 4, y + 3);
    }
    const fmt = (t) => new Date(t).toLocaleString("es-ES", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    ctx.fillText(fmt(t0), pad.l, h - 5);
    ctx.fillText(fmt(t1), w - pad.r - ctx.measureText(fmt(t1)).width, h - 5);
    const line = (get, color, width, dash) => {
      ctx.beginPath();
      let on = false;
      for (const p of pts) { const v = get(p); if (v == null) continue; if (on) ctx.lineTo(X(p.t), Y(v)); else ctx.moveTo(X(p.t), Y(v)); on = true; }
      ctx.setLineDash(dash); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(); ctx.setLineDash([]);
    };
    line(() => init, "#4a5568", 1, [2, 4]);
    line((p) => p.s, "#ffb020", 1.5, [6, 4]);
    line((p) => p.v, "#60a5fa", 2, []);
  }

  function render(data, opts = {}) {
    if (!data || !data.capital) return;
    st.data = data;
    if (opts.source) st.source = opts.source;
    $("invDesk").hidden = false;
    setHTML("invUpdated", `${st.source === "pc" ? "EN VIVO DESDE EL PC" : "FOTO PUBLICADA"} · ${esc(ddhh(data.meta && data.meta.updatedAt))}`);
    const errs = (data.errors || []).map((e) => esc(typeof e === "string" ? e : e.message || JSON.stringify(e)));
    const err = $("invErrors");
    err.hidden = !errs.length;
    setHTML("invErrors", errs.length ? `<b class="amber">Datos con problemas:</b> ${errs.join(" · ")}` : "");
    renderTiles(data);
    renderCounters(data);
    renderParts(data);
    renderPositions(data);
    renderOps(data);
    renderFernando(data);
    renderRules(data);
    renderChart(data);
  }

  function clear() {
    st.data = null;
    const sec = $("invDesk");
    if (sec) sec.hidden = true;
  }

  window.addEventListener("resize", () => st.data && renderChart(st.data));
  window.CTInversiones = { render, clear, get data() { return st.data; } };
})();
