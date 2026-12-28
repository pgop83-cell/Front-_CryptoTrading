package com.pgop.cryptotrading

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.JsonObject
import kotlin.math.abs
import kotlin.math.max

/*
 * Mesa Scalping (SIMULADA): patrones de velas de 5 min confirmados con el libro de órdenes de BloFin.
 * Pinta lo que publica el bot del PC (GET /api/state?desk=scalping o state/latest-scalping.json), con los
 * mismos apartados y textos que scalping.js en la web. Sin botones: es automática y no manda órdenes.
 */

private fun scDm(ms: Long?): String =
    ms?.let { java.text.SimpleDateFormat("dd/MM HH:mm", Fmt.ES).apply { timeZone = java.util.TimeZone.getTimeZone(Fmt.zone) }.format(java.util.Date(it)) } ?: "–"
private fun sgn(v: Double) = if (v > 0) "+" else if (v < 0) "−" else ""
/** Los resultados son de céntimos: por debajo de 1 $ se enseñan con 3 decimales. */
private fun scUsd(v: Double): String { val dec = if (abs(v) < 1) 3 else 2; return "${sgn(v)}${Fmt.num(abs(v), dec, dec)}\u00A0$" }
private fun scPct(v: Double, dec: Int = 2) = "${sgn(v)}${Fmt.num(abs(v), dec, dec)} %"
private fun JsonObject?.pctOr(k: String, dec: Int = 3) = if (has(k)) scPct(n(k), dec) else "–"
private fun col(v: Double) = if (v > 0) C.green else if (v < 0) C.red else C.text
private fun JsonObject?.patterns() = a("patterns").mapNotNull { it.s() }.joinToString(" + ")
private fun Modifier.scLine() = this.drawBehind { drawRect(C.border, Offset(0f, size.height - 1.dp.toPx()), Size(size.width, 1.dp.toPx())) }
private val scTitle get() = ts(17f, C.text, weight = FontWeight.SemiBold)
private val scSmall get() = ts(13f, C.muted, lh = 1.45f)

@Composable
private fun ScTag(text: String, fg: Color) {
    Box(Modifier.clip(RoundedCornerShape(3.dp)).background(if (fg == C.muted) Color(0xFF1E2633) else fg.copy(alpha = .14f)).padding(horizontal = 7.dp, vertical = 3.dp)) {
        T(text, ts(11f, fg, mono = true, weight = FontWeight.Bold, ls = 0.04f), maxLines = 1)
    }
}
@Composable
private fun DirTag(dir: Double) = ScTag(if (dir > 0) "▲ ALZA" else "▼ BAJA", if (dir > 0) C.green else C.red)

@Composable
fun ScalpingNote(@Suppress("UNUSED_PARAMETER") d: Desk) {
    T(buildAnnotatedString {
        withStyle(sp(C.amber, bold = true)) { append("Mesa Scalping · simulación") }
        append(" · operaciones cortas, de una hora como mucho, en BTC, ETH y SOL. Busca los patrones de velas de tus láminas y entra solo si el libro de órdenes de BloFin los confirma. Precios reales, sin dinero ni órdenes.")
    }, scSmall)
}

@Composable
fun ScalpingScreen(d: Desk) {
    @Suppress("UNUSED_VARIABLE") val rev = d.rev
    val s = d.blofin
    if (s == null || s.o("lab") == null) {
        Card { T("Cargando la mesa Scalping…", ts(15f, C.muted)) }
        return
    }
    ScCapital(d, s)
    ScNow(d, s)
    ScBook(s)
    ScChart(s)
    ScTrades(s)
    ScPatterns(s)
    ScRules(s)
}

@Composable
private fun ScCapital(d: Desk, s: JsonObject) {
    val c = s.o("capital"); val k = s.o("counters")
    val tile: @Composable (Modifier, String, String, String, Color) -> Unit = { m, l, v, sub, color ->
        CapTile(m, "") {
            CapLbl(l)
            T(v, ts(20f, color, mono = true, weight = FontWeight.Bold), Modifier.padding(top = 4.dp))
            T(sub, ts(12f, C.muted, mono = true, lh = 1.4f), Modifier.padding(top = 3.dp))
        }
    }
    val day = "${Fmt.f0(c.n("dailyLossPct") * 100)} %"
    val (brake, why, bCol) = when {
        c.o("floorHit") != null -> Triple("PARADA", "tocó el suelo: ya no abre", C.red)
        c.b("dayStop") -> Triple("HASTA MAÑANA", "perdió el $day hoy", C.red)
        else -> Triple("EN MARCHA", "para si pierde $day en un día o baja de ${Fmt.usd(c.n("floor")).replace(' ', '\u00A0')}", C.green)
    }
    Card {
        CardH(bottom = 8.dp, left = {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                T("Capital de un vistazo", scTitle)
                Chip(fg = C.amber, bd = C.rgba(245, 176, 65, .4f), bg = C.rgba(245, 176, 65, .08f)) { T("SIMULADO · SIN DINERO REAL", ts(11f, C.amber, mono = true), maxLines = 1) }
            }
        }, right = { T("${if (d.blofinSource == "pc") "EN VIVO DESDE EL PC" else "FOTO PUBLICADA"} · ${scDm(s.o("meta").t("updatedAt"))}", lblStyle()) })
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            CapTile(Modifier.fillMaxWidth(), "total", pad = PaddingValues(14.dp)) {
                CapLbl("CAPITAL TOTAL")
                T(Fmt.usd(c.n("current")), ts(40f, C.pn(c.n("pnlUsd") >= 0), mono = true, weight = FontWeight.Bold, ls = -0.01f), Modifier.padding(top = 2.dp))
                T("${scUsd(c.n("pnlUsd"))} (${scPct(c.n("pnlPct"))}) desde ${Fmt.usd(c.n("initial"))}", ts(12.5f, col(c.n("pnlUsd")), mono = true), Modifier.padding(top = 3.dp))
            }
            Grid2(items = listOf(
                { m -> tile(m, "RESULTADO DE HOY", scUsd(c.n("todayPnlUsd")), "caída máx. ${scPct(-c.n("maxDrawdownPct"))}", col(c.n("todayPnlUsd"))) },
                { m -> tile(m, "OPERACIONES", Fmt.f0(k.n("closedTrades")), if (k.has("winPct")) "${Fmt.f0(k.n("wins"))} ganadas · ${Fmt.f0(k.n("winPct"))} %" else "todavía ninguna cerrada", C.text) },
                { m -> tile(m, "COMISIONES", scUsd(-k.n("fees")), "sin ellas iría ${scUsd(k.n("gross"))}", if (k.n("fees") > 0) C.red else C.text) },
                { m -> tile(m, "FRENO", brake, why, bCol) }
            ))
            T("${Fmt.f0(k.n("signals"))} señales · ${Fmt.f0(k.n("bookAgainst"))} descartadas por el libro · ${Fmt.f0(k.n("missed"))} sin entrar", ts(12f, C.muted, mono = true, lh = 1.5f))
        }
    }
}

/** Qué pasa ahora en cada moneda: posición, orden puesta, señal a la espera o nada. */
@Composable
private fun ScNow(d: Desk, s: JsonObject) {
    val live = d.blofinSource == "pc"
    val lean = { m: JsonObject, k: String -> if (live && m.has(k)) "${sgn(m.n(k))}${Fmt.f0(abs(m.n(k)) * 100)}" else "–" }
    Card {
        T("Ahora mismo", scTitle)
        T("El libro va de −100 (todo ventas pendientes) a +100 (todo compras).", scSmall, Modifier.padding(top = 2.dp, bottom = 8.dp))
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            for (m in s.objs("market")) {
                val coin = m.s("coin")
                val of = { k: String -> s.objs(k).firstOrNull { it.s("coin") == coin } }
                val p = of("positions"); val o = of("orders"); val w = of("waiting")
                val sh = RoundedCornerShape(6.dp)
                Column(Modifier.fillMaxWidth().clip(sh).background(C.panel2).border(1.dp, C.border, sh).padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        T(coin ?: "?", ts(16f, C.text, mono = true, weight = FontWeight.Bold))
                        T(if (m.b("live")) Fmt.f2(m.n("price")) else "sin datos", ts(13f, if (m.b("live")) C.text else C.amber, mono = true), Modifier.weight(1f))
                        (p ?: o ?: w)?.let { DirTag(it.n("dir")) }
                        ScTag(if (p != null) "DENTRO" else if (o != null) "ORDEN PUESTA" else if (w != null) "SEÑAL" else "MIRANDO", if (p != null) C.blue else if (o != null || w != null) C.amber else C.muted)
                    }
                    T("libro ${lean(m, "imbalance")} · último minuto ${lean(m, "flow")}", ts(12f, C.muted, mono = true))
                    if (p != null) {
                        T(buildAnnotatedString {
                            append("${p.patterns()}. Entró a ${Fmt.f2(p.n("entry"))} con ${Fmt.usd(p.n("notional"))}. Objetivo ${Fmt.f2(p.n("take"))}, stop ${Fmt.f2(p.n("stop"))}. Va ")
                            withStyle(sp(col(p.n("pnl")), bold = true)) { append(scUsd(p.n("pnl"))) }; append(".")
                        }, scSmall)
                    } else if (o != null) T("${o.patterns()}. Orden límite a ${Fmt.f2(o.n("price"))}, esperando turno.", scSmall)
                    else if (w != null) T("${w.patterns()}. Esperando a que el libro lo confirme.", scSmall)
                }
            }
        }
    }
}

@Composable
private fun ScBook(s: JsonObject) {
    val l = s.o("lab")
    @Composable
    fun line(name: String, cnt: String, v: String) = Row(Modifier.fillMaxWidth().scLine().padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        T(name, ts(14f, C.text), Modifier.weight(1.4f))
        T("${Fmt.f0(l.n(cnt))} veces", ts(12.5f, C.muted, mono = true), Modifier.weight(1f), align = TextAlign.End)
        T(l.pctOr(v), ts(14f, col(l.n(v)), mono = true, weight = FontWeight.Bold), Modifier.weight(1f), align = TextAlign.End)
    }
    Card {
        T("¿Ayuda el libro de órdenes?", scTitle)
        T("Lo que se mueve el precio a favor a los 15 min de cada patrón. Para ganar tiene que superar las comisiones: al menos ${Fmt.f2(l.n("costPct"))} %.", scSmall, Modifier.padding(top = 4.dp, bottom = 4.dp))
        line("Libro a favor", "favN", "favPct")
        line("Libro en contra", "againstN", "againstPct")
        line("Todos", "n", "movePct")
        T(if (l.n("favN") < 200) "Aún hay pocos casos: hasta unos 200 con el libro a favor, la diferencia puede ser suerte." else "Compara «a favor» y «en contra»: si salen parecidos, el libro no aporta nada.", scSmall, Modifier.padding(top = 8.dp))
    }
}

@Composable
private fun ScChart(s: JsonObject) {
    val init = s.o("capital").n("initial")
    val pts = s.objs("equityCurve").mapNotNull { p -> p.t("time")?.let { it to p.n("equity") } }
    Card {
        CardH(left = { T("Curva de capital", scTitle) }, right = { T("DESDE ${scDm(s.o("meta").t("startedAt"))}", lblStyle()) })
        if (pts.size < 2) { T("La curva aparece con los primeros minutos de datos.", ts(12f, C.muted, mono = true)); return@Card }
        val t0 = pts.first().first; val t1 = pts.last().first
        var lo = minOf(init, pts.minOf { it.second }); var hi = maxOf(init, pts.maxOf { it.second })
        val span = max(hi - lo, init * 0.002)
        lo -= span * 0.12; hi += span * 0.12
        val color = if (pts.last().second >= init) C.green else C.red
        Row(Modifier.fillMaxWidth().height(180.dp)) {
            Column(Modifier.fillMaxHeight().padding(end = 6.dp), verticalArrangement = Arrangement.SpaceBetween) {
                for (i in 4 downTo 0) T(Fmt.f2(lo + (hi - lo) * i / 4), ts(10f, C.muted, mono = true, lh = 1f), maxLines = 1)
            }
            Canvas(Modifier.weight(1f).fillMaxHeight()) {
                val x = { t: Long -> (t - t0).toFloat() / max(1L, t1 - t0).toFloat() * size.width }
                val y = { v: Double -> ((1 - (v - lo) / (hi - lo)) * size.height).toFloat() }
                for (i in 0..4) { val yy = size.height * i / 4f; drawLine(Color(0xFF1C2431), Offset(0f, yy), Offset(size.width, yy), 1f) }
                drawLine(C.muted, Offset(0f, y(init)), Offset(size.width, y(init)), 1.5f, pathEffect = PathEffect.dashPathEffect(floatArrayOf(10f, 10f)))
                val path = Path()
                pts.forEachIndexed { i, (t, v) -> if (i == 0) path.moveTo(x(t), y(v)) else path.lineTo(x(t), y(v)) }
                drawPath(path, color, style = Stroke(width = 2.dp.toPx()))
            }
        }
        Row(Modifier.fillMaxWidth().padding(top = 4.dp), horizontalArrangement = Arrangement.SpaceBetween) {
            T(scDm(t0), ts(10.5f, C.muted, mono = true)); T(scDm(t1), ts(10.5f, C.muted, mono = true))
        }
    }
}

@Composable
private fun ScTrades(s: JsonObject) {
    val list = s.objs("trades").take(40)
    Card {
        T(titleWithLbl("Operaciones cerradas", "${Fmt.f0(s.o("counters").n("closedTrades"))} en total"), titleStyle, Modifier.padding(bottom = 4.dp))
        if (list.isEmpty()) T("Todavía no ha cerrado ninguna. Puede pasar horas sin operar: necesita un patrón y que el libro lo confirme.", scSmall)
        for (t in list) Column(Modifier.fillMaxWidth().scLine().padding(horizontal = 2.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                T(t.s("coin") ?: "?", ts(14f, C.text, mono = true, weight = FontWeight.Bold))
                DirTag(t.n("dir"))
                when (t.s("reason")) {
                    "objetivo" -> ScTag("OBJETIVO", C.green)
                    "stop" -> ScTag("STOP", C.red)
                    else -> ScTag("TIEMPO", C.muted)
                }
                T(scUsd(t.n("pnlNet")), ts(14f, col(t.n("pnlNet")), mono = true, weight = FontWeight.Bold), Modifier.weight(1f), align = TextAlign.End)
            }
            T("${scDm(t.t("time"))} · ${t.patterns()}", ts(12.5f, C.text, lh = 1.4f))
            T("${Fmt.f2(t.n("entry"))} → ${Fmt.f2(t.n("exit"))} · ${Fmt.f0(t.n("holdMinutes"))} min · comisiones ${scUsd(-t.n("fees"))}", ts(12f, C.muted, mono = true, lh = 1.4f))
        }
    }
}

@Composable
private fun ScPatterns(s: JsonObject) {
    var all by remember { mutableStateOf(false) }
    val rows = s.o("lab").objs("patterns")
    Card {
        T("Qué hace cada patrón", scTitle)
        T("Movimiento medio a favor a los 15 min, se opere o no.", scSmall, Modifier.padding(top = 2.dp, bottom = 4.dp))
        if (rows.isEmpty()) T("Los primeros datos salen a los 15 min del primer patrón.", scSmall)
        for (p in if (all) rows else rows.take(8)) Row(Modifier.fillMaxWidth().scLine().padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                T(p.s("name") ?: "", ts(14f, C.text))
                T("${Fmt.f0(p.n("n"))} veces · acierta ${Fmt.f0(p.n("upPct"))} %", ts(12f, C.muted, mono = true))
            }
            if (p.b("used")) ScTag("SE OPERA", C.blue)
            T(p.pctOr("movePct"), ts(14f, col(p.n("movePct")), mono = true, weight = FontWeight.Bold), align = TextAlign.End)
        }
        if (rows.size > 8) Btn(if (all) "Ver menos" else "Ver los ${rows.size}", modifier = Modifier.padding(top = 10.dp), size = 13f, pad = PaddingValues(horizontal = 14.dp, vertical = 10.dp)) { all = !all }
    }
}

@Composable
private fun ScRules(s: JsonObject) {
    val c = s.o("meta").o("config")
    val p = { k: String -> "${Fmt.num(c.n(k) * 100, 0, 2)} %" }
    val x = { k: String -> Fmt.num(c.n(k), 0, 1) }
    val names = s.o("meta").a("patternNames").mapNotNull { it.s() }
    val items = listOf(
        "Señal" to "al cerrar cada vela de ${x("candleMinutes")} min busca los patrones de tus láminas. Opera ${names.size}: ${names.joinToString(", ").lowercase(Fmt.ES)}.",
        "Confirmación" to "durante ${x("confirmSeconds")} s mira el libro de órdenes. Entra solo si lo pendiente se inclina un ${p("minImbalance")} a favor y las operaciones del último minuto también.",
        "Entrada" to "orden límite en el mejor precio, un tercio del capital por moneda y sin apalancar. Hace cola como una de verdad; si en ${x("orderSeconds")} s no entra, se cancela.",
        "Salida" to "objetivo de ${x("takeAtr")} veces el rango medio de las velas (mínimo ${p("minTakePct")}), stop de ${x("stopAtr")} vez ese rango o ${x("maxHoldMinutes")} min.",
        "Comisiones" to "${p("makerFeePct")} con orden límite y ${p("takerFeePct")} a mercado, las de BloFin. No cuenta la financiación de los futuros.",
        "Frenos" to "si pierde un ${p("dailyLossPct")} en un día, no abre más hasta mañana. Si pierde un ${p("floorPct")} en total, deja de abrir.",
        "Qué esperar" to "en 3 años de velas, estos patrones solos perdieron de media un 0,10 % por operación, y ninguna de 120 variantes ganó. La prueba es ver si el libro de órdenes lo cambia.",
        "Precios reales, dinero ficticio" to "lee la API pública de BloFin. No hay cuenta, ni clave, ni órdenes."
    )
    Card {
        T("Reglas de la mesa Scalping", scTitle, Modifier.padding(bottom = 10.dp))
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            for ((k, v) in items) T(buildAnnotatedString {
                withStyle(sp(C.text, bold = true)) { append("$k: ") }
                append(v)
            }, ts(13f, C.muted, lh = 1.5f))
        }
    }
}
