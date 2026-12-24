package com.pgop.cryptotrading

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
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
import kotlin.math.max

/*
 * Mesa Inversiones (SIMULADA): fondos de bolsa, oro, bonos y bitcoin.
 * Pinta lo que publica el bot del PC (GET /api/state?desk=inversiones o state/latest-inversiones.json),
 * con los mismos apartados que inversiones.js en la web. Sin botones: es automática y no manda órdenes.
 */

private fun invDm(ms: Long?, pattern: String = "dd/MM HH:mm"): String =
    ms?.let { java.text.SimpleDateFormat(pattern, Fmt.ES).apply { timeZone = java.util.TimeZone.getTimeZone(Fmt.zone) }.format(java.util.Date(it)) } ?: "–"
private fun invPct(v: Double, dec: Int = 2) = "${if (v > 0) "+" else ""}${Fmt.num(v, dec, dec)} %"
private fun invLbl(s: String?) = if (s == "BTC-USD") "BTC" else s ?: "–"
private fun signCol(v: Double) = if (v > 0) C.green else if (v < 0) C.red else C.text
private fun Modifier.rowLine() = this.drawBehind { drawRect(C.border, Offset(0f, size.height - 1.dp.toPx()), Size(size.width, 1.dp.toPx())) }
private val invTitle get() = ts(17f, C.text, weight = FontWeight.SemiBold)

@Composable
fun InversionesNote(d: Desk) {
    T(buildAnnotatedString {
        withStyle(sp(C.amber, bold = true)) { append("Mesa Inversiones · simulación") }
        append(" · la parte de inversión del documento de Fernando, copiada tal cual: fondos de bolsa, oro, bonos y bitcoin. Decide una vez al día y es para meses, no para horas. Precios reales, sin dinero ni órdenes.")
    }, ts(13f, C.muted, lh = 1.45f))
    if (d.invError.isNotEmpty()) T(d.invError, ts(13f, C.red, lh = 1.45f))
}

@Composable
fun InversionesScreen(d: Desk) {
    @Suppress("UNUSED_VARIABLE") val rev = d.rev
    val s = d.blofin
    if (s == null) {
        Card { T("Cargando la mesa Inversiones…", ts(15f, C.muted)) }
        return
    }
    InvCapital(d, s)
    InvChart(s)
    InvPositions(s)
    for (p in s.objs("parts")) InvPart(p)
    InvCounters(s)
    InvOps(s)
    InvCompare(s)
    InvRules(s)
}

@Composable
private fun InvCapital(d: Desk, s: JsonObject) {
    val c = s.o("capital"); val b = s.o("benchmark")
    val cur = c.n("current"); val pnl = c.n("pnlUsd")
    val open = s.o("market").b("open")
    val tile: @Composable (Modifier, String, String, Color, String) -> Unit = { m, l, v, col, sub ->
        CapTile(m, "") {
            CapLbl(l)
            T(v, ts(21f, col, mono = true, weight = FontWeight.Bold), Modifier.padding(top = 4.dp))
            T(sub, ts(12.5f, C.muted, mono = true, lh = 1.4f), Modifier.padding(top = 3.dp))
        }
    }
    Card {
        CardH(bottom = 8.dp, left = {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                T("Capital de un vistazo", invTitle)
                Chip(fg = C.amber, bd = C.rgba(245, 176, 65, .4f), bg = C.rgba(245, 176, 65, .08f)) { T("SIMULADO · SIN DINERO REAL", ts(11f, C.amber, mono = true), maxLines = 1) }
            }
        }, right = { T("${if (d.blofinSource == "pc") "EN VIVO DESDE EL PC" else "FOTO PUBLICADA"} · ${invDm(s.o("meta").t("updatedAt"))}", lblStyle()) })
        val errs = s.a("errors").mapNotNull { it.s() }
        if (errs.isNotEmpty()) T("Datos con problemas: ${errs.joinToString(" · ")}", ts(12.5f, C.amber, lh = 1.45f), Modifier.padding(bottom = 8.dp))
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            CapTile(Modifier.fillMaxWidth(), "total", pad = PaddingValues(14.dp)) {
                CapLbl("CAPITAL TOTAL")
                T(Fmt.usd(cur), ts(38f, C.pn(pnl >= 0), mono = true, weight = FontWeight.Bold, ls = -0.01f), Modifier.padding(top = 2.dp))
                T("${if (pnl >= 0) "▲" else "▼"} ${Fmt.sUsd(pnl)} (${Fmt.sPct(c.n("pnlPct"))}) desde ${Fmt.f2(c.n("initial"))} $", ts(12.5f, C.pn(pnl >= 0), mono = true, lh = 1.4f), Modifier.padding(top = 3.dp))
            }
            Grid2(items = listOf(
                { m -> tile(m, "SI TODO FUERA AL S&P 500", if (b != null) Fmt.usd(b.n("value")) else "–", C.text, if (b != null) "${invPct(b.n("pnlPct"))} · la mesa va ${invPct(c.n("pnlPct") - b.n("pnlPct"))}" else "todavía sin datos") },
                { m -> tile(m, "RESULTADO DE HOY", if (c.has("todayPnlUsd")) Fmt.sUsd(c.n("todayPnlUsd")) else "–", signCol(c.n("todayPnlUsd")), "bolsa de Nueva York ${if (open) "abierta" else "cerrada"}") },
                { m -> tile(m, "INVERTIDO", Fmt.usd(c.n("invested")), C.text, "${Fmt.f0(if (cur > 0) c.n("invested") / cur * 100 else 0.0)} % del capital") },
                { m -> tile(m, "REFUGIO (BIL)", Fmt.usd(c.n("refuge")), C.text, "letras del Tesoro · suelto ${Fmt.usd(c.n("cash"))}") }
            ))
            val brake = c.has("brake")
            CapTile(Modifier.fillMaxWidth(), "margin", storm = brake) {
                CapLbl("FRENO")
                T(if (brake) "PUESTO" else Fmt.usd(c.n("brakeAt")), ts(21f, if (brake) C.red else C.text, mono = true, weight = FontWeight.Bold), Modifier.padding(top = 4.dp))
                T(if (brake) "todo en refugio" else "si baja de ahí, todo a refugio · caída máx. ${invPct(-c.n("maxDrawdownPct"))}", ts(12.5f, C.muted, mono = true, lh = 1.4f), Modifier.padding(top = 3.dp))
            }
        }
        val parts = listOf(max(0.0, c.n("invested")) to C.purple, max(0.0, c.n("refuge")) to C.amber, max(0.0, c.n("cash")) to C.blue)
        val tot = parts.sumOf { it.first }
        Row(Modifier.padding(top = 10.dp, bottom = 4.dp).fillMaxWidth().height(6.dp).clip(RoundedCornerShape(3.dp)).background(Color(0xFF1C2431))) {
            if (tot > 0) for ((v, col) in parts) {
                val w = (v / tot).toFloat()
                if (w > 0f) Box(Modifier.weight(w).fillMaxHeight().background(col))
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
            Legend(C.purple, "invertido"); Legend(C.amber, "refugio"); Legend(C.blue, "suelto")
        }
    }
}

private class InvPt(val t: Long, val v: Double, val spy: Double?)

@Composable
private fun InvChart(s: JsonObject) {
    val init = s.o("capital").n("initial")
    val pts = s.objs("equityCurve").mapNotNull { p -> p.t("time")?.let { InvPt(it, p.n("equity"), if (p.has("spy")) p.n("spy") else null) } }
    Card {
        Column(Modifier.fillMaxWidth().padding(bottom = 12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            T("Curva de capital", invTitle)
            Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) { Legend(C.blue, "la mesa"); Legend(C.amber, "todo al S&P 500") }
        }
        if (pts.size < 2) {
            T("La curva aparece con las primeras horas de datos.", ts(12f, C.muted, mono = true))
            return@Card
        }
        val all = pts.map { it.v } + pts.mapNotNull { it.spy } + init
        var lo = all.min(); var hi = all.max()
        val span = max(hi - lo, init * 0.004)
        lo -= span * 0.12; hi += span * 0.12
        val t0 = pts.first().t; val t1 = pts.last().t
        Row(Modifier.fillMaxWidth().height(200.dp)) {
            Column(Modifier.fillMaxHeight().padding(end = 6.dp), verticalArrangement = Arrangement.SpaceBetween) {
                for (i in 4 downTo 0) T(Fmt.f2(lo + (hi - lo) * i / 4), ts(10f, C.muted, mono = true, lh = 1f), maxLines = 1)
            }
            Canvas(Modifier.weight(1f).fillMaxHeight()) {
                val w = size.width; val h = size.height
                val x = { t: Long -> (t - t0).toFloat() / max(1L, t1 - t0).toFloat() * w }
                val y = { v: Double -> ((1 - (v - lo) / (hi - lo)) * h).toFloat() }
                for (i in 0..4) { val yy = h * i / 4f; drawLine(Color(0xFF1C2431), Offset(0f, yy), Offset(w, yy), 1f) }
                drawLine(C.muted.copy(alpha = .6f), Offset(0f, y(init)), Offset(w, y(init)), 1.5f, pathEffect = PathEffect.dashPathEffect(floatArrayOf(4f, 8f)))
                val spy = Path(); val me = Path()
                var on = false
                for (p in pts) p.spy?.let { v -> if (on) spy.lineTo(x(p.t), y(v)) else spy.moveTo(x(p.t), y(v)); on = true }
                pts.forEachIndexed { i, p -> if (i == 0) me.moveTo(x(p.t), y(p.v)) else me.lineTo(x(p.t), y(p.v)) }
                drawPath(spy, C.amber, style = Stroke(width = 1.5.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(12f, 8f))))
                drawPath(me, C.blue, style = Stroke(width = 2.dp.toPx()))
            }
        }
        Row(Modifier.fillMaxWidth().padding(top = 4.dp), horizontalArrangement = Arrangement.SpaceBetween) {
            T(invDm(t0), ts(10.5f, C.muted, mono = true)); T(invDm(t1), ts(10.5f, C.muted, mono = true))
        }
    }
}

@Composable
private fun InvPositions(s: JsonObject) {
    val pos = s.objs("positions")
    Card {
        T(titleWithLbl("Qué tiene comprado", "${pos.count { it.n("qty") > 0 }} abiertas"), titleStyle, Modifier.padding(bottom = 6.dp))
        if (pos.isEmpty()) T("Sin posiciones todavía: compra en la próxima sesión de la bolsa de Nueva York.", ts(12f, C.muted, mono = true, lh = 1.45f))
        for (p in pos) {
            val has = p.n("qty") > 0
            Row(Modifier.fillMaxWidth().rowLine().padding(vertical = 9.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Column(Modifier.weight(1f)) {
                    T(p.s("label") ?: "?", ts(15f, C.text, mono = true, weight = FontWeight.Bold))
                    T(p.s("name") ?: "", ts(12f, C.muted, lh = 1.35f))
                    T("${Fmt.f1(p.n("weightPct"))} % · objetivo ${Fmt.f1(p.n("targetPct"))} %", ts(12f, C.muted, mono = true))
                }
                Column(horizontalAlignment = Alignment.End) {
                    T(Fmt.usd(p.n("value")), ts(15f, C.text, mono = true, weight = FontWeight.Bold), align = TextAlign.End)
                    if (has) T("${Fmt.sUsd(p.n("pnl"))} (${Fmt.sPct(p.n("pnlPct"))})", ts(12f, signCol(p.n("pnl")), mono = true), align = TextAlign.End)
                }
            }
        }
    }
}

/** Una fila «nombre · dato · etiqueta» de las cuatro partes. */
@Composable
private fun InvRow(name: String, value: String, valueCol: Color, tag: String, on: Boolean, dim: Boolean = false) {
    Row(Modifier.fillMaxWidth().rowLine().padding(vertical = 7.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        T(name, ts(13f, if (dim) C.muted else C.text, mono = true, weight = FontWeight.Bold), Modifier.weight(1f))
        T(value, ts(13f, valueCol, mono = true))
        T(tag, ts(11f, if (on) C.blue else C.muted, mono = true, weight = FontWeight.Bold), Modifier.width(76.dp), align = TextAlign.End)
    }
}

@Composable
private fun InvPart(p: JsonObject) {
    val id = p.s("id")
    val small = ts(13f, C.muted, lh = 1.45f)
    Card {
        CardH(bottom = 6.dp, left = { T(p.s("name") ?: "", invTitle) }, right = { T("${Fmt.f0(p.n("weightPct"))} % DEL CAPITAL", lblStyle()) })
        when (id) {
            "A", "B" -> {
                T(if (id == "A") "Se queda con los 2 que más han subido en 3, 6 y 12 meses. El que no sube, a refugio." else "Se queda con los 4 mejores de 8, solo si la señal general es buena.", small, Modifier.padding(bottom = 4.dp))
                if (id == "B" && p.has("tipPct")) {
                    val tip = p.n("tipPct")
                    T(buildAnnotatedString {
                        append("Señal general (TIP): "); withStyle(sp(signCol(tip), bold = true)) { append(invPct(tip, 1)) }
                        append(if (tip > 0) ". Se puede invertir." else ". Toca protegerse${p.s("refuge")?.let { " en ${invLbl(it)}" } ?: ""}.")
                    }, ts(13f, C.text, lh = 1.45f), Modifier.padding(bottom = 4.dp))
                }
                val rank = p.objs("ranking")
                if (rank.isEmpty()) T("Todavía no ha elegido.", small)
                for (x in rank) {
                    val used = x.b("used"); val sc = x.n("scorePct")
                    InvRow(invLbl(x.s("sym")), if (x.has("scorePct")) invPct(sc, 1) else "–", if (used) signCol(sc) else C.muted, if (used) "ELEGIDO" else if (x.b("chosen")) "NO SUBE" else "", used, dim = !used)
                }
            }
            "C" -> {
                T("Compra tras una caída corta (RSI por debajo de 15) si la tendencia larga es buena, y vende al recuperarse (por encima de 70).", small, Modifier.padding(bottom = 4.dp))
                for (x in p.objs("signals")) InvRow(invLbl(x.s("sym")), if (x.has("rsi")) "RSI ${Fmt.f1(x.n("rsi"))}" else "–", C.text, if (x.b("inside")) "DENTRO" else "FUERA", x.b("inside"))
            }
            else -> {
                T("Cada media de precios controla un tercio: dentro si bitcoin está por encima.${if (p.has("close")) " Último cierre: ${Fmt.f0(p.n("close"))} $." else ""}", small, Modifier.padding(bottom = 4.dp))
                for (x in p.objs("means")) InvRow("${Fmt.f0(x.n("n"))} días", "${Fmt.f0(x.n("sma"))} $", C.text, if (x.b("inside")) "DENTRO" else "FUERA", x.b("inside"))
            }
        }
    }
}

@Composable
private fun InvCounters(s: JsonObject) {
    val c = s.o("counters"); val m = s.o("market"); val dd = s.o("capital").n("maxDrawdownPct")
    // lastSession es un día sin hora («2027-01-19»): se da la vuelta sin pasar por la zona horaria.
    val last = m.s("lastSession")?.split("-")?.takeIf { it.size == 3 }?.let { "${it[2]}/${it[1]}" } ?: "–"
    val box: @Composable (Modifier, String, String, String, Color) -> Unit = { mod, l, v, sub, col ->
        CapTile(mod, "") {
            CapLbl(l)
            T(v, ts(20f, col, mono = true, weight = FontWeight.Bold), Modifier.padding(top = 3.dp))
            T(sub, ts(11.5f, C.muted, mono = true, lh = 1.35f), Modifier.padding(top = 3.dp))
        }
    }
    Card {
        CardH(left = { T("Contadores", invTitle) }, right = { T("DESDE ${invDm(s.o("meta").t("startedAt"))}", lblStyle()) })
        Grid2(items = listOf(
            { x -> box(x, "COMPRAS Y VENTAS", Fmt.f0(c.n("trades")), "desde el inicio", C.text) },
            { x -> box(x, "DIVIDENDOS", Fmt.sUsd(c.n("dividends")), "cobrados de los fondos", signCol(c.n("dividends"))) },
            { x -> box(x, "COMISIONES", if (c.n("fees") > 0) Fmt.usd(-c.n("fees")) else Fmt.usd(0.0), "bitcoin 0,25 % · fondos 0", if (c.n("fees") > 0) C.red else C.text) },
            { x -> box(x, "CAÍDA MÁXIMA", invPct(if (dd > 0) -dd else 0.0), "desde el máximo", if (dd > 5) C.red else C.text) },
            { x -> box(x, "ÚLTIMA DECISIÓN", last, "con los precios del cierre anterior", C.text) },
            { x -> box(x, "ELECCIÓN DEL MES", invDm(m.t("choiceAt"), "dd/MM"), "se cambia una vez al mes", C.text) }
        ))
    }
}

@Composable
private fun InvOps(s: JsonObject) {
    val all = s.objs("events")
    Card {
        T(titleWithLbl("Operaciones", "${all.size} anotadas"), titleStyle, Modifier.padding(bottom = 4.dp))
        if (all.isEmpty()) T("Todavía no hay operaciones.", ts(12f, C.muted, mono = true))
        for (e in all.take(60)) {
            val type = e.s("type") ?: ""
            val (bg, fg) = when (type) {
                "compra" -> C.rgba(96, 165, 250, .15f) to C.blue
                "dividendo" -> C.rgba(74, 222, 128, .13f) to C.green
                "freno" -> C.rgba(248, 113, 113, .13f) to C.red
                else -> Color(0xFF1E2633) to C.muted
            }
            Column(Modifier.fillMaxWidth().rowLine().padding(horizontal = 2.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Box(Modifier.clip(RoundedCornerShape(3.dp)).background(bg).padding(horizontal = 7.dp, vertical = 3.dp)) {
                        T(type.uppercase(Fmt.ES), ts(11f, fg, mono = true, weight = FontWeight.Bold, ls = 0.04f), maxLines = 1)
                    }
                    e.s("sym")?.let { T(invLbl(it), ts(13f, C.text, mono = true, weight = FontWeight.Bold)) }
                    T(invDm(e.t("time")), ts(12f, C.muted, mono = true), Modifier.weight(1f))
                    if (e.has("amount")) T(Fmt.usd(e.n("amount")), ts(13f, C.text, mono = true, weight = FontWeight.Bold), align = TextAlign.End)
                }
                T(buildAnnotatedString {
                    append(e.s("detail") ?: "")
                    if (e.has("pnl")) { append(" Resultado: "); withStyle(sp(signCol(e.n("pnl")), bold = true)) { append(Fmt.sUsd(e.n("pnl"))) }; append(".") }
                }, ts(12f, C.muted, mono = true, lh = 1.4f))
            }
        }
    }
}

/** Hoja para comparar con Fernando: todo desde 100 el 4 de enero de 2027 y una fila cada viernes a las 22:00. */
@Composable
private fun InvCompare(s: JsonObject) {
    val f = s.o("fernando") ?: return
    val rows = f.objs("rows").reversed(); val now = f.o("now")
    @Composable
    fun line(when_: String, a: String, b: String, c: String, head: Boolean = false) {
        val st = ts(if (head) 11f else 13f, if (head) C.muted else C.text, mono = true)
        Row(Modifier.fillMaxWidth().rowLine().padding(vertical = 7.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            T(when_, st, Modifier.weight(1.3f)); T(a, st, Modifier.weight(1f), align = TextAlign.End)
            T(b, st, Modifier.weight(1f), align = TextAlign.End); T(c, st, Modifier.weight(1f), align = TextAlign.End)
        }
    }
    Card {
        T("Comparación con Fernando", invTitle)
        if (rows.isEmpty() && now == null) {
            T("Empieza el ${invDm(f.t("from"))}. Desde ese día todo cuenta desde 100 y cada viernes a las 22:00 se guarda una fila para mandársela a Fernando.", ts(13f, C.muted, lh = 1.45f), Modifier.padding(top = 6.dp))
            return@Card
        }
        T("Todo empieza en 100 el 4 de enero de 2027.", ts(13f, C.muted, lh = 1.45f), Modifier.padding(top = 4.dp, bottom = 4.dp))
        line("FECHA", "MESA", "S&P 500", "CAÍDA", head = true)
        if (now != null) line("Ahora", Fmt.f2(now.n("value")), Fmt.f2(now.n("spy")), "–")
        for (x in rows) line(invDm(x.t("time")), Fmt.f2(x.n("value")), Fmt.f2(x.n("spy")), invPct(if (x.n("maxDrawdownPct") > 0) -x.n("maxDrawdownPct") else 0.0))
    }
}

@Composable
private fun InvRules(s: JsonObject) {
    val c = s.o("meta").o("config")
    val p = { k: String -> "${Fmt.num(c.n(k) * 100, 0, 2)} %" }
    val items = listOf(
        "Reparto" to "30 % a los 2 mejores de 5 fondos, 30 % a los 4 mejores de 8, 20 % a rebotes de la bolsa y 20 % a bitcoin. Lo que no está invertido espera en BIL, letras del Tesoro de EE. UU.",
        "Cuándo decide" to "una vez al día, con los cierres del día anterior, y compra con la bolsa de Nueva York abierta. Los fondos de las dos primeras partes se eligen una vez al mes.",
        "Ajustes pequeños" to "solo recoloca cuando algo se separa un ${p("rebalanceBand")} de su objetivo, para no operar por operar.",
        "Freno" to "si la cartera cae un ${p("brakePct")} desde su máximo, todo a refugio hasta que el S&P 500 recupere su media de 200 días.",
        "Costes" to "${p("btcFeePct")} en cada compra o venta de bitcoin. Los fondos van sin comisión, como en el documento.",
        "Precios reales, dinero ficticio" to "${s.o("meta").s("source") ?: "Yahoo Finance"}. No hay cuenta, ni clave, ni órdenes.",
        "Origen" to "reglas del documento de Fernando sin cambiar nada, para poder comparar las dos versiones."
    )
    Card {
        T("Reglas de la mesa Inversiones", invTitle, Modifier.padding(bottom = 10.dp))
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            for ((k, v) in items) T(buildAnnotatedString {
                withStyle(sp(C.text, bold = true)) { append("$k: ") }
                append(v)
            }, ts(13f, C.muted, lh = 1.5f))
        }
    }
}
