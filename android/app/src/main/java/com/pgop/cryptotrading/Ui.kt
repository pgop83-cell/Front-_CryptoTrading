package com.pgop.cryptotrading

import androidx.compose.animation.core.*
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.scale
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.drawOutline
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.*
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.*
import kotlin.math.sqrt

/** Colores de styles.css (:root). */
object C {
    val bg = Color(0xFF0A0E15)
    val panel = Color(0xFF10151E)
    val panel2 = Color(0xFF141A25)
    val border = Color(0xFF212A38)
    val border2 = Color(0xFF2B3545)
    val text = Color(0xFFDFE6F0)
    val muted = Color(0xFF7D8A9E)
    val green = Color(0xFF4ADE80)
    val red = Color(0xFFF87171)
    val amber = Color(0xFFF5B041)
    val blue = Color(0xFF60A5FA)
    val purple = Color(0xFFC084FC)
    val cyan = Color(0xFF22D3EE)
    val pink = Color(0xFFF472B6)
    val orange = Color(0xFFFB923C)
    val segOn = Color(0xFF222B3A)
    fun rgba(r: Int, g: Int, b: Int, a: Float) = Color(r, g, b, (a * 255).toInt())
    fun agent(id: String): Color = when (id) {
        "SCOUT" -> amber; "FILTER" -> pink; "ANALYST" -> blue; "EXECUTOR" -> red; "RISK" -> purple
        "LOGGER" -> orange; "BOT7_STORM" -> amber; "LIVE" -> cyan; else -> text
    }
    fun pn(up: Boolean) = if (up) green else red
}

val Mono = FontFamily.Monospace
val Sans = FontFamily.Default

/** Texto con la misma caja que en CSS: interlineado repartido arriba y abajo, sin relleno extra. */
fun ts(size: Float, color: Color = C.text, mono: Boolean = false, weight: FontWeight = FontWeight.Normal, ls: Float = 0f, lh: Float = 1.45f): TextStyle =
    TextStyle(
        fontSize = size.sp, color = color, fontFamily = if (mono) Mono else Sans, fontWeight = weight,
        letterSpacing = if (ls != 0f) ls.em else TextUnit.Unspecified, lineHeight = (size * lh).sp,
        platformStyle = PlatformTextStyle(includeFontPadding = false),
        lineHeightStyle = LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.None)
    )

@Composable
fun T(text: String, style: TextStyle, modifier: Modifier = Modifier, maxLines: Int = Int.MAX_VALUE, align: TextAlign? = null, ellipsis: Boolean = false) {
    androidx.compose.material3.Text(text, modifier, style = style, maxLines = maxLines, softWrap = maxLines != 1 || !ellipsis,
        overflow = if (ellipsis) TextOverflow.Ellipsis else TextOverflow.Clip, textAlign = align)
}

@Composable
fun T(text: AnnotatedString, style: TextStyle, modifier: Modifier = Modifier, maxLines: Int = Int.MAX_VALUE, align: TextAlign? = null, ellipsis: Boolean = false) {
    androidx.compose.material3.Text(text, modifier, style = style, maxLines = maxLines,
        overflow = if (ellipsis) TextOverflow.Ellipsis else TextOverflow.Clip, textAlign = align)
}

/** .lbl: mono 11 px, mayúsculas, espaciado .03em (móvil). */
fun lblStyle(color: Color = C.muted, size: Float = 11f) = ts(size, color, mono = true, ls = 0.03f)
@Composable fun Lbl(text: String, modifier: Modifier = Modifier, color: Color = C.muted, size: Float = 11f) = T(text.uppercase(Fmt.ES), lblStyle(color, size), modifier)

fun sp(c: Color, bold: Boolean = false, mono: Boolean? = null, size: Float? = null, ls: Float? = null) = androidx.compose.ui.text.SpanStyle(
    color = c, fontWeight = if (bold) FontWeight.Bold else null, fontFamily = mono?.let { if (it) Mono else Sans },
    fontSize = size?.sp ?: TextUnit.Unspecified, letterSpacing = ls?.em ?: TextUnit.Unspecified)

/** Degradado de CSS linear-gradient(<deg>, color, transparent <stop>%) con la geometría del navegador. */
fun Modifier.cssGradient(deg: Float, color: Color, stop: Float, shape: Shape? = null): Modifier = this.drawBehind {
    val a = Math.toRadians(deg.toDouble())
    val dx = kotlin.math.sin(a).toFloat(); val dy = -kotlin.math.cos(a).toFloat()
    val len = kotlin.math.abs(size.width * dx) + kotlin.math.abs(size.height * dy)
    val c = Offset(size.width / 2, size.height / 2)
    val start = c - Offset(dx, dy) * (len / 2); val end = c + Offset(dx, dy) * (len / 2)
    val brush = Brush.linearGradient(0f to color, stop to color.copy(alpha = 0f), 1f to color.copy(alpha = 0f), start = start, end = end)
    if (shape != null) {
        val o = shape.createOutline(size, layoutDirection, this)
        drawOutline(o, brush)
    } else drawRect(brush)
}

@Composable
fun Card(modifier: Modifier = Modifier, borderColor: Color = C.border, radius: Dp = 12.dp, pad: PaddingValues = PaddingValues(14.dp),
         bg: Color = C.panel, content: @Composable ColumnScope.() -> Unit) {
    val sh = RoundedCornerShape(radius)
    Column(modifier.fillMaxWidth().clip(sh).background(bg, sh).border(1.dp, borderColor, sh).padding(pad), content = content)
}

/** Cabecera de tarjeta (.card-h): título y etiqueta a la derecha que salta de línea si no cabe. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun CardH(modifier: Modifier = Modifier, bottom: Dp = 12.dp, left: @Composable () -> Unit, right: (@Composable () -> Unit)? = null) {
    FlowRow(modifier.fillMaxWidth().padding(bottom = bottom), horizontalArrangement = Arrangement.SpaceBetween, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Box(Modifier.align(Alignment.CenterVertically)) { left() }
        if (right != null) Box(Modifier.align(Alignment.CenterVertically)) { right() }
    }
}

/** <b>Título</b> <span class="lbl">…</span> en una línea que se parte como en HTML. */
fun titleWithLbl(title: String, lbl: String?): AnnotatedString = buildAnnotatedString {
    withStyle(sp(C.text).copy(fontWeight = FontWeight.SemiBold, fontSize = 17.sp)) { append(title) }
    if (!lbl.isNullOrEmpty()) {
        append(" ")
        withStyle(sp(C.muted, mono = true, size = 11f, ls = 0.03f)) { append(lbl.uppercase(Fmt.ES)) }
    }
}
val titleStyle get() = ts(15f, C.text)

@Composable
fun Dot(color: Color, size: Dp = 7.dp) = Box(Modifier.size(size).background(color, CircleShape))

/** .pulse: punto con un anillo que late. */
@Composable
fun Pulse(color: Color, animate: Boolean = true) {
    if (Shots.active || !animate) {
        Box(Modifier.size(7.dp).drawBehind {
            drawCircle(color)
            if (animate) drawCircle(color.copy(alpha = 0.55f), (size.minDimension / 2 + 3.dp.toPx()) * 1.1f, style = Stroke(1.dp.toPx()))
        })
        return
    }
    val inf = rememberInfiniteTransition(label = "ping")
    val k by inf.animateFloat(0f, 1f, infiniteRepeatable(tween(1800, easing = LinearOutSlowInEasing)), label = "k")
    Box(Modifier.size(7.dp).drawBehind {
        drawCircle(color)
        if (animate && !Shots.active) {
            val sc = 0.6f + (1.9f - 0.6f) * k
            val r = (size.minDimension / 2 + 3.dp.toPx()) * sc
            drawCircle(color.copy(alpha = 0.9f * (1 - k)), r, style = Stroke(1.dp.toPx()))
        } else if (animate) {
            val r = (size.minDimension / 2 + 3.dp.toPx()) * 1.1f
            drawCircle(color.copy(alpha = 0.55f), r, style = Stroke(1.dp.toPx()))
        }
    })
}

/** Para las capturas de pantalla: sin animaciones. */
object Shots { var active = false }

enum class BtnKind { PLAIN, GREEN, AMBER, RED, ARMED }

@Composable
fun Btn(text: String, kind: BtnKind = BtnKind.PLAIN, modifier: Modifier = Modifier, size: Float = 11f, pad: PaddingValues = PaddingValues(horizontal = 10.dp, vertical = 5.dp),
        enabled: Boolean = true, minHeight: Dp = 0.dp, bold: Boolean = false, icon: (@Composable (Color) -> Unit)? = null, onClick: () -> Unit) {
    val (fg, bd, bg) = when (kind) {
        BtnKind.PLAIN -> Triple(C.muted, C.border2, C.panel2)
        BtnKind.GREEN -> Triple(C.green, C.rgba(74, 222, 128, .5f), C.rgba(74, 222, 128, .07f).compositeOver(C.panel2))
        BtnKind.AMBER -> Triple(C.amber, C.rgba(245, 176, 65, .5f), C.rgba(245, 176, 65, .06f).compositeOver(C.panel2))
        BtnKind.RED -> Triple(C.red, C.rgba(248, 113, 113, .5f), C.rgba(248, 113, 113, .07f).compositeOver(C.panel2))
        BtnKind.ARMED -> Triple(Color(0xFF111111), C.amber, C.amber)
    }
    val sh = RoundedCornerShape(4.dp)
    Box(modifier.alpha(if (enabled) 1f else .5f).heightIn(min = minHeight).clip(sh).background(bg, sh).border(1.dp, bd, sh)
        .clickable(enabled = enabled, onClick = onClick).padding(pad), contentAlignment = Alignment.Center) {
        if (icon == null) T(text, ts(size, fg, mono = true, weight = if (bold) FontWeight.Bold else FontWeight.Normal, lh = 1.2f), align = TextAlign.Center)
        else Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
            Box(Modifier.size((size * 0.95f).dp)) { icon(fg) }
            T(text, ts(size, fg, mono = true, weight = if (bold) FontWeight.Bold else FontWeight.Normal, lh = 1.2f), align = TextAlign.Center)
        }
    }
}

/** ⏻ dibujado: el glifo no existe en todas las fuentes de Android. */
@Composable
fun PowerIcon(c: Color) = androidx.compose.foundation.Canvas(Modifier.fillMaxSize()) {
    val w = size.minDimension; val st = w * 0.13f
    drawArc(c, startAngle = -60f, sweepAngle = 300f, useCenter = false, topLeft = androidx.compose.ui.geometry.Offset(st / 2, st / 2 + w * 0.06f),
        size = androidx.compose.ui.geometry.Size(w - st, w - st), style = androidx.compose.ui.graphics.drawscope.Stroke(st, cap = androidx.compose.ui.graphics.StrokeCap.Round))
    drawLine(c, androidx.compose.ui.geometry.Offset(w / 2, st / 2), androidx.compose.ui.geometry.Offset(w / 2, w * 0.48f), st, androidx.compose.ui.graphics.StrokeCap.Round)
}

/** ⟳ dibujado. */
@Composable
fun RefreshIcon(c: Color) = androidx.compose.foundation.Canvas(Modifier.fillMaxSize()) {
    val w = size.minDimension; val st = w * 0.12f
    drawArc(c, startAngle = -80f, sweepAngle = 300f, useCenter = false, topLeft = androidx.compose.ui.geometry.Offset(st, st),
        size = androidx.compose.ui.geometry.Size(w - 2 * st, w - 2 * st), style = androidx.compose.ui.graphics.drawscope.Stroke(st, cap = androidx.compose.ui.graphics.StrokeCap.Round))
    val tip = androidx.compose.ui.geometry.Offset(w / 2 + w * 0.06f, st)
    val path = androidx.compose.ui.graphics.Path().apply {
        moveTo(tip.x + w * 0.2f, tip.y); lineTo(tip.x - w * 0.06f, tip.y - w * 0.16f); lineTo(tip.x - w * 0.06f, tip.y + w * 0.16f); close()
    }
    drawPath(path, c)
}

fun Color.compositeOver(bg: Color): Color {
    val a = this.alpha
    return Color(red * a + bg.red * (1 - a), green * a + bg.green * (1 - a), blue * a + bg.blue * (1 - a), 1f)
}

/** .seg: botones pegados con separadores. */
@Composable
fun Seg(options: List<Pair<String, String>>, selected: String, modifier: Modifier = Modifier, size: Float = 11f,
        pad: PaddingValues = PaddingValues(horizontal = 9.dp, vertical = 4.dp), fill: Boolean = false, cols: Int = 0, onPick: (String) -> Unit) {
    val sh = RoundedCornerShape(4.dp)
    @Composable
    fun RowScope.cell(k: String, label: String) {
        val on = k == selected
        Box(
            (if (fill || cols > 0) Modifier.weight(1f) else Modifier).fillMaxHeight().background(if (on) C.segOn else Color.Transparent)
                .clickable { onPick(k) }.padding(pad), contentAlignment = Alignment.Center
        ) { T(label, ts(size, if (on) C.text else C.muted, mono = true, lh = 1.2f), maxLines = 1) }
    }
    if (cols <= 0) {
        Row(modifier.clip(sh).border(1.dp, C.border2, sh).height(IntrinsicSize.Min)) {
            options.forEachIndexed { i, (k, label) ->
                cell(k, label)
                if (i < options.size - 1) Box(Modifier.width(1.dp).fillMaxHeight().background(C.border2))
            }
        }
        return
    }
    // Como la web en el móvil: rejilla de `cols` columnas; lo que no cabe pasa a la fila de abajo.
    Column(modifier.clip(sh).border(1.dp, C.border2, sh)) {
        options.chunked(cols).forEachIndexed { ri, chunk ->
            if (ri > 0) Box(Modifier.fillMaxWidth().height(1.dp).background(C.border2))
            Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min)) {
                chunk.forEachIndexed { i, (k, label) ->
                    cell(k, label)
                    if (i < cols - 1) Box(Modifier.width(1.dp).fillMaxHeight().background(C.border2))
                }
                repeat(cols - chunk.size) { j ->
                    Spacer(Modifier.weight(1f))
                    if (chunk.size + j < cols - 1) Spacer(Modifier.width(1.dp))
                }
            }
        }
    }
}

/** .chip */
@Composable
fun Chip(modifier: Modifier = Modifier, fg: Color, bd: Color, bg: Color = Color.Transparent, pad: PaddingValues = PaddingValues(horizontal = 8.dp, vertical = 3.dp),
         content: @Composable RowScope.() -> Unit) {
    val sh = RoundedCornerShape(4.dp)
    Row(modifier.clip(sh).background(bg, sh).border(1.dp, bd, sh).padding(pad), verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp), content = content)
}

/** .pc-tag */
@Composable
fun Tag(text: String, kind: String = "") {
    val (bg, fg) = when (kind) {
        "trail" -> C.rgba(74, 222, 128, .13f) to C.green
        "warn" -> C.rgba(245, 176, 65, .13f) to C.amber
        "rule" -> C.rgba(96, 165, 250, .14f) to C.blue
        else -> Color(0xFF1E2633) to C.muted
    }
    Box(Modifier.clip(RoundedCornerShape(3.dp)).background(bg).padding(horizontal = 5.dp, vertical = 1.dp)) {
        T(text, ts(9f, fg, mono = true, weight = FontWeight.Bold, lh = 1.45f), maxLines = 1)
    }
}

/** Fondo semitransparente para modales. */
@Composable
fun Scrim(onDismiss: () -> Unit, content: @Composable BoxScope.() -> Unit) {
    Box(Modifier.fillMaxSize().background(C.rgba(3, 6, 10, .7f)).clickable(remember { MutableInteractionSource() }, null, onClick = onDismiss), content = content)
}

fun Modifier.noRipple(onClick: () -> Unit): Modifier = this.clickable(MutableInteractionSource(), null, onClick = onClick)

fun hsl(h: Float, s: Float, l: Float, a: Float = 1f): Color = Color.hsl(((h % 360) + 360) % 360, s, l, a)

fun tokenHue(sym: String): Int {
    var h = 0
    for (ch in sym) h = (h * 31 + ch.code) % 360
    return h
}
