package com.pgop.cryptotrading

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.JsonObject
import kotlin.math.abs
import kotlin.math.roundToInt

/*
 * Tarjeta «¿Comprar ya o esperar?» de la mesa de 100 (mismos textos y datos que espera.js en la web): las
 * mismas compras del bot hechas al momento, a los 2 y 5 min si al reevaluar siguen bien, o tras una caída y
 * un rebote. Los datos llegan en `espera` dentro del estado (worker/espera.js en el PC).
 */

private fun usd(x: Double) = "${if (x > 0) "+" else if (x < 0) "−" else ""}${Fmt.f2(abs(x))} $"
private fun col(x: Double): Color = if (x == 0.0) C.muted else C.pn(x > 0)
private fun plural(k: Double, one: String, many: String) = "${Fmt.f0(k)} ${if (k == 1.0) one else many}"
private fun whenTxt(ms: Long?) = if (ms == null) "" else java.text.SimpleDateFormat("dd/MM HH:mm", java.util.Locale("es", "ES")).format(java.util.Date(ms))
private fun name(a: JsonObject) = when (a.s("kind")) { "now" -> "Comprar ya (como ahora)"; "wait" -> "Esperar ${Fmt.f0(a.n("min"))} min y reevaluar"; else -> "Esperar caída y rebote" }
private fun short(a: JsonObject) = when (a.s("kind")) { "now" -> "YA"; "wait" -> "${Fmt.f0(a.n("min"))} MIN"; else -> "REBOTE" }

@Composable
private fun Line() = Box(Modifier.fillMaxWidth().height(1.dp).background(C.border))

@Composable
fun EsperaCard(d: Desk) {
    val e = d.remote.o("espera") ?: return
    if (d.deskMode != "main") return
    val p = e.o("params"); val arms = e.objs("arms"); val past = e.o("past")
    val done = e.n("done"); val base = arms.firstOrNull().n("pnl")
    Card {
        CardH(bottom = 8.dp, left = {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                T("¿Comprar ya o esperar?", ts(15f, C.text, weight = FontWeight.Bold))
                Chip(fg = C.amber, bd = C.rgba(245, 176, 65, .4f), bg = C.rgba(245, 176, 65, .08f)) { T("PRUEBA SIMULADA", ts(11f, C.amber, mono = true), maxLines = 1) }
            }
        }, right = { T("DESDE ${whenTxt(e.t("since"))}", lblStyle()) })
        val waits = arms.filter { it.s("kind") == "wait" }.joinToString(" o ") { Fmt.f0(it.n("min")) }
        T("Las mismas compras del bot, con el mismo importe, hechas de ${arms.size} formas. Al esperar $waits min solo compra si la moneda sigue cumpliendo la regla y va más cara que al dar la señal. " +
            "«Caída y rebote» espera a que baje un ${(p.n("dropPct") * 100).roundToInt()} % y suba un ${(p.n("reboundPct") * 100).roundToInt()} %. Es una prueba: el bot sigue comprando como siempre.", ts(13f, C.muted, lh = 1.45f))
        T(plural(done, "señal terminada", "señales terminadas") + (if (e.n("pending") > 0) " · ${Fmt.f0(e.n("pending"))} en curso" else "") +
            (if (e.n("voided") > 0) " · ${plural(e.n("voided"), "anulada", "anuladas")}" else ""), ts(12.5f, C.text, mono = true), Modifier.padding(top = 10.dp, bottom = 6.dp))
        for ((i, a) in arms.withIndex()) {
            Line()
            Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Column(Modifier.weight(1f)) {
                    T(name(a), ts(13.5f, C.text, weight = FontWeight.Bold, lh = 1.35f))
                    T("${plural(a.n("bought"), "compra", "compras")} · ${plural(a.n("wins"), "ganada", "ganadas")}", ts(12f, C.muted, mono = true))
                    past.o("arms").o(a.s("id") ?: "")?.let { x ->
                        T(buildAnnotatedString {
                            append("último mes: "); withStyle(sp(col(x.n("pnl")))) { append(usd(x.n("pnl"))) }; append(" (${plural(x.n("bought"), "compra", "compras")})")
                        }, ts(12f, C.muted, mono = true))
                    }
                }
                Column(horizontalAlignment = androidx.compose.ui.Alignment.End) {
                    T(usd(a.n("pnl")), ts(17f, col(a.n("pnl")), mono = true, weight = FontWeight.Bold), maxLines = 1)
                    if (i > 0 && done > 0) T("${usd(a.n("pnl") - base)} que ya", ts(12f, C.muted, mono = true), maxLines = 1)
                }
            }
        }
        if (past != null) T("Último mes: simulado con precios pasados, ${past.s("label")}, compras de ${Fmt.f0(past.n("amount"))} $.", ts(12.5f, C.muted, lh = 1.45f))
        val sigs = e.objs("signals").take(12)
        if (sigs.isEmpty()) T("Todavía no ha habido ninguna compra desde que empezó la prueba. Suele haber 2 o 3 al día.", ts(13f, C.muted, lh = 1.45f), Modifier.padding(top = 8.dp))
        else {
            Lbl("Últimas señales", Modifier.padding(top = 14.dp, bottom = 6.dp))
            for (s in sigs) {
                Line()
                Column(Modifier.fillMaxWidth().padding(vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        T(s.s("symbol") ?: "", ts(13.5f, C.text, weight = FontWeight.Bold), Modifier.weight(1f), maxLines = 1, ellipsis = true)
                        T(whenTxt(s.t("at")), ts(12f, C.muted, mono = true), maxLines = 1)
                    }
                    if (s.has("void")) T("anulada: ${s.s("void")}", ts(12f, C.muted, lh = 1.4f))
                    else Row(Modifier.fillMaxWidth()) {
                        for (a in arms) Column(Modifier.weight(1f)) {
                            T(short(a), ts(10.5f, C.muted, mono = true), maxLines = 1)
                            EsperaCell(s.o("arms").o(a.s("id") ?: ""))
                        }
                    }
                }
            }
        }
        T("Vende siempre con las reglas automáticas: si vendes a mano en el bot, aquí no cambia. Con menos de 30 señales, la diferencia puede ser suerte.", ts(12.5f, C.muted, lh = 1.45f), Modifier.padding(top = 8.dp))
    }
}

@Composable
private fun EsperaCell(x: JsonObject?) {
    when (x.s("st")) {
        "waiting" -> T("espera", ts(12f, C.amber, mono = true), maxLines = 1)
        "skipped" -> T("no compra", ts(12f, C.muted, mono = true), maxLines = 1)
        "open", "closed" -> {
            T(usd(x.n("pnl")), ts(12.5f, col(x.n("pnl")), mono = true), maxLines = 1)
            if (x.s("st") == "open") T("abierta", ts(11f, C.muted, mono = true), maxLines = 1)
        }
        else -> T("–", ts(12f, C.muted, mono = true))
    }
}
