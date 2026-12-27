/*
 * Tarjeta «¿Comprar ya o esperar?» de la mesa de 100: las mismas compras del bot, hechas al momento, a los
 * 2 y 5 minutos si al reevaluar siguen bien, o tras una caída y un rebote. Todo simulado.
 * Los datos llegan en `espera` dentro del estado (worker/espera.js en el PC). La pinta app.js.
 */
(function () {
  "use strict";
  const nf2 = new Intl.NumberFormat("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const num = (v) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const usd = (x) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${nf2.format(Math.abs(x))} $`;
  const cls = (x) => (x > 0 ? "pos" : x < 0 ? "neg" : "muted");
  const plural = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  const when = (t) => { const d = new Date(t); return isNaN(d) ? "" : d.toLocaleString("es-ES", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); };

  const name = (a) => (a.kind === "now" ? "Comprar ya (como ahora)" : a.kind === "wait" ? `Esperar ${num(a.min)} min y reevaluar` : "Esperar caída y rebote");
  const short = (a) => (a.kind === "now" ? "YA" : a.kind === "wait" ? `${num(a.min)} MIN` : "REBOTE");

  /** Una compra de la prueba, en una celda: resultado, abierta, esperando o descartada (con el motivo al pasar el ratón). */
  function cell(x) {
    if (!x) return "–";
    if (x.st === "waiting") return `<span class="amber">espera</span>`;
    if (x.st === "skipped") return `<span class="muted" title="${esc(x.why || "")}">no compra</span>`;
    const v = num(x.pnl), late = x.afterMin ? `Comprada a los ${nf2.format(num(x.afterMin))} min, ${usd(num(x.entryPct)).replace("$", "%")} frente a la señal` : "";
    return `<span class="${cls(v)}" title="${esc(late)}">${usd(v)}</span>${x.st === "open" ? `<div class="muted">abierta</div>` : ""}`;
  }

  function html(e) {
    const p = e.params || {}, arms = e.arms || [], base = num((arms[0] || {}).pnl), done = num(e.done);
    const best = done ? Math.max(...arms.map(a => num(a.pnl))) : null;
    const rows = arms.map((a, i) => {
      const past = e.past && e.past.arms[a.id], v = num(a.pnl);
      return `<tr${done && v === best && best !== base ? ` class="best"` : ""}><td>${esc(name(a))}</td>
        <td>${plural(num(a.bought), "compra", "compras")}<div class="muted">${plural(num(a.wins), "ganada", "ganadas")}</div></td>
        <td class="${cls(v)}"><b>${usd(v)}</b>${i && done ? `<div class="muted">${usd(v - base)} que ya</div>` : ""}</td>
        ${e.past ? `<td class="${past ? cls(past.pnl) : ""}">${past ? usd(past.pnl) : "–"}<div class="muted">${past ? plural(past.bought, "compra", "compras") : ""}</div></td>` : ""}</tr>`;
    }).join("");
    const list = (e.signals || []).slice(0, 12).map(s => `<tr><td><b>${esc(s.symbol)}</b><div class="muted">${when(s.at)}</div></td>${s.void
      ? `<td colspan="${arms.length}" class="muted">anulada: ${esc(s.void)}</td>`
      : arms.map(a => `<td>${cell(s.arms[a.id])}</td>`).join("")}</tr>`).join("");
    const waits = arms.filter(a => a.kind === "wait").map(a => num(a.min)).join(" o ");
    return `<div class="small esp-text">Las mismas compras del bot, con el mismo importe, hechas de ${arms.length} formas. Al esperar ${esc(waits)} min solo compra si la moneda sigue cumpliendo la regla y va más cara que al dar la señal. «Caída y rebote» espera a que baje un ${Math.round(num(p.dropPct) * 100)} % y suba un ${Math.round(num(p.reboundPct) * 100)} %. Es una prueba: el bot sigue comprando como siempre.</div>
      <div class="esp-count mono">${plural(done, "señal terminada", "señales terminadas")}${num(e.pending) ? ` · ${num(e.pending)} en curso` : ""}${num(e.voided) ? ` · ${plural(num(e.voided), "anulada", "anuladas")}` : ""}</div>
      <div class="table-wrap"><table class="mono esp-table"><thead><tr><th>FORMA DE COMPRAR</th><th>COMPRAS</th><th>RESULTADO</th>${e.past ? `<th>ÚLTIMO MES (SIMULADO)</th>` : ""}</tr></thead><tbody>${rows}</tbody></table></div>
      ${e.past ? `<div class="small muted esp-text">Último mes: ${esc(e.past.label)}, con compras de ${num(e.past.amount)} $ y precios pasados.</div>` : ""}
      ${list ? `<div class="esp-sub lbl">ÚLTIMAS SEÑALES</div><div class="table-wrap"><table class="mono esp-table esp-list"><thead><tr><th>MONEDA</th>${arms.map(a => `<th>${esc(short(a))}</th>`).join("")}</tr></thead><tbody>${list}</tbody></table></div>`
        : `<div class="small muted esp-text">Todavía no ha habido ninguna compra desde que empezó la prueba. Suele haber 2 o 3 al día.</div>`}
      <div class="small muted esp-text">Vende siempre con las reglas automáticas: si vendes a mano en el bot, aquí no cambia. Con menos de 30 señales, la diferencia puede ser suerte.</div>`;
  }

  window.CTEspera = {
    /** `e`: el bloque del estado, o null si esta mesa o esta versión del bot no lo tiene (tarjeta oculta). */
    render(e) {
      const card = document.getElementById("esperaCard");
      if (!card) return;
      card.hidden = !e;
      if (!e) return;
      document.getElementById("esperaSince").textContent = `DESDE ${when(e.since)}`;
      const body = document.getElementById("esperaBody"), out = html(e);
      if (body.dataset.html !== out) { body.dataset.html = out; body.innerHTML = out; }
    }
  };
})();
