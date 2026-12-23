package com.pgop.cryptotrading

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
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
import androidx.compose.ui.graphics.Brush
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
import kotlin.math.min

/*
 * Mesa BloFin (SIMULADA): cobrar la financiación de futuros perpetuos.
 * Pinta lo que publica el bot del PC (GET /api/state?desk=blofin o state/latest-blofin.json) con el
 * mismo formato que la mesa de memecoins: capital de un vistazo, curva, contadores, posiciones,
 * operaciones y reglas. Sin botones: es automática y no manda órdenes.
 */

private object BfFmt {
    /** Los cobros son de céntimos: por debajo de 1 $ se enseñan con 4 decimales. */
    fun sUsd4(v: Double) = "${Fmt.sgn(v)}${if (abs(v) < 1) Fmt.num(v, 4, 4) else Fmt.f2(v)} $"
    fun pct(v: Double, dec: Int = 2) = "${Fmt.sgn(v)}${Fmt.num(v, dec, dec)} %"
    fun dm(ms: Long?): String = ms?.let { java.text.SimpleDateFormat("dd/MM HH:mm", java.util.Locale("es", "ES")).apply { timeZone = java.util.TimeZone.getTimeZone(Fmt.zone) }.format(java.util.Date(it)) } ?: "–"
    fun px(v: Double) = when { v >= 1000 -> Fmt.f0(v); v >= 10 -> Fmt.f2(v); else -> Fmt.num(v, 4, 4) }
    fun countdown(to: Long, now: Long): String {
        val s = max(0L, (to - now) / 1000)
        val h = s / 3600; val m = (s % 3600) / 60; val r = s % 60
        return "${if (h > 0) "$h h " else ""}${m.toString().padStart(2, '0')} min ${r.toString().padStart(2, '0')} s"
    }
}

private fun coinColor(c: String): Color = when (c) {
    "BTC" -> Color(0xFFB7791F); "ETH" -> Color(0xFF5A67D8); "SOL" -> Color(0xFF805AD5); else -> Color(0xFF4A5568)
}

@Composable
private fun CoinIcon(c: String, size: Int = 30) {
    Box(Modifier.size(size.dp).clip(CircleShape).background(coinColor(c)), contentAlignment = Alignment.Center) {
        T(c.take(3), ts(if (size >= 30) 10f else 8.5f, Color.White, mono = true, weight = FontWeight.Bold, lh = 1f), maxLines = 1)
    }
}

/** Nota de la barra de mesas en la mesa BloFin, con la comparación memecoins frente a BloFin. */
@Composable
fun BlofinNote(d: Desk) {
    T(buildAnnotatedString {
        if (d.bfId() == "blofin8") {
            withStyle(sp(C.amber, bold = true)) { append("Mesa BloFin 8 monedas · simulación") }
            append(" · la misma estrategia que «BloFin», pero cada semana elige las 8 monedas que mejor han pagado en el último mes (de 25 grandes). En la prueba de 3 años dio 11,6 % al año en el tramo de comprobación, frente al 6,1 % de BTC, ETH y SOL. Precios reales de BloFin, sin dinero ni órdenes.")
        } else {
            withStyle(sp(C.amber, bold = true)) { append("Mesa BloFin · simulación") }
            append(" · otra estrategia: compra BTC, ETH y SOL al contado y vende lo mismo en futuros para cobrar la financiación cada 8 h. Precios reales de BloFin, sin dinero ni órdenes.")
        }
    }, ts(13f, C.muted, lh = 1.45f))
    val c = d.blofin.o("compare")
    val m = c.o("memecoins"); val b = c.o("blofin")
    if (m != null && b != null) {
        val pct: (JsonObject) -> String = { o -> if (o.has("pct")) "${Fmt.sgn(o.n("pct"))}${Fmt.f2(o.n("pct"))} %" else "–" }
        T(buildAnnotatedString {
            withStyle(sp(C.muted)) { append("DESDE ${BfFmt.dm(c.t("since"))}\n") }
            append("MEMECOINS: "); withStyle(sp(C.pn(m.n("pnl") >= 0), bold = true)) { append(Fmt.sUsd(m.n("pnl"))) }; append(" (${pct(m)}) · ${Fmt.f0(m.n("closed"))} ops\n")
            append(if (d.bfId() == "blofin8") "BLOFIN 8: " else "BLOFIN: "); withStyle(sp(C.pn(b.n("pnl") >= 0), bold = true)) { append(Fmt.sUsd(b.n("pnl"))) }; append(" (${pct(b)}) · ${Fmt.f0(b.n("closed"))} ops")
            c.o("blofinFija")?.let { f -> append("\nBLOFIN BTC·ETH·SOL (desde su inicio): "); withStyle(sp(C.pn(f.n("pnl") >= 0), bold = true)) { append(Fmt.sUsd(f.n("pnl"))) }; append(" (${pct(f)})") }
        }, ts(12.5f, C.text, mono = true, lh = 1.6f))
    }
}

@Composable
fun BlofinScreen(d: Desk) {
    @Suppress("UNUSED_VARIABLE") val rev = d.rev
    val s = d.blofin
    if (s == null) {
        Card { T("Cargando la mesa BloFin…", ts(15f, C.muted)) }
        return
    }
    BfCapital(d, s)
    BfChart(s)
    BfCounters(s)
    BfPositions(d, s)
    BfSelection(s)
    BfOps(s)
    BfRules(s)
}

@Composable
private fun BfCapital(d: Desk, s: JsonObject) {
    val c = s.o("capital"); val cnt = s.o("counters")
    val init = c.n("initial"); val cur = c.n("current")
    val pnl = c.n("pnlUsd")
    val levs = s.objs("positions").map { it.n("effLeverage") }.filter { it > 0 }
    val valSt = { col: Color -> ts(22f, col, mono = true, weight = FontWeight.Bold) }
    val subSt = { col: Color -> ts(12.5f, col, mono = true, lh = 1.4f) }
    Card {
        CardH(bottom = 8.dp, left = {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                T("Capital de un vistazo", ts(17f, C.text, weight = FontWeight.SemiBold))
                Chip(fg = C.amber, bd = C.rgba(245, 176, 65, .4f), bg = C.rgba(245, 176, 65, .08f)) { T("SIMULADO · SIN DINERO REAL", ts(11f, C.amber, mono = true), maxLines = 1) }
            }
        }, right = {
            T("${if (d.blofinSource == "pc") "EN VIVO DESDE EL PC" else "FOTO PUBLICADA"} · ${BfFmt.dm(s.o("meta").t("updatedAt"))}", lblStyle())
        })
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            CapTile(Modifier.fillMaxWidth(), "total", pad = PaddingValues(14.dp)) {
                CapLbl("CAPITAL TOTAL")
                T(Fmt.usd(cur), ts(40f, C.pn(pnl >= 0), mono = true, weight = FontWeight.Bold, ls = -0.01f), Modifier.padding(top = 2.dp))
                T("${if (pnl >= 0) "▲" else "▼"} ${Fmt.sUsd(pnl)} (${Fmt.sPct(c.n("pnlPct"))}) desde ${Fmt.f2(init)} $ · máx. ${Fmt.f2(c.n("peak"))} $",
                    subSt(C.pn(pnl >= 0)), Modifier.padding(top = 3.dp))
            }
            val floorHit = c.o("floorHit")
            Grid2(items = listOf(
                { m -> CapTile(m, "total") {
                    CapLbl("FINANCIACIÓN COBRADA", "lo que gana la estrategia")
                    T(BfFmt.sUsd4(c.n("fundingTotal")), valSt(C.pn(c.n("fundingTotal") >= 0)), Modifier.padding(top = 4.dp))
                    T("${Fmt.f0(cnt.n("payments"))} liquidaciones · ${Fmt.f0(cnt.n("negativePayments"))} pagadas", subSt(C.muted), Modifier.padding(top = 3.dp))
                } },
                { m -> CapTile(m, "") {
                    CapLbl("RESULTADO DE HOY")
                    val today = c.n("todayPnlUsd")
                    T(if (c.has("todayPnlUsd")) BfFmt.sUsd4(today) else "–", valSt(C.pn(today >= 0)), Modifier.padding(top = 4.dp))
                    T("financiación de hoy ${BfFmt.sUsd4(c.n("fundingToday"))}", subSt(C.muted), Modifier.padding(top = 3.dp))
                } },
                { m -> CapTile(m, "") {
                    CapLbl("CONTADO", s.o("selection")?.let { "${it.a("chosen").size} monedas compradas" } ?: "BTC, ETH y SOL comprados")
                    T(Fmt.usd(c.n("spot")), valSt(C.text), Modifier.padding(top = 4.dp))
                    T("${Fmt.f0(if (cur > 0) c.n("spot") / cur * 100 else 0.0)} % del capital", subSt(C.muted), Modifier.padding(top = 3.dp))
                } },
                { m -> CapTile(m, "margin") {
                    CapLbl("MARGEN DE LOS CORTOS", "garantía en futuros")
                    T(Fmt.usd(c.n("margin")), valSt(C.text), Modifier.padding(top = 4.dp))
                    T(if (levs.isEmpty()) "sin cortos abiertos" else "apalancamiento ${levs.joinToString(" · ") { Fmt.f2(it) }}x", subSt(C.muted), Modifier.padding(top = 3.dp))
                } },
                { m -> CapTile(m, "") {
                    CapLbl("LÍQUIDO (LIBRE)")
                    T(Fmt.usd(c.n("cash")), valSt(C.text), Modifier.padding(top = 4.dp))
                    T("comisiones pagadas ${BfFmt.sUsd4(-c.n("fees"))}", subSt(C.muted), Modifier.padding(top = 3.dp))
                } },
                { m -> CapTile(m, "margin", storm = floorHit != null) {
                    CapLbl("MARGEN HASTA EL SUELO", "suelo −${Fmt.f0(c.n("floorPct") * 100)} %")
                    if (floorHit != null) {
                        T("TOCADO", valSt(C.red), Modifier.padding(top = 4.dp))
                        T("cerrado el ${BfFmt.dm(floorHit.t("time"))}", subSt(C.red), Modifier.padding(top = 3.dp))
                    } else {
                        T(Fmt.usd(cur - c.n("floor")), valSt(C.text), Modifier.padding(top = 4.dp))
                        T("suelo ${Fmt.f2(c.n("floor"))} $ · caída máx. ${BfFmt.pct(-c.n("maxDrawdownPct"))}", subSt(C.muted), Modifier.padding(top = 3.dp))
                    }
                } }
            ))
        }
        // barra contado / margen / líquido
        val spot = max(0.0, c.n("spot")); val mg = max(0.0, c.n("margin")); val cash = max(0.0, c.n("cash"))
        val tot = spot + mg + cash
        Row(Modifier.padding(top = 10.dp, bottom = 4.dp).fillMaxWidth().height(6.dp).clip(RoundedCornerShape(3.dp)).background(Color(0xFF1C2431))) {
            if (tot > 0) {
                for ((v, col) in listOf(spot to C.purple, mg to C.amber, cash to C.blue)) {
                    val w = (v / tot).toFloat()
                    if (w > 0f) Box(Modifier.weight(w).fillMaxHeight().background(col))
                }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
            Legend(C.purple, "contado"); Legend(C.amber, "margen"); Legend(C.blue, "líquido")
        }
        val next = s.t("nextFundingTime")
        val est = s.objs("positions").sumOf { it.n("nextPaymentEst") }
        T(buildAnnotatedString {
            if (next == null) append("SIN COBROS PENDIENTES")
            else {
                append("PRÓXIMO COBRO A LAS ${Fmt.hhmm(next)} (en ${BfFmt.countdown(next, d.nowTick)}) · ESTIMADO ")
                withStyle(sp(C.pn(est >= 0), bold = true)) { append(BfFmt.sUsd4(est)) }
            }
        }, ts(12f, C.muted, mono = true, lh = 1.5f), Modifier.padding(top = 4.dp))
    }
}

@Composable
private fun BfChart(s: JsonObject) {
    val c = s.o("capital")
    val init = c.n("initial")
    val pts = s.objs("equityCurve").mapNotNull { p -> p.t("time")?.let { it to p.n("equity") } }
    Card {
        Column(Modifier.fillMaxWidth().padding(bottom = 12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            T(titleWithLbl("Curva de capital", "Mesa BloFin · simulada"), titleStyle)
            T("INICIO ${Fmt.usd(init)} · AHORA ${Fmt.usd(c.n("current"))}", lblStyle())
        }
        if (pts.size < 2) {
            T("La curva aparece con los primeros minutos de datos.", ts(12f, C.muted, mono = true))
            return@Card
        }
        val t0 = pts.first().first; val t1 = pts.last().first
        var lo = min(init, pts.minOf { it.second }); var hi = max(init, pts.maxOf { it.second })
        val span = maxOf(hi - lo, init * 0.002, 0.01)
        lo -= span * 0.15; hi += span * 0.15
        val up = pts.last().second >= init
        val col = if (up) C.green else C.red
        Row(Modifier.fillMaxWidth().height(200.dp)) {
            Column(Modifier.fillMaxHeight().padding(end = 6.dp), verticalArrangement = Arrangement.SpaceBetween) {
                for (i in 4 downTo 0) T(Fmt.f2(lo + (hi - lo) * i / 4), ts(10f, C.muted, mono = true, lh = 1f), maxLines = 1)
            }
            Canvas(Modifier.weight(1f).fillMaxHeight()) {
                val w = size.width; val h = size.height
                val x = { t: Long -> (t - t0).toFloat() / max(1L, t1 - t0).toFloat() * w }
                val y = { v: Double -> ((1 - (v - lo) / (hi - lo)) * h).toFloat() }
                for (i in 0..4) { val yy = h * i / 4f; drawLine(Color(0xFF1C2431), Offset(0f, yy), Offset(w, yy), 1f) }
                drawLine(C.muted, Offset(0f, y(init)), Offset(w, y(init)), 1.5f, pathEffect = PathEffect.dashPathEffect(floatArrayOf(10f, 10f)))
                val line = Path(); val area = Path()
                pts.forEachIndexed { i, (t, v) ->
                    if (i == 0) { line.moveTo(x(t), y(v)); area.moveTo(x(t), h); area.lineTo(x(t), y(v)) }
                    else { line.lineTo(x(t), y(v)); area.lineTo(x(t), y(v)) }
                }
                area.lineTo(x(t1), h); area.close()
                drawPath(area, Brush.verticalGradient(listOf(col.copy(alpha = .22f), col.copy(alpha = 0f))))
                drawPath(line, col, style = Stroke(width = 2.dp.toPx()))
            }
        }
        Row(Modifier.fillMaxWidth().padding(top = 4.dp), horizontalArrangement = Arrangement.SpaceBetween) {
            T(BfFmt.dm(t0), ts(10.5f, C.muted, mono = true)); T(BfFmt.dm(t1), ts(10.5f, C.muted, mono = true))
        }
    }
}

private data class Box6(val lbl: String, val v: String, val sub: String, val col: Color)

@Composable
private fun BfCounters(s: JsonObject) {
    val c = s.o("counters"); val cap = s.o("capital")
    val pays = c.n("payments"); val neg = c.n("negativePayments")
    val boxes = listOf(
        Box6("COBROS", Fmt.f0(pays - neg), "de ${Fmt.f0(pays)} liquidaciones (cada 8 h por moneda)", C.green),
        Box6("PAGOS", Fmt.f0(neg), "veces que la tasa fue negativa", if (neg > 0) C.red else C.text),
        Box6("REBALANCEOS", Fmt.f0(c.n("rebalances")), "para volver a 2x cuando el precio se mueve mucho", C.text),
        Box6("LIQUIDACIONES", Fmt.f0(c.n("liquidations")), "cortos cerrados por falta de margen", if (c.n("liquidations") > 0) C.red else C.text),
        Box6("COMISIONES", BfFmt.sUsd4(-c.n("fees")), "contado 0,1 % · futuros 0,02 %", C.red),
        Box6("CAÍDA MÁXIMA", BfFmt.pct(-cap.n("maxDrawdownPct")), "desde el máximo del capital", if (cap.n("maxDrawdownPct") > 0.5) C.red else C.text)
    )
    Card {
        CardH(left = { T("Contadores", ts(17f, C.text, weight = FontWeight.SemiBold)) }, right = { T("DESDE ${BfFmt.dm(s.o("meta").t("startedAt"))}", lblStyle()) })
        Grid2(items = boxes.map<Box6, @Composable (Modifier) -> Unit> { b -> { m -> CapTile(m, "") {
            CapLbl(b.lbl)
            T(b.v, ts(20f, b.col, mono = true, weight = FontWeight.Bold), Modifier.padding(top = 3.dp))
            T(b.sub, ts(11.5f, C.muted, mono = true, lh = 1.35f), Modifier.padding(top = 3.dp))
        } } })
    }
}

@Composable
private fun KV(k: String, v: String, col: Color = C.text, modifier: Modifier = Modifier) {
    Column(modifier) {
        T(k, lblStyle(size = 10.5f))
        T(v, ts(13f, col, mono = true), Modifier.padding(top = 1.dp))
    }
}

@Composable
private fun BfPositions(d: Desk, s: JsonObject) {
    val pos = s.objs("positions")
    Card {
        Column(Modifier.fillMaxWidth().padding(bottom = 10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            T(titleWithLbl("Posiciones", "${pos.size} abiertas"), titleStyle)
            T("TOCA UNA MONEDA PARA VER SU GRÁFICO", lblStyle())
        }
        if (pos.isEmpty()) T(if (s.o("capital").o("floorHit") != null) "La mesa tocó el suelo y lo cerró todo." else if (s.o("selection") != null) "Sin posiciones todavía: la mesa abre las monedas elegidas en cuanto lee los precios de BloFin." else "Sin posiciones todavía: la mesa abre las tres monedas en cuanto lee los precios de BloFin.", ts(12f, C.muted, mono = true))
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            for (p in pos) {
                val sh = RoundedCornerShape(6.dp)
                Column(Modifier.fillMaxWidth().clip(sh).background(C.panel2).border(1.dp, C.border, sh).clickable { p.s("id")?.let { d.openPos(it, "blofin") } }.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        CoinIcon(p.s("coin") ?: "?")
                        Column(Modifier.weight(1f)) {
                            T(p.s("coin") ?: "?", ts(16f, C.text, mono = true, weight = FontWeight.Bold))
                            T("${Fmt.num(p.n("qty"), 6, 6)} · precio ${BfFmt.px(p.n("markPrice"))}", ts(12f, C.muted, mono = true))
                        }
                        Column(horizontalAlignment = Alignment.End) {
                            T(Fmt.sUsd(p.n("pnl")), ts(16f, C.pn(p.n("pnl") >= 0), mono = true, weight = FontWeight.Bold), align = TextAlign.End)
                            T("cobrado ${BfFmt.sUsd4(p.n("fundingCollected"))}", ts(12f, C.pn(p.n("fundingCollected") >= 0), mono = true), align = TextAlign.End)
                        }
                    }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        KV("CONTADO", Fmt.usd(p.n("spotValue")), modifier = Modifier.weight(1f))
                        KV("MARGEN", "${Fmt.usd(p.n("margin"))} (${Fmt.f1(p.n("marginPct"))} %)", modifier = Modifier.weight(1.3f))
                        KV("APALANC.", if (p.has("effLeverage")) "${Fmt.f2(p.n("effLeverage"))}x" else "–", modifier = Modifier.weight(0.8f))
                    }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        val rate = p.n("fundingRate")
                        KV("FINANCIACIÓN", if (p.has("fundingRate")) "${Fmt.sgn(rate)}${Fmt.num(rate * 100, 4, 4)} % (${BfFmt.pct(p.n("fundingAprPct"), 1)}/año)" else "–", C.pn(rate >= 0), Modifier.weight(2f))
                        KV("LIQUIDACIÓN", if (p.has("liqPrice")) BfFmt.px(p.n("liqPrice")) else "–", modifier = Modifier.weight(1f))
                    }
                    KV("PRÓXIMO COBRO", "${p.t("nextFundingTime")?.let { Fmt.hhmm(it) } ?: "–"} · estimado ${BfFmt.sUsd4(p.n("nextPaymentEst"))} · ${Fmt.f0(p.n("payments"))} cobros hasta ahora")
                }
            }
        }
    }
}

@Composable
private fun BfOps(s: JsonObject) {
    var filter by remember { mutableStateOf("all") }
    val all = s.objs("events")
    val list = all.filter { e ->
        val fund = e.s("type") == "cobro" || e.s("type") == "pago"
        when (filter) { "funding" -> fund; "trades" -> !fund; else -> true }
    }.take(80)
    Card {
        Column(Modifier.fillMaxWidth().padding(bottom = 10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            T(titleWithLbl("Operaciones", "${list.size} de ${all.size}"), titleStyle)
            Seg(listOf("all" to "TODAS", "funding" to "COBROS", "trades" to "OPERACIONES"), filter, Modifier.fillMaxWidth(),
                size = 11f, pad = PaddingValues(horizontal = 4.dp, vertical = 9.dp), fill = true) { filter = it }
        }
        if (list.isEmpty()) T("Todavía no hay operaciones.", ts(12f, C.muted, mono = true))
        for (e in list) {
            val type = e.s("type") ?: ""
            val (bg, fg, label) = when (type) {
                "abrir" -> Triple(C.rgba(96, 165, 250, .15f), C.blue, "ABRIR")
                "cobro" -> Triple(C.rgba(74, 222, 128, .13f), C.green, "COBRO")
                "pago" -> Triple(C.rgba(248, 113, 113, .13f), C.red, "PAGO")
                "rebalanceo" -> Triple(C.rgba(245, 176, 65, .13f), C.amber, "REBALANCEO")
                "seleccion" -> Triple(C.rgba(245, 176, 65, .13f), C.amber, "CAMBIO SEMANAL")
                else -> Triple(Color(0xFF1E2633), C.muted, type.uppercase(Fmt.ES))
            }
            val amt = e.n("amount")
            val amtTxt = when (type) {
                "cobro", "pago" -> BfFmt.sUsd4(amt)
                "cerrar" -> "${Fmt.usd(amt)} (${Fmt.sUsd(e.n("pnl"))})"
                "seleccion" -> ""
                else -> Fmt.usd(amt)
            }
            Column(Modifier.fillMaxWidth()
                .drawBehind { drawRect(C.border, Offset(0f, size.height - 1.dp.toPx()), Size(size.width, 1.dp.toPx())) }
                .padding(horizontal = 2.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Box(Modifier.clip(RoundedCornerShape(3.dp)).background(bg).padding(horizontal = 7.dp, vertical = 3.dp)) {
                        T(label, ts(11f, fg, mono = true, weight = FontWeight.Bold, ls = 0.04f), maxLines = 1)
                    }
                    e.s("coin")?.let { CoinIcon(it, 20); T(it, ts(13f, C.text, mono = true, weight = FontWeight.Bold)) }
                    T(BfFmt.dm(e.t("time")), ts(12f, C.muted, mono = true), Modifier.weight(1f))
                    T(amtTxt, ts(13f, if (type == "cobro" || type == "pago") C.pn(amt >= 0) else C.text, mono = true, weight = FontWeight.Bold), align = TextAlign.End)
                }
                T(e.s("detail") ?: "", ts(12f, C.muted, mono = true, lh = 1.4f))
            }
        }
    }
}

/** Mesa de 8 monedas: qué monedas ha elegido esta semana y cuánto pagaba cada una. */
@Composable
private fun BfSelection(s: JsonObject) {
    val sel = s.o("selection") ?: return
    val rows = sel.objs("ranking")
    Card {
        CardH(bottom = 8.dp, left = {
            T("Las ${Fmt.f0(sel.n("top"))} que mejor pagan", ts(17f, C.text, weight = FontWeight.SemiBold))
        }, right = {
            T("MEDIA DE ${Fmt.f0(sel.n("lookbackDays"))} DÍAS", lblStyle())
        })
        T(buildString {
            append(sel.t("at")?.let { "Elegidas el ${BfFmt.dm(it)}" } ?: "Todavía sin elegir")
            sel.t("next")?.let { append(" · próximo cambio ${BfFmt.dm(it)}") }
        }, ts(12f, C.muted, mono = true), Modifier.padding(bottom = 6.dp))
        if (rows.isEmpty()) T("Elige al arrancar, con el historial de financiación de BloFin.", ts(12f, C.muted, mono = true))
        rows.forEachIndexed { i, x ->
            val chosen = x.b("chosen")
            val coin = x.s("coin") ?: "?"
            Row(Modifier.fillMaxWidth()
                .drawBehind { drawRect(C.border, Offset(0f, size.height - 1.dp.toPx()), Size(size.width, 1.dp.toPx())) }
                .padding(vertical = 7.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                T("${i + 1}", ts(12f, C.muted, mono = true), Modifier.width(22.dp))
                CoinIcon(coin, 20)
                T(coin, ts(13f, if (chosen) C.text else C.muted, mono = true, weight = FontWeight.Bold), Modifier.weight(1f))
                T(if (x.has("aprPct")) BfFmt.pct(x.n("aprPct"), 1) else "–", ts(12.5f, C.pn(x.n("aprPct") >= 0), mono = true))
                T(when {
                    chosen -> "ELEGIDA"
                    x.has("enough") && !x.b("enough") -> "SIN 1 MES"
                    x.n("aprPct") <= 0 -> "NEGATIVA"
                    else -> "FUERA"
                }, ts(11f, if (chosen) C.blue else C.muted, mono = true, weight = FontWeight.Bold), Modifier.width(76.dp), align = TextAlign.End)
            }
        }
    }
}

@Composable
private fun BfRules(s: JsonObject) {
    val c = s.o("meta").o("config")
    val L = c.n("leverage").takeIf { it > 0 } ?: 2.0
    val band = c.n("rebalanceBand").takeIf { it > 0 } ?: 2.0
    val coins = c.a("coins").mapNotNull { it.s() }.joinToString(", ").ifEmpty { "BTC, ETH, SOL" }
    val f = { v: Double -> Fmt.num(v, 0, 2) }
    val rot = c.o("rotation")
    val items = if (rot != null) listOf(
        "Qué hace" to "la misma estrategia que la mesa «BloFin» (contado + corto en futuros para cobrar la financiación), pero con más monedas. Cada ${Fmt.f0(rot.n("everyDays"))} días mira cuánto han pagado de media en los últimos ${Fmt.f0(rot.n("lookbackDays"))} días estas ${c.a("coins").size}: $coins, y se queda con las ${Fmt.f0(rot.n("top"))} que mejor pagan.",
        "Cambio semanal" to "las que salen se cierran y su dinero se reparte entre las que entran; las que siguen no se tocan. Solo entran monedas con un mes entero de historial y con la media positiva; si pagan menos de ${Fmt.f0(rot.n("top"))}, el resto espera en líquido.",
        "Capital" to "${Fmt.usd(c.n("initialCapital"))}, 1/${Fmt.f0(rot.n("top"))} para cada moneda. De cada parte, dos tercios al contado y un tercio de margen del corto, que va a ${f(L)}x.",
        "Rebalanceo, liquidación y suelo" to "los mismos que la otra mesa: vuelve a ${f(L)}x si el corto sale de ${f(L / band)}x–${f(L * band)}x, cierra una moneda si su margen baja del ${f(c.n("maintenancePct") * 100)} % y lo cierra todo si el capital cae un ${Fmt.f0(c.n("floorPct") * 100)} %.",
        "Comisiones simuladas" to "${f(c.n("spotFeePct") * 100)} % al contado y ${f(c.n("perpFeePct") * 100)} % en futuros, también en cada cambio semanal.",
        "Precios reales, dinero ficticio" to "lee la API pública de BloFin. No hay cuenta, ni clave, ni órdenes.",
        "Por qué esta regla" to "prueba de tres años (dic. 2023 – dic. 2026) con las 30 monedas más grandes de diciembre de 2023, incluidas las que ya no cotizan. Elegida con el primer año y medio; en el año y medio reservado para comprobar dio un 11,6 % al año, frente al 6,1 % de BTC, ETH y SOL. Gana menos cada año (2024 +21 %, 2025 +15 %, 2026 +8 %) porque la financiación ha bajado.",
        "Riesgo extra" to "monedas más pequeñas pueden dar subidas bruscas que obligan a rebalancear (en la prueba no hubo liquidaciones a ${f(L)}x)."
    ) else listOf(
        "Qué hace" to "compra $coins al contado y vende la misma cantidad en futuros perpetuos de BloFin. Lo que gana una pata lo pierde la otra, así que el precio no importa.",
        "De dónde sale la ganancia" to "la financiación. BloFin la liquida cada 8 h (01:00, 09:00 y 17:00 en España en invierno). Si la tasa es positiva, el corto cobra; si es negativa, paga.",
        "Capital" to "${Fmt.usd(c.n("initialCapital"))} repartidos a partes iguales. De cada parte, dos tercios al contado y un tercio de margen del corto, que va a ${f(L)}x.",
        "Rebalanceo automático" to "si el apalancamiento real del corto sale de ${f(L / band)}x–${f(L * band)}x, recoloca la moneda para volver a ${f(L)}x. Sin esto, la subida de 2024 habría liquidado el corto en la prueba de tres años.",
        "Liquidación" to "si el margen de un corto baja del ${f(c.n("maintenancePct") * 100)} % de lo que mueve, se cierra esa moneda y se vuelve a abrir con lo que queda.",
        "Suelo" to "si el capital cae un ${Fmt.f0(c.n("floorPct") * 100)} % por debajo del inicial, se cierra todo y no se reabre.",
        "Comisiones simuladas" to "${f(c.n("spotFeePct") * 100)} % al contado y ${f(c.n("perpFeePct") * 100)} % en futuros (nivel VIP0 de BloFin).",
        "Precios reales, dinero ficticio" to "lee la API pública de BloFin. No hay cuenta, ni clave, ni órdenes.",
        "Resultado esperado" to "según la prueba de tres años, entre el 2 % y el 13 % al año según el ciclo del mercado, con caídas de menos del 1,5 %. En 2026 la financiación está baja (1,7–5,3 % al año)."
    )
    Card {
        CardH(left = { T(if (rot != null) "Reglas de la mesa BloFin 8 monedas" else "Reglas de la mesa BloFin", ts(17f, C.text, weight = FontWeight.SemiBold)) })
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            for ((k, v) in items) T(buildAnnotatedString {
                withStyle(sp(C.text, bold = true)) { append("$k: ") }
                append(v)
            }, ts(13f, C.muted, lh = 1.5f))
        }
    }
}
