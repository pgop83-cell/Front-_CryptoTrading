package com.pgop.cryptotrading

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.*

private fun DrawScope.text(tm: TextMeasurer, s: String, x: Float, baseline: Float, color: Color, bold: Boolean = false, size: Float = 10f, anchorEnd: Boolean = false) {
    val st = TextStyle(fontSize = size.sp, fontFamily = Mono, color = color, fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal)
    val l = tm.measure(s, st)
    val xx = if (anchorEnd) x - l.size.width else x
    drawText(l, topLeft = Offset(xx, baseline - l.firstBaseline))
}
private fun measureW(tm: TextMeasurer, s: String, bold: Boolean = false, size: Float = 10f): Float =
    tm.measure(s, TextStyle(fontSize = size.sp, fontFamily = Mono, fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal)).size.width.toFloat()

/** Curva de capital: el mismo dibujo que el canvas de la web (renderChart). */
@Composable
fun EquityChart(d: Desk, v: View, modifier: Modifier) {
    val tm = rememberTextMeasurer()
    val now = d.nowTick
    @Suppress("UNUSED_VARIABLE") val rev = d.rev
    val chartMin = d.chartMin
    val floorNow = d.remote.o("capital").n("protectionFloor")
    Canvas(modifier) {
        val px = density
        val W = size.width / px; val H = size.height / px
        if (W <= 0 || H <= 0) return@Canvas
        var pts = v.curve.toMutableList()
        val spanMs = chartMin * 60_000L
        if (chartMin != 0) {
            val from = now - spanMs
            val inRange = pts.filter { it.t >= from }
            val before = pts.filter { it.t < from }
            pts = (if (before.isNotEmpty()) listOf(before.last().copy(t = from, live = true)) + inRange else inRange).toMutableList()
            if (pts.isEmpty()) pts = v.curve.takeLast(1).toMutableList()
        }
        val maxPts = max(200, floor(W * 1.5).toInt())
        if (pts.size > maxPts) {
            val step = ceil(pts.size.toDouble() / maxPts).toInt()
            pts = pts.filterIndexed { i, p -> !p.live || i % step == 0 || i == pts.size - 1 }.toMutableList()
        }
        val last = pts.lastOrNull()
        if (last != null && now - last.t > 500) pts.add(Pt(now, v.balance, last.floor, true))
        if (pts.isEmpty()) return@Canvas
        val vals = pts.flatMap { listOf(it.equity, if (it.floor != 0.0) it.floor else floorNow) } + v.initial
        var minV = vals.min(); var maxV = vals.max()
        val padV = max(4.0, (maxV - minV) * 0.12)
        minV -= padV; maxV += padV
        val t1 = now.toDouble()
        val t0 = if (chartMin != 0) (now - spanMs).toDouble() else min(pts[0].t.toDouble(), (now - 60_000).toDouble())
        val L = 52f; val R = 14f; val T = 12f; val B = 24f
        val pw = W - L - R; val ph = H - T - B
        fun X(t: Double) = ((L + ((t - t0) / (t1 - t0)) * pw) * px).toFloat()
        fun Y(value: Double) = ((T + ph - ((value - minV) / (maxV - minV)) * ph) * px).toFloat()
        val gridC = Color(1f, 1f, 1f, 0.05f)
        for (i in 0..4) {
            val value = minV + (maxV - minV) * i / 4
            val y = (round(Y(value) / px) + 0.5f) * px
            drawLine(gridC, Offset(L * px, y), Offset((W - R) * px, y), px)
            text(tm, "${Fmt.f0(value)} $", 6 * px, y + 3 * px, Color(0xFF6B7789))
        }
        val ticks = max(2, min(7, floor(pw / 90).toInt()))
        for (i in 0..ticks) {
            val t = t0 + (t1 - t0) * i / ticks
            val x = X(t) / px
            val label = if (chartMin != 0 && chartMin <= 15) Fmt.hhmmss(t.toLong()) else Fmt.hhmm(t.toLong())
            val lw = measureW(tm, label) / px
            text(tm, label, min(W - R - lw, max(L - lw / 2, x - lw / 2)) * px, (H - 6) * px, Color(0xFF6B7789))
        }
        // inicial
        val dashInit = PathEffect.dashPathEffect(floatArrayOf(2 * px, 4 * px))
        drawLine(Color(200 / 255f, 210 / 255f, 225 / 255f, .35f), Offset(L * px, Y(v.initial)), Offset((W - R) * px, Y(v.initial)), px, pathEffect = dashInit)
        text(tm, "inicial ${Fmt.f0(v.initial)} $", (W - R - 80) * px, Y(v.initial) - 5 * px, Color(0xFF8492A6))
        // suelo
        val fp = Path()
        pts.forEachIndexed { i, p -> val y = Y(if (p.floor != 0.0) p.floor else floorNow); if (i > 0) fp.lineTo(X(p.t.toDouble()), y) else fp.moveTo(X(p.t.toDouble()), y) }
        drawPath(fp, Color(245 / 255f, 176 / 255f, 65 / 255f, .75f), style = Stroke(px, pathEffect = PathEffect.dashPathEffect(floatArrayOf(6 * px, 5 * px))))
        // área + línea
        val lp = Path()
        pts.forEachIndexed { i, p -> if (i > 0) lp.lineTo(X(p.t.toDouble()), Y(p.equity)) else lp.moveTo(X(p.t.toDouble()), Y(p.equity)) }
        val area = Path().apply { addPath(lp); lineTo(X(pts.last().t.toDouble()), (T + ph) * px); lineTo(X(pts[0].t.toDouble()), (T + ph) * px); close() }
        drawPath(area, Brush.verticalGradient(listOf(Color(74 / 255f, 222 / 255f, 128 / 255f, .16f), Color(74 / 255f, 222 / 255f, 128 / 255f, 0f)), T * px, (T + ph) * px))
        drawPath(lp, C.green, style = Stroke(2 * px, join = StrokeJoin.Round))
        pts.forEachIndexed { i, p ->
            if (p.live) return@forEachIndexed
            val up = i == 0 || p.equity >= pts[i - 1].equity
            drawCircle(if (up) C.green else C.red, 3.2f * px, Offset(X(p.t.toDouble()), Y(p.equity)))
        }
        val lpt = pts.last()
        val nx = X(lpt.t.toDouble())
        drawLine(Color(74 / 255f, 222 / 255f, 128 / 255f, .35f), Offset(nx, T * px), Offset(nx, (T + ph) * px), px, pathEffect = PathEffect.dashPathEffect(floatArrayOf(2 * px, 3 * px)))
        val nowLbl = Fmt.hhmmss(now)
        val nlw = measureW(tm, nowLbl, true) + 10 * px
        drawRect(Color(74 / 255f, 222 / 255f, 128 / 255f, .15f), Offset(nx - nlw, T * px), Size(nlw, 15 * px))
        text(tm, nowLbl, nx - nlw + 5 * px, (T + 11) * px, C.green, bold = true)
        val beat = if ((now / 1000) % 2 != 0L) 0.35f else 1f
        drawCircle(Color(74 / 255f, 222 / 255f, 128 / 255f, .25f * beat), (4 + 6 * (1 - beat)) * px, Offset(nx, Y(lpt.equity)))
        drawCircle(Color(0xFF0A0E15), 4 * px, Offset(nx, Y(lpt.equity)))
        drawCircle(if (v.balance >= v.initial) C.green else C.red, 4 * px, Offset(nx, Y(lpt.equity)), style = Stroke(2 * px))
    }
}

/** Mini gráfico de cada ficha de posición. */
@Composable
fun Spark(points: List<Px>, up: Boolean, modifier: Modifier) {
    Canvas(modifier) {
        val sx = size.width / 80f; val sy = size.height / 22f
        if (points.size < 2) {
            drawLine(C.border2, Offset(0f, 11 * sy), Offset(80 * sx, 11 * sy), 1.5f * density, pathEffect = PathEffect.dashPathEffect(floatArrayOf(2 * density, 3 * density)))
            return@Canvas
        }
        val ps = points.map { it.p }
        val mn = ps.min(); val mx = ps.max(); val span = if (mx - mn != 0.0) mx - mn else 1.0
        val path = Path()
        ps.forEachIndexed { i, p ->
            val x = (i.toFloat() / (ps.size - 1) * 80f) * sx
            val y = (20 - ((p - mn) / span * 18)).toFloat() * sy
            if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
        }
        drawPath(path, if (up) C.green else C.red, style = Stroke(1.5f * density))
    }
}

/** Donut del win rate. */
@Composable
fun Donut(winRate: Double, hasClosed: Boolean) {
    Box(Modifier.size(84.dp), contentAlignment = Alignment.Center) {
        Canvas(Modifier.fillMaxSize()) {
            val k = size.width / 80f
            val r = 32 * k; val sw = 8 * k
            drawCircle(C.red.copy(alpha = if (hasClosed) .85f else .2f), r, center, style = Stroke(sw))
            if (hasClosed && winRate > 0) drawArc(C.green, -90f, (winRate / 100 * 360).toFloat(), false, Offset(center.x - r, center.y - r), Size(2 * r, 2 * r), style = Stroke(sw, cap = StrokeCap.Butt))
        }
        T("${Fmt.f1(winRate)} %", ts(12f, C.text, mono = true, weight = FontWeight.Bold))
    }
}

// ---------------------------------------------------------------- velas
class Candle(val m: Long, val t: Long, val o: Double, var h: Double, var l: Double, var c: Double)
class HLine(val pct: Double, val cls: String, val label: String)
class VLine(val t: Long, val cls: String, val label: String)
class Mark(val t: Long, val p: Double)

fun buildCandles(samples: List<List<Double>>, ticks: List<List<Double>>, t0: Long, entry: Double, extra: List<Px>, tfMin: Int): List<Candle> {
    class K(val m: Long, var o: Double, var h: Double, var l: Double, var c: Double, val src: String)
    val mins = LinkedHashMap<Long, K>()
    for (k in samples) {
        val m = floor(k.getOrElse(0) { 0.0 } / 60000).toLong()
        if (k.getOrElse(1) { 0.0 } > 0) mins[m] = K(m, k[1], k.getOrElse(2) { 0.0 }, k.getOrElse(3) { 0.0 }, k.getOrElse(4) { 0.0 }, "vela")
    }
    val pts = ticks.map { Px(t0 + it.getOrElse(0) { 0.0 }.toLong(), entry * (1 + it.getOrElse(1) { 0.0 } / 100)) } + extra
    for (x in pts.sortedBy { it.t }) {
        if (!(x.p > 0)) continue
        val m = x.t.floorDiv(60000L)
        val k = mins[m]
        if (k == null) mins[m] = K(m, x.p, x.p, x.p, x.p, "tick")
        else if (k.src == "tick") { k.h = max(k.h, x.p); k.l = min(k.l, x.p); k.c = x.p }
    }
    val out = ArrayList<Candle>()
    for (k in mins.values.sortedBy { it.m }) {
        val b = k.m.floorDiv(tfMin.toLong()) * tfMin
        val last = out.lastOrNull()
        if (last != null && last.m == b) { last.h = max(last.h, k.h); last.l = min(last.l, k.l); last.c = k.c }
        else out.add(Candle(b, b * 60000, k.o, k.h, k.l, k.c))
    }
    return out
}

private fun clsColor(cls: String): Color = when (cls) {
    "pm-entry" -> C.muted; "pm-stop" -> C.red; "pm-trail" -> C.green; "pm-arm" -> C.amber.copy(alpha = .7f)
    "pm-buy" -> C.blue; "pm-sell" -> C.amber; else -> C.muted
}

/** Gráfica de velas en % sobre la entrada (candleSvg de la web). */
@Composable
fun CandleChart(candles: List<Candle>, entry: Double, lines: List<HLine>, vlines: List<VLine> = emptyList(), dim: Long? = null, marks: List<Mark> = emptyList(), tf: Int = 1) {
    if (candles.isEmpty() || !(entry > 0)) {
        T("Todavía no hay precios guardados para dibujar esta operación.", ts(11f, C.muted), Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 30.dp),
            align = androidx.compose.ui.text.style.TextAlign.Center)
        return
    }
    val MAXC = 90
    val cut = if (candles.size > MAXC) candles.takeLast(MAXC) else candles
    val tm = rememberTextMeasurer()
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val W = max(280f, maxWidth.value); val H = 200f
        val scale = maxWidth.value / W
        Canvas(Modifier.fillMaxWidth().height((H * scale).dp)) {
            val k = size.width / W
            val L = 50f; val R = 10f; val T = 12f; val B = 22f
            fun pc(x: Double) = (x / entry - 1) * 100
            val ys = cut.flatMap { listOf(pc(it.h), pc(it.l)) } + lines.map { it.pct } + 0.0
            var lo = ys.min(); var hi = ys.max()
            val pad = ((hi - lo) * 0.08).let { if (it == 0.0) 1.0 else it }; lo -= pad; hi += pad
            val step = tf * 60000L
            val vts = vlines.map { it.t }
            val t0 = (listOf(cut[0].t) + (if (candles.size > MAXC) emptyList() else vts)).min()
            val t1 = (listOf(cut.last().t + step) + vts.map { it + 1000 }).max()
            fun X(t: Long) = (L + ((t - t0).toDouble() / (t1 - t0)) * (W - L - R)).toFloat() * k
            fun Y(v: Double) = (T + (1 - (v - lo) / (hi - lo)) * (H - T - B)).toFloat() * k
            val cw = max(1.0, min(14.0, ((W - L - R) / cut.size) * 0.7)).toFloat() * k
            for (v in listOf(hi - pad, (hi + lo) / 2, lo + pad)) text(tm, "${Fmt.sgn(v)}${Fmt.f1(v)} %", (L - 6) * k, Y(v) + 3 * k, C.muted, anchorEnd = true)
            val span = ((t1 - t0) / 60000.0).roundToLong()
            text(tm, Fmt.hhmm(t0), L * k, (H - 6) * k, C.muted)
            text(tm, "${Fmt.hhmm(t1)} · ${if (span >= 60) "${span / 60} h ${span % 60} min" else "$span min"}", (W - R) * k, (H - 6) * k, C.muted, anchorEnd = true)
            val dash = PathEffect.dashPathEffect(floatArrayOf(4 * density, 4 * density))
            for (l in lines) {
                val col = clsColor(l.cls)
                drawLine(col, Offset(L * k, Y(l.pct)), Offset((W - R) * k, Y(l.pct)), density, pathEffect = dash)
                text(tm, l.label, (L + 4) * k, Y(l.pct) + (if (l.cls == "pm-entry") 13 else -4) * k, col, bold = true)
            }
            for (v in vlines) {
                if (v.t < t0 || v.t > t1) continue
                val col = clsColor(v.cls)
                drawLine(col, Offset(X(v.t), T * k), Offset(X(v.t), (H - B) * k), density, pathEffect = PathEffect.dashPathEffect(floatArrayOf(2 * density, 3 * density)))
                text(tm, v.label, X(v.t) + 3 * k, (T + 9) * k, col, bold = true)
            }
            for (c in cut) {
                val x = X(c.t + step / 2); val up = c.c >= c.o
                val col = if (dim != null && c.t >= dim) Color(0xFF3A4659) else if (up) C.green else C.red
                drawLine(col, Offset(x, Y(pc(c.h))), Offset(x, Y(pc(c.l))), density)
                val yo = Y(pc(c.o)); val yc = Y(pc(c.c))
                drawRect(col, Offset(x - cw / 2, min(yo, yc)), Size(cw, max(1 * k, abs(yc - yo))))
            }
            for (m in marks) {
                if (m.t < t0 || m.t > t1) continue
                val o = Offset(X(m.t), Y(pc(m.p)))
                drawCircle(C.blue, 4 * k, o); drawCircle(Color.White, 4 * k, o, style = Stroke(density))
            }
        }
    }
    if (candles.size > MAXC) T("Se ven las últimas $MAXC velas de ${candles.size}. Cambia a 5 o 10 min para verla entera.", ts(11f, C.muted), Modifier.padding(start = 6.dp, end = 6.dp, top = 2.dp, bottom = 4.dp))
}
