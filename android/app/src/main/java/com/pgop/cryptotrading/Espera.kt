package com.pgop.cryptotrading

import androidx.compose.runtime.Composable
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle

/*
 * Nota de las mesas con las reglas de la principal y otra forma de comprar: «Espera 2 min», «Caída y rebote»
 * y «Tendencia 3 h» (worker/entrada-espera.js en el PC).
 */

private fun plural(k: Double, one: String, many: String) = "${Fmt.f0(k)} ${if (k == 1.0) one else many}"
private fun whenTxt(ms: Long?) = if (ms == null) "" else java.text.SimpleDateFormat("dd/MM HH:mm", java.util.Locale("es", "ES")).format(java.util.Date(ms))

/** Mesas con las reglas de la principal y otra forma de comprar: el `id` es el del PC (?desk=) y el de su foto (state/latest-<id>.json). */
val WAIT_DESKS = listOf("espera2", "rebote", "tendencia")

/** Qué hace la mesa, cómo va frente a la principal y, si espera, qué tiene en espera (mismos textos que la web). */
@Composable
fun WaitNote(d: Desk) {
    val trend = d.deskMode == "tendencia"
    val w = if (trend) d.trendDesk else d.waitDesks
    T(buildAnnotatedString {
        withStyle(sp(C.amber, bold = true)) { append(if (trend) "Tendencia 3 h · simulación" else if (d.deskMode == "espera2") "Espera 2 min · simulación" else "Caída y rebote · simulación") }
        append(if (trend) " · mismas reglas e importes que la principal y también compra a la primera, pero " else " · mismas reglas e importes que la principal, pero al dar la señal no compra: ")
        append(if (trend) "solo si la recta de tendencia de las últimas 3 horas sube." else if (d.deskMode == "espera2") "a los 2 minutos la vuelve a mirar y compra solo si sigue cumpliendo la regla y va más cara."
            else "espera a que caiga un 10 % y rebote un 10 %, como mucho 30 minutos.")
        append(" Tiene su propio saldo${if (w != null) " de ${Fmt.f0(w.n("capital"))} $" else ""} y se enciende y apaga con la principal.")
    }, ts(13f, C.muted, lh = 1.45f))
    if (w != null) T(buildAnnotatedString {
        withStyle(sp(C.muted)) { append("DESDE ${whenTxt(w.t("since"))}") }
        for (x in w.objs("sides")) {
            append("\n")
            val label = (x.s("label") ?: "").uppercase()
            if (x.s("id") == d.deskMode) withStyle(sp(C.text, bold = true)) { append(label) } else append(label)
            append(": "); withStyle(sp(C.pn(x.n("pnl") >= 0), bold = true)) { append(Fmt.sUsd(x.n("pnl"))) }
            append(" (${if (x.has("pct")) Fmt.sPct(x.n("pct")) else "–"}) · ${plural(x.n("closed"), "venta", "ventas")}")
        }
    }, ts(12.5f, C.text, mono = true, lh = 1.6f))
    val q = d.remote.o("waits") ?: return
    T("${plural(q.n("signals"), "señal", "señales")} · ${plural(q.n("bought"), "comprada", "compradas")} · ${plural(q.n("skipped"), "descartada", "descartadas")}", ts(12.5f, C.text, mono = true))
    val waiting = q.objs("waiting")
    if (waiting.isNotEmpty()) T("EN ESPERA: " + waiting.joinToString(", ") { "${it.s("symbol")} (hasta las ${java.text.SimpleDateFormat("HH:mm", java.util.Locale("es", "ES")).format(java.util.Date(it.t("dueMs") ?: 0L))})" },
        ts(12.5f, C.amber, mono = true, lh = 1.5f))
    val last = q.objs("last").take(3)
    if (last.isNotEmpty()) T("Últimas descartadas: " + last.joinToString(" · ") { "${it.s("symbol")} (${it.s("why")})" }, ts(12f, C.muted, lh = 1.45f))
}
