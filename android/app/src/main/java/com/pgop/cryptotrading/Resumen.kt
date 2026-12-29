package com.pgop.cryptotrading

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.runtime.*
import kotlinx.coroutines.launch
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.JsonObject
import kotlin.math.max
import kotlin.math.roundToInt

// =============================================================== barra superior
class EngineInfo(val status: String, val dot: Color, val dotIdle: Boolean, val chipFg: Color, val chipBd: Color, val chipBg: Color, val chipText: String,
                 val warnBar: Boolean, val latency: String, val syncs: String, val prices: String, val retries: String, val next: String)

fun engineInfo(d: Desk): EngineInfo {
    val now = d.srvNow()
    val stateDown = d.netState.fails >= 3 || !d.online
    val green = Triple(C.green, C.rgba(74, 222, 128, .35f), C.rgba(74, 222, 128, .08f))
    val amber = Triple(C.amber, C.rgba(245, 176, 65, .4f), C.rgba(245, 176, 65, .08f))
    val status: String; val dot: Color; var idle = false; val chip: Triple<Color, Color, Color>; val chipText: String
    val r = d.remote
    if (d.paused) {
        status = "En pausa. Pulsa «Reanudar auto-refresco» para seguir sincronizando."
        dot = C.muted; idle = true; chip = Triple(C.muted, C.border2, Color.Transparent); chipText = "AUTO-REFRESCO EN PAUSA"
    } else if (r == null) {
        status = if (d.netState.fails > 0) "Conectando con el estado del worker… (reintento ${d.netState.fails})" else "Conectando con el estado del worker…"
        dot = C.amber; chip = amber; chipText = "CONECTANDO…"
    } else {
        val upd = r.o("meta").t("updatedAt") ?: 0
        val onPc = d.pcLive()
        val info = d.pc.info
        val parts = ArrayList<String>()
        parts.add(if (onPc) "EN VIVO desde ${info.s("host")}: ${if (info.b("paused")) "BOT EN PAUSA" else "bot en marcha, última revisión hace ${Fmt.ago(now - upd)}"}"
                  else "Datos del worker de las ${Fmt.hhmm(upd)} (hace ${Fmt.ago(now - upd)})")
        if (!onPc && d.pcUrl().isNotEmpty() && d.pc.needsKey && d.pc.alive) parts.add("el PC de casa está en marcha: escribe su clave en ⚙ Configuración para verlo en vivo")
        else if (!onPc && d.pcUrl().isNotEmpty() && d.pc.fails > 0) parts.add("el PC de casa no responde: se muestra la última foto publicada")
        if (d.netPrice.total > 0) {
            parts.add(if (d.netPrice.lastOk > 0 && d.netPrice.fails == 0) "precios en vivo hace ${Fmt.ago(now - d.netPrice.lastOk)}"
                      else if (d.netPrice.lastOk > 0) "precios en vivo hace ${Fmt.ago(now - d.netPrice.lastOk)}, reintentando"
                      else "precios en vivo: esperando a DexScreener; se muestra el último precio del worker")
        } else parts.add("sin posiciones abiertas que seguir")
        if (stateDown) parts.add(if (d.online) "reconectando con GitHub Pages" else "sin conexión: se reanuda solo al volver la red")
        if (!onPc && now - upd > 75 * 60_000) parts.add("el worker lleva un rato sin publicar (GitHub retrasa a veces los cron)")
        status = parts.joinToString(" · ")
        dot = if (stateDown) C.amber else C.green
        chip = if (stateDown) amber else green
        chipText = if (stateDown) "RECONECTANDO…" else if (onPc) "EN VIVO · ${info.s("host")}" else "AUTO-REFRESCO ACTIVO"
    }
    val lat = d.netPrice.latency ?: d.netState.latency
    val pcNext = if (d.pcLive() && !d.pc.info.b("paused")) d.pc.info.t("nextFullAt") else null
    val slot = pcNext ?: d.nextWorkerSlot(now)
    return EngineInfo(status, dot, idle, chip.first, chip.second, chip.third, chipText, d.netState.fails > 0 || d.netPrice.fails > 0,
        if (lat != null) "$lat ms" else "–", "${d.netState.syncs}", if (d.netPrice.total > 0) "${d.netPrice.ok}/${d.netPrice.total}" else "–", "${d.retries}",
        if (d.pcLive() && d.pc.info.b("paused")) "en pausa" else "${Fmt.hhmmss(slot)} (en ${Fmt.ago(max(0, slot - now))})")
}

@Composable
fun TopBar(d: Desk, modifier: Modifier = Modifier) {
    @Suppress("UNUSED_VARIABLE") val rev = d.rev
    @Suppress("UNUSED_VARIABLE") val tick = d.nowTick
    val e = engineInfo(d)
    val sh = RoundedCornerShape(12.dp)
    Column(modifier.fillMaxWidth().clip(sh).background(C.rgba(16, 21, 30, .96f), sh).border(1.dp, C.border, sh).padding(horizontal = 12.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            T("AUTONOMOUS DESK · v3.4", ts(14f, C.text, mono = true, weight = FontWeight.Bold, ls = 0.02f), Modifier.weight(1f), maxLines = 1, ellipsis = true)
            Chip(fg = e.chipFg, bd = e.chipBd, bg = e.chipBg, pad = PaddingValues(horizontal = 9.dp, vertical = 5.dp)) {
                Box(Modifier.size(7.dp)) { Pulse(e.chipFg, animate = !e.dotIdle) }
                T(e.chipText, ts(12f, e.chipFg, mono = true), maxLines = 1)
            }
        }
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            val r = d.remote
            // La guardia es de la cartera abierta: en la lista, donde se ven todas, no pinta nada.
            if (d.view == "carteras" && d.mesas.list().size > 1) Spacer(Modifier.weight(1f))
            else if (r != null) {
                val v = d.lastView
                val floor = r.o("capital").n("protectionFloor"); val aug = r.o("capital").n("augmentedCapital")
                val storm = r.o("stormMode").b("active")
                val near = v != null && v.balance < floor * 1.03
                val (fg, bd, bg) = when {
                    storm -> Triple(C.red, C.rgba(248, 113, 113, .4f), C.rgba(248, 113, 113, .08f))
                    near -> Triple(C.amber, C.rgba(245, 176, 65, .4f), C.rgba(245, 176, 65, .08f))
                    else -> Triple(C.text, C.border2, Color.Transparent)
                }
                val txt = when {
                    storm -> "TORMENTA ACTIVA · compras bloqueadas · Suelo ${Fmt.f0(floor)} $"
                    near -> "GUARDIA ALERTA · Saldo cerca del suelo ${Fmt.f0(floor)} $"
                    else -> "GUARDIA OK · Suelo ${Fmt.f0(floor)} $ / Tope ${Fmt.f0(aug)} $"
                }
                Chip(Modifier.weight(1f), fg = fg, bd = bd, bg = bg, pad = PaddingValues(horizontal = 9.dp, vertical = 6.dp)) {
                    Dot(if (storm) C.red else if (near) C.amber else C.green)
                    T(txt, ts(12f, fg, mono = true, lh = 1.3f))
                }
            } else {
                Chip(Modifier.weight(1f), fg = C.text, bd = C.border2, pad = PaddingValues(horizontal = 9.dp, vertical = 6.dp)) {
                    Dot(C.green); T("GUARDIA OK", ts(12f, C.text, mono = true, lh = 1.3f))
                }
            }
            Btn("⚙ Configuración", size = 12f, pad = PaddingValues(horizontal = 10.dp, vertical = 8.dp)) { d.openRules() }
        }
    }
}

// =============================================================== capital de un vistazo
@Composable
fun CapTile(modifier: Modifier, kind: String, storm: Boolean = false, pad: PaddingValues = PaddingValues(horizontal = 12.dp, vertical = 10.dp), content: @Composable ColumnScope.() -> Unit) {
    val sh = RoundedCornerShape(6.dp)
    val (bd, grad) = when (kind) {
        "total" -> C.rgba(74, 222, 128, .35f) to C.rgba(74, 222, 128, .08f)
        "margin" -> if (storm) C.rgba(248, 113, 113, .5f) to C.rgba(248, 113, 113, .08f) else C.rgba(96, 165, 250, .4f) to null
        "aug" -> C.rgba(245, 176, 65, .45f) to C.rgba(245, 176, 65, .07f)
        "vault" -> C.rgba(250, 204, 21, .35f) to C.rgba(250, 204, 21, .08f)
        else -> C.border to null
    }
    var m = modifier.clip(sh).background(C.panel2, sh)
    if (grad != null) m = m.cssGradient(135f, grad, 0.7f)
    Column(m.border(1.dp, bd, sh).padding(pad), content = content)
}

@Composable
fun CapLbl(text: String, hint: String? = null) {
    T(text, lblStyle())
    if (hint != null) T(hint, ts(11f, C.amber.copy(alpha = .8f), mono = true), Modifier.padding(top = 2.dp))
}

/** Dos columnas iguales con 8 dp de hueco y la misma altura por fila (CSS grid). */
@Composable
fun Grid2(gap: Dp = 8.dp, rowGap: Dp = 8.dp, items: List<@Composable (Modifier) -> Unit>) {
    Column(verticalArrangement = Arrangement.spacedBy(rowGap)) {
        items.chunked(2).forEach { row ->
            Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(gap)) {
                row.forEach { it(Modifier.weight(1f).fillMaxHeight()) }
                if (row.size == 1) Spacer(Modifier.weight(1f))
            }
        }
    }
}

@Composable
fun CapitalCard(d: Desk, v: View) {
    val s = d.remote!!
    val cap = s.o("capital")
    val total = v.balance; val cash = v.cash; val inv = max(0.0, total - cash)
    val vault = cap.n("vault"); val vaultCap = cap.n("vaultCap")
    val totalPnl = total + vault - v.initial; val totalPct = if (v.initial != 0.0) totalPnl / v.initial * 100 else 0.0
    val ds = d.dayStats(v)
    val aug = max(cap.n("augmentedCapital"), v.initial)
    val floor = cap.n("protectionFloor")
    val storm = s.o("stormMode").b("active")
    val margin = total - floor
    val marginPct = if (total != 0.0) margin / total * 100 else 0.0
    val cashPct = if (total != 0.0) cash / total * 100 else 100.0
    val openPnl = v.pos.sumOf { it.pnl }
    val toAug = total - aug
    val nowMs = d.now()

    Card {
        CardH(bottom = 8.dp, left = { T("Capital de un vistazo", ts(17f, C.text, weight = FontWeight.SemiBold)) },
            right = { T("HOY ${Fmt.longDay(nowMs).uppercase(Fmt.ES)}", lblStyle()) })
        val valSt = { c: Color -> ts(22f, c, mono = true, weight = FontWeight.Bold) }
        val subSt = { c: Color -> ts(12.5f, c, mono = true, lh = 1.4f) }
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Grid2(items = listOf(
                { m -> CapTile(m, "aug") {
                    CapLbl("CAPITAL DE TRABAJO", "tope: lo que pasa va al baúl")
                    T(Fmt.usd(aug), valSt(C.text), Modifier.padding(top = 4.dp))
                    T("${if (toAug >= 0) "en máximos" else "${Fmt.sUsd(toAug)} para volver a subir"} · suelo ${Fmt.f2(floor)} $", subSt(if (toAug >= 0) C.green else C.muted), Modifier.padding(top = 3.dp))
                } },
                { m -> CapTile(m, "margin", storm = storm || margin <= 0) {
                    CapLbl("MARGEN ANTES DE TORMENTA", "lo que puedes perder")
                    T(Fmt.usd(margin), valSt(C.pn(margin > 0)), Modifier.padding(top = 4.dp))
                    T(if (storm) "tormenta activa · ${if (margin <= 0) "bajo" else "sobre"} el suelo ${Fmt.f2(floor)} $"
                      else if (margin > 0) "${Fmt.f1(marginPct)} % del saldo · suelo ${Fmt.f2(floor)} $" else "por debajo del suelo ${Fmt.f2(floor)} $",
                      subSt(if (storm || margin <= 0) C.red else C.muted), Modifier.padding(top = 3.dp))
                } }
            ))
            CapTile(Modifier.fillMaxWidth(), "total", pad = PaddingValues(14.dp)) {
                CapLbl("CAPITAL TOTAL")
                AnimatedMoney(total, ts(40f, C.pn(totalPnl >= 0), mono = true, weight = FontWeight.Bold, ls = -0.01f), Modifier.padding(top = 2.dp))
                T("${if (totalPnl >= 0) "▲" else "▼"} ${Fmt.sUsd(totalPnl)} (${Fmt.sPct(totalPct)}) desde ${Fmt.f2(v.initial)} $${if (vault > 0) " (con baúl)" else ""}",
                    subSt(C.pn(totalPnl >= 0)), Modifier.padding(top = 3.dp))
            }
            Grid2(items = listOf(
                { m -> CapTile(m, "vault") {
                    CapLbl("BAÚL", "beneficio apartado, no se juega")
                    T(Fmt.usd(vault), valSt(C.green), Modifier.padding(top = 4.dp))
                    T(if (cap?.containsKey("vaultCap") != true) "el motor del PC aún no lo aplica" else if (vaultCap > 0) "lo que pasa de ${Fmt.f2(vaultCap)} $ tras cada venta · total ${Fmt.f2(total + vault)} $" else "sin tope: todo se vuelve a jugar",
                        subSt(C.muted), Modifier.padding(top = 3.dp))
                } },
                { m -> CapTile(m, "") {
                    CapLbl("LÍQUIDO (LIBRE)")
                    T(Fmt.usd(cash), valSt(C.text), Modifier.padding(top = 4.dp))
                    T("${Fmt.f1(cashPct)} % del total", subSt(C.muted), Modifier.padding(top = 3.dp))
                } },
                { m -> CapTile(m, "") {
                    CapLbl("INVERTIDO AHORA")
                    T(Fmt.usd(inv), valSt(C.text), Modifier.padding(top = 4.dp))
                    T("${v.pos.size} ${if (v.pos.size == 1) "posición" else "posiciones"} · ${Fmt.sUsd(openPnl)} latente", subSt(C.pn(openPnl >= 0)), Modifier.padding(top = 3.dp))
                } },
                { m -> CapTile(m, "") {
                    CapLbl("RESULTADO DE HOY")
                    T("${if (ds.pnl >= 0) "▲" else "▼"} ${Fmt.sUsd(ds.pnl)}", valSt(C.pn(ds.pnl >= 0)), Modifier.padding(top = 4.dp))
                    T("${Fmt.sPct(ds.pct)} · cerrado ${Fmt.sUsd(ds.realized)} · abierto ${Fmt.sUsd(ds.unrealized)}", subSt(C.muted), Modifier.padding(top = 3.dp))
                } }
            ))
        }
        // barra líquido / invertido
        Row(Modifier.padding(top = 10.dp, bottom = 4.dp).fillMaxWidth().height(6.dp).clip(RoundedCornerShape(3.dp)).background(Color(0xFF1C2431))) {
            val cp = (cashPct / 100).toFloat().coerceIn(0f, 1f)
            if (cp > 0f) Box(Modifier.weight(cp).fillMaxHeight().background(C.blue))
            if (1 - cp > 0f) Box(Modifier.weight(1 - cp).fillMaxHeight().background(C.purple))
        }
        val bits = ArrayList<String>()
        bits.add("${ds.ops} cerradas hoy (${ds.wins} G / ${ds.ops - ds.wins} P)")
        ds.best?.let { if (it.n("pnlNet") > 0) bits.add("mejor ${it.s("symbol") ?: (it.s("pair") ?: "").split("/")[0]} ${Fmt.sUsd(it.n("pnlNet"))}") }
        ds.worst?.let { if (it.n("pnlNet") < 0) bits.add("peor ${it.s("symbol") ?: (it.s("pair") ?: "").split("/")[0]} ${Fmt.sUsd(it.n("pnlNet"))}") }
        bits.add("saldo al empezar el día ${Fmt.f2(ds.base)} $")
        Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
            Legend(C.blue, "líquido"); Legend(C.purple, "invertido")
        }
        T(bits.joinToString(" · "), ts(12f, C.muted, mono = true, lh = 1.5f), Modifier.fillMaxWidth())
        // fichas de posiciones
        val all = v.pos + v.fpos
        Column(Modifier.padding(top = 10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (all.isEmpty()) T("Sin posiciones abiertas ahora mismo: todo el capital está líquido.", ts(11f, C.muted))
            for (p in all) PosChip(d, p)
        }
    }
}

@Composable
fun Legend(c: Color, label: String) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(8.dp).clip(RoundedCornerShape(2.dp)).background(c)); Spacer(Modifier.width(4.dp))
        T(label, ts(12f, C.muted, mono = true))
    }
}

/** Número que se desliza hasta el valor nuevo (tweenNumber de la web). */
@Composable
fun AnimatedMoney(value: Double, style: androidx.compose.ui.text.TextStyle, modifier: Modifier = Modifier) {
    val anim = remember { androidx.compose.animation.core.Animatable(value.toFloat()) }
    LaunchedEffect(value) {
        if (Shots.active) anim.snapTo(value.toFloat())
        else anim.animateTo(value.toFloat(), androidx.compose.animation.core.tween(700, easing = androidx.compose.animation.core.CubicBezierEasing(0.33f, 1f, 0.68f, 1f)))
    }
    val shown = if (kotlin.math.abs(anim.value - value) < 0.005) value else anim.value.toDouble()
    T("${Fmt.f2(shown)} $", style, modifier)
}

@Composable
fun PosChip(d: Desk, p: LivePos) {
    val up = p.pnl >= 0
    val sym = p.symbol
    val k = (p.p.s("pairAddress") ?: p.id).lowercase()
    val hist = d.priceHist[k] ?: emptyList()
    val prev = if (hist.size > 1) hist[hist.size - 2].p else null
    val dir = if (prev == null) "" else if (p.livePrice > prev) "▲" else if (p.livePrice < prev) "▼" else "•"
    val sh = RoundedCornerShape(6.dp)
    val accent = C.pn(up)
    Row(Modifier.fillMaxWidth().alpha(if (p.fictional) .7f else 1f).clip(sh).background(C.panel2).cssGradient(90f, if (up) C.rgba(74, 222, 128, .07f) else C.rgba(248, 113, 113, .07f), .6f)
        .border(1.dp, C.border, sh).drawBehind {
            val w = 3.dp.toPx()
            if (p.fictional) {
                var y = 0f; val dash = 6.dp.toPx()
                while (y < size.height) { drawRect(accent, Offset(0f, y), Size(w, minOf(dash, size.height - y))); y += dash * 2 }
            } else drawRect(accent, Offset.Zero, Size(w, size.height))
        }
        .clickable { d.openPos(p.id) }.padding(start = 14.dp, end = 12.dp, top = 10.dp, bottom = 10.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        TokenIcon(sym, 40.dp, 13f)
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                T(if (p.star) "⭐ $sym" else sym, ts(15f, C.text, weight = FontWeight.Bold), maxLines = 1)
                p.ruleLabel?.let { Tag(it.uppercase(Fmt.ES), "rule") }
                if (p.fictional) Tag("SOMBRA") else if (p.status.contains("PEND")) Tag(p.status, "warn") else if (p.trailing) Tag("TRAILING", "trail")
                Spacer(Modifier.weight(1f))
                T(dir, ts(11f, accent))
            }
            T(buildAnnotatedString {
                append("${Fmt.f2(p.value)} $ ")
                withStyle(sp(C.muted)) { append("de ${Fmt.f2(p.cost)} $") }
            }, ts(13.5f, C.text, mono = true), Modifier.padding(top = 1.dp), maxLines = 1)
            T("${Fmt.sUsd(p.pnl)} · ${Fmt.sgn(p.pct)}${Fmt.f1(p.pct)} %", ts(13.5f, accent, mono = true, weight = FontWeight.Bold), maxLines = 1)
        }
        Spark(hist, up, Modifier.size(72.dp, 28.dp))
    }
}

@Composable
fun TokenIcon(sym: String, size: Dp, font: Float, ring: Boolean = true) {
    val h = tokenHue(sym).toFloat()
    Box(Modifier.size(size).drawBehind {
        if (ring) drawCircle(hsl(h, .60f, .55f, .35f), radius = this.size.minDimension / 2 + 2.dp.toPx())
        drawCircle(hsl(h, .55f, .38f))
    }, contentAlignment = Alignment.Center) {
        T(sym.take(2).uppercase(Fmt.ES), ts(font, Color.White, mono = true, weight = FontWeight.Bold, lh = 1f))
    }
}

// =============================================================== curva, DEX, operaciones
@Composable
fun ChartCard(d: Desk, v: View) {
    Card {
        Column(Modifier.fillMaxWidth().padding(bottom = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            T("Curva de capital", ts(17f, C.text, weight = FontWeight.SemiBold))
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                val sh = RoundedCornerShape(4.dp)
                Row(Modifier.clip(sh).background(C.rgba(74, 222, 128, .06f)).border(1.dp, C.rgba(74, 222, 128, .35f), sh).padding(horizontal = 8.dp, vertical = 2.dp),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Pulse(C.green)
                    T(Fmt.hhmmss(d.nowTick), ts(13f, C.green, mono = true, weight = FontWeight.Bold, ls = 0.04f))
                }
                Seg(listOf("5" to "5M", "15" to "15M", "60" to "1H", "480" to "8H", "0" to "TODO"), d.chartMin.toString(), size = 12f,
                    pad = PaddingValues(horizontal = 10.dp, vertical = 6.dp)) { d.chartMin = it.toInt() }
            }
        }
        EquityChart(d, v, Modifier.fillMaxWidth().height(220.dp))
    }
}

@Composable
fun DexCard(d: Desk, v: View) {
    val dexOf = d.dexLookup()
    class Agg { var n = 0; var w = 0; var closed = 0; var pnl = 0.0 }
    val agg = LinkedHashMap<String, Agg>()
    for (t in v.closed) { val k = dexOf(t); val a = agg.getOrPut(k) { Agg() }; a.n++; a.closed++; a.pnl += t.n("pnlNet"); if (t.n("pnlNet") > 0) a.w++ }
    for (p in v.pos) { val k = dexOf(p.p); val a = agg.getOrPut(k) { Agg() }; a.n++; a.pnl += p.pnl }
    val rows = agg.entries.sortedByDescending { it.value.pnl }
    val maxAbs = maxOf(1.0, rows.maxOfOrNull { kotlin.math.abs(it.value.pnl) } ?: 0.0)
    Card {
        CardH(left = { T(titleWithLbl("Rendimiento por DEX", "ATRIBUCIÓN PNL"), titleStyle) },
            right = { T(if (rows.isNotEmpty()) "TOP: ${rows[0].key.uppercase(Fmt.ES)}" else "–", lblStyle()) })
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (rows.isEmpty()) T("Aún no hay operaciones que atribuir.", ts(11f, C.muted))
            for ((k, a) in rows) {
                val wr = if (a.closed > 0) Math.round(a.w.toDouble() / a.closed * 100) else 0
                val sh = RoundedCornerShape(5.dp)
                Column(Modifier.fillMaxWidth().clip(sh).background(C.panel2).border(1.dp, C.border, sh).padding(horizontal = 10.dp, vertical = 9.dp)) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        T(buildAnnotatedString {
                            withStyle(sp(C.text, bold = true)) { append(k) }
                            append(" ")
                            withStyle(sp(C.muted)) { append("(${a.n}t · WR $wr%)") }
                        }, ts(11.5f, C.text, mono = true))
                        T("${Fmt.sgn(a.pnl)}${Fmt.f2(a.pnl)} $", ts(11.5f, C.pn(a.pnl >= 0), mono = true))
                    }
                    Box(Modifier.padding(top = 8.dp).fillMaxWidth().height(4.dp).clip(RoundedCornerShape(2.dp)).background(Color(0xFF1C2431))) {
                        Box(Modifier.fillMaxWidth(maxOf(3.0, kotlin.math.abs(a.pnl) / maxAbs * 100).toFloat() / 100f).fillMaxHeight().clip(RoundedCornerShape(2.dp)).background(C.pn(a.pnl >= 0)))
                    }
                }
            }
        }
    }
}

@Composable
fun StBadge(st: String) {
    val (bg, fg) = when {
        st == "ABIERTA" -> C.rgba(96, 165, 250, .15f) to C.blue
        st == "TRAILING" -> C.rgba(74, 222, 128, .13f) to C.green
        st == "STOP" -> C.rgba(248, 113, 113, .13f) to C.red
        st.contains("PEND") -> C.rgba(245, 176, 65, .13f) to C.amber
        else -> Color(0xFF1E2633) to C.muted
    }
    Box(Modifier.clip(RoundedCornerShape(3.dp)).background(bg).padding(horizontal = 7.dp, vertical = 3.dp)) {
        T(st, ts(11f, fg, mono = true, weight = FontWeight.Bold, ls = 0.04f, lh = 1.45f), maxLines = 1)
    }
}

@Composable
private fun OpItem(d: Desk, r: OpRow) {
    val uri = LocalUriHandler.current
    val cls = C.pn(r.net >= 0)
    Column(Modifier.fillMaxWidth().clickable { if (r.open) d.openPos(r.key) else d.openPos(r.key, "trade") }
        .drawBehind { drawRect(C.border, Offset(0f, size.height - 1.dp.toPx()), Size(size.width, 1.dp.toPx())) }
        .padding(horizontal = 2.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            val u = r.url?.takeIf { it.startsWith("https://") }
            Box(Modifier.weight(1f)) { T(if (r.star) "⭐ ${r.sym}" else r.sym, ts(16f, C.text, mono = true, weight = FontWeight.Bold), if (u != null) Modifier.clickable { uri.openUri(u) } else Modifier) }
            T("${Fmt.sgn(r.net)}${Fmt.f2(r.net)} $", ts(16f, cls, mono = true, weight = FontWeight.Bold), align = TextAlign.End)
        }
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            StBadge(r.status)
            T(Fmt.whenTxt(r.time, d.now()), ts(13f, C.muted, mono = true), Modifier.weight(1f))
            T("${Fmt.sgn(r.pct)}${Fmt.f1(r.pct)} %", ts(13f, cls, mono = true), align = TextAlign.End)
        }
        T(r.why, ts(12.5f, C.muted, mono = true))
    }
}

/** Las últimas 10 operaciones, sin filtros, y el botón que abre todas las ventas. */
@Composable
fun OpsCard(d: Desk, v: View) {
    val (rows, count) = d.lastOps(v)
    Card {
        T(titleWithLbl("Operaciones", count), titleStyle, Modifier.padding(bottom = 4.dp))
        if (rows.isEmpty()) T("Todavía no hay operaciones en esta cartera.", ts(11.5f, C.muted, mono = true), Modifier.padding(vertical = 7.dp))
        for (r in rows) OpItem(d, r)
        if (d.remote.objs("trades").isNotEmpty()) Btn("Ver más: todas las ventas ›", BtnKind.PLAIN, Modifier.fillMaxWidth().padding(top = 12.dp), size = 13f, minHeight = 44.dp) { d.salesFilter = "all"; d.salesOpen = true }
    }
}

/** Todas las ventas a pantalla completa, de la más reciente a la más antigua: todas, ganadas o perdidas. */
@Composable
fun SalesPage(d: Desk) {
    if (!d.salesOpen || d.remote == null) return
    @Suppress("UNUSED_VARIABLE") val rev = d.rev
    val all = d.sales()
    val (won, lost) = all.partition { it.net > 0 }
    val list = when (d.salesFilter) { "win" -> won; "loss" -> lost; else -> all }
    Column(Modifier.fillMaxSize().background(C.panel).noRipple { }.padding(start = 14.dp, end = 14.dp, top = 14.dp)) {
        Row(Modifier.fillMaxWidth().padding(bottom = 10.dp), verticalAlignment = Alignment.CenterVertically) {
            T("Ventas", ts(18f, C.text, weight = FontWeight.SemiBold), Modifier.weight(1f))
            Btn("✕", pad = PaddingValues(horizontal = 14.dp, vertical = 9.dp)) { d.salesOpen = false }
        }
        Seg(listOf("all" to "TODAS ${all.size}", "win" to "GANADAS ${won.size}", "loss" to "PERDIDAS ${lost.size}"), d.salesFilter, Modifier.fillMaxWidth(), size = 12f, pad = PaddingValues(horizontal = 4.dp, vertical = 11.dp), fill = true) { d.salesFilter = it }
        key(d.salesFilter) {
            androidx.compose.foundation.lazy.LazyColumn(Modifier.fillMaxSize().testTag("ventas"), contentPadding = PaddingValues(top = 12.dp, bottom = 40.dp)) {
                item {
                    if (list.isEmpty()) T(when { all.isEmpty() -> "Todavía no hay ventas en esta cartera."; d.salesFilter == "win" -> "Todavía no hay ventas ganadas."; else -> "Todavía no hay ventas perdidas." }, ts(12.5f, C.muted, mono = true))
                    else {
                        val net = list.sumOf { it.net }
                        T(buildAnnotatedString {
                            withStyle(sp(C.pn(net >= 0)).copy(fontWeight = FontWeight.Bold)) { append(Fmt.sUsd(net)) }
                            append(" en ${list.size} venta${if (list.size == 1) "" else "s"}")
                            if (d.salesFilter == "all") append(" · ${Fmt.f1(won.size * 100.0 / all.size)} % de acierto")
                        }, ts(13.5f, C.muted, mono = true))
                    }
                }
                items(list.size) { OpItem(d, list[it]) }
                val kept = d.remote.o("counters").n("closedTrades")
                if (kept > all.size) item { T("Aquí salen las ${all.size} ventas más recientes, de ${Fmt.f0(kept)}.", ts(11.5f, C.muted), Modifier.padding(top = 10.dp)) }
            }
        }
    }
}

// =============================================================== analítica y agentes
@Composable
fun CountersCard(d: Desk, v: View) {
    val s = d.remote!!; val c = d.cfg(); val k = s.o("counters")
    val rules = "Vol1h ≥ ${Fmt.f0(c.n("minVolume1hUsd") / 1000)}k · Liq ≥ ${Fmt.f0(c.n("minLiquidityUsd") / 1000)}k · Base ${Fmt.f0(c.n("allocPct") * 100)}% · SL -${Fmt.f0(c.n("stopLossPct") * 100)}% · Trail +${Fmt.f0(c.n("trailActivatePct") * 100)}%/-${Fmt.f0(c.n("trailRetracePct") * 100)}%"
    Card {
        Column(Modifier.padding(bottom = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            T("Contadores & Analítica Cuantitativa", ts(17f, C.text, weight = FontWeight.SemiBold))
            T(rules.uppercase(Fmt.ES), ts(10.5f, C.muted, mono = true, ls = 0.03f, lh = 1.5f))
        }
        Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.Top) {
            Donut(v.winRate, v.closed.isNotEmpty())
            val kv = { t: String, col: Color -> ts(18f, col, mono = true, weight = FontWeight.Bold) }
            val pf = v.profitFactor
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                val cells: List<@Composable (Modifier) -> Unit> = listOf(
                    { m -> Column(m) { Lbl("WIN RATE")
                        T(buildAnnotatedString { withStyle(sp(C.green)) { append("${v.wins}") }; append(" / "); withStyle(sp(C.red)) { append("${v.closed.size}") } }, kv("", C.text), Modifier.padding(top = 2.dp))
                        T("${v.closed.size} cerradas · ${s.objs("positions").size} abiertas".uppercase(Fmt.ES), lblStyle()) } },
                    { m -> Column(m) { Lbl("PARES ESCANEADOS"); T(Fmt.f0(k.n("scannedPairs")), kv("", C.text), Modifier.padding(top = 2.dp)) } },
                    { m -> Column(m) { Lbl("PASAN LOS FILTROS"); T(Fmt.f0(k.n("filteredPairs")), kv("", C.text), Modifier.padding(top = 2.dp)) } },
                    { m -> Column(m) { Lbl("PROFIT FACTOR"); T(if (pf == null) "–" else if (pf.isInfinite()) "∞" else Fmt.f2(pf), kv("", C.pn(pf != null && pf >= 1)), Modifier.padding(top = 2.dp)) } },
                    { m -> Column(m) { Lbl("EXPECTANCY / TRADE"); T(v.expectancy?.let { "${Fmt.sgn(it)}${Fmt.f2(it)} $" } ?: "–", kv("", C.pn((v.expectancy ?: 0.0) >= 0)), Modifier.padding(top = 2.dp)) } },
                    { m -> Column(m) { Lbl("MAX DRAWDOWN"); T("-${Fmt.f1(v.maxDd)} %", kv("", C.red), Modifier.padding(top = 2.dp)) } },
                    { m -> Column(m) { Lbl("COMISIONES + SLIP"); T("${Fmt.f2(v.costs)} $", kv("", C.red), Modifier.padding(top = 2.dp)) } }
                )
                cells.chunked(2).forEach { row ->
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                        row.forEach { it(Modifier.weight(1f)) }
                        if (row.size == 1) Spacer(Modifier.weight(1f))
                    }
                }
            }
        }
    }
}

@Composable
fun AgentsCard(d: Desk, v: View) {
    val s = d.remote!!; val k = s.o("counters")
    val byId = s.objs("agents").associateBy { it.s("id") ?: "" }
    val real = s.objs("trades").count { !it.b("fictional") }
    val buys = real + s.objs("positions").size; val sells = real
    val logs = d.mergedLogs()
    val storm = s.o("stormMode")
    val spec = mapOf(
        "SCOUT" to (Fmt.f0(k.n("scannedPairs")) to "pares escaneados"),
        "FILTER" to ("${Fmt.f0(k.n("filteredPairs"))} / ${Fmt.f0(max(0.0, k.n("scannedPairs") - k.n("filteredPairs")))}" to "pasan / descartados"),
        "ANALYST" to (Fmt.f0(byId["ANALYST"].n("count")) to "candidatos puntuados"),
        "EXECUTOR" to ("$buys / $sells" to "compras / ventas"),
        "RISK" to (Fmt.f0(byId["RISK"].n("count")) to "stops y trailings"),
        "LOGGER" to (Fmt.f0(s.a("logs").size) to "líneas auditadas"),
        "BOT7_STORM" to ((if (storm.b("active")) "TORMENTA" else "GUARDIA") to "suelo ${Fmt.f0(s.o("capital").n("protectionFloor"))} $ / tope ${Fmt.f0(s.o("capital").n("augmentedCapital"))} $")
    )
    Card {
        CardH(left = { T("Agentes", ts(17f, C.text, weight = FontWeight.SemiBold)) },
            right = { T("ÚLTIMA ACTIVIDAD ${logs.firstOrNull()?.let { Fmt.hhmmss(it.ms) } ?: "–"}", lblStyle()) })
        val w = (LocalConfiguration.current.screenWidthDp - 8 * 2 - 15 * 2).dp * 0.72f
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).height(IntrinsicSize.Max).padding(bottom = 6.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            for (id in AGENTS) {
                val a = byId[id]
                val last = logs.find { it.agent == id }
                val lastTxt = if (id == "BOT7_STORM") (storm.s("lastEvaluation") ?: a.s("summary") ?: "")
                              else last?.let { "${Fmt.hhmm(it.ms)} ${it.message}" } ?: (a.s("summary") ?: "")
                val name = if (id == "BOT7_STORM") "SENTINEL · BOT 7" else (a.s("name") ?: id)
                val sh = RoundedCornerShape(5.dp)
                Column(Modifier.width(w).fillMaxHeight().clip(sh).background(C.panel2).border(1.dp, if (id == "BOT7_STORM") C.rgba(245, 176, 65, .55f) else C.border, sh).padding(12.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                        Dot(C.agent(id), 6.dp); T(name, ts(12f, C.text, mono = true, weight = FontWeight.Bold), maxLines = 1)
                    }
                    T(spec[id]!!.first, ts(22f, C.text, mono = true, weight = FontWeight.Bold), Modifier.padding(top = 4.dp), maxLines = 1)
                    T(spec[id]!!.second, ts(12f, C.muted), Modifier.padding(bottom = 6.dp))
                    Box(Modifier.fillMaxWidth().height(1.dp).background(C.border))
                    T(lastTxt, ts(12f, Color(0xFFB7C2D3), mono = true), Modifier.padding(top = 6.dp), maxLines = 4, ellipsis = true)
                }
            }
        }
    }
}

// =============================================================== log de agentes
@Composable
fun LogCard(d: Desk, fullView: Boolean) {
    val q = d.logQuery.lowercase()
    val rows = d.mergedLogs().filter { (d.logAgent == "TODOS" || it.agent == d.logAgent) && (q.isEmpty() || "${it.agent} ${it.message}".lowercase().contains(q)) }.take(400)
    val screenH = LocalConfiguration.current.screenHeightDp
    Card {
        CardH(left = { T(titleWithLbl("Log de agentes", "AGENTS.LOG"), titleStyle) }, right = { T("${rows.size} LÍNEAS", lblStyle()) })
        Btn(if (fullView) "‹ Volver a la cartera" else "Ver el log entero", BtnKind.PLAIN, Modifier.fillMaxWidth().padding(bottom = 8.dp), size = 13f, minHeight = 44.dp) {
            d.view = if (fullView) "resumen" else "log"; d.bump()
        }
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(bottom = 4.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            for (id in listOf("TODOS") + AGENTS + listOf("LIVE", "PC")) {
                val on = d.logAgent == id
                val sh = RoundedCornerShape(3.dp)
                Box(Modifier.clip(sh).background(if (on) C.segOn else Color.Transparent).border(1.dp, C.border2, sh).clickable { d.logAgent = id }
                    .padding(horizontal = 10.dp, vertical = 6.dp)) {
                    T(if (id == "BOT7_STORM") "SENTINEL" else id, ts(12f, if (on) C.text else C.muted, mono = true, lh = 1.2f), maxLines = 1)
                }
            }
        }
        Spacer(Modifier.height(8.dp))
        val sh = RoundedCornerShape(4.dp)
        Box(Modifier.fillMaxWidth().clip(sh).background(Color(0xFF0C1119)).border(1.dp, C.border2, sh).padding(horizontal = 12.dp, vertical = 10.dp)) {
            BasicTextField(d.logQuery, { d.logQuery = it }, Modifier.fillMaxWidth().padding(end = 22.dp), singleLine = true,
                textStyle = ts(15f, C.text, mono = true, lh = 1.2f), cursorBrush = SolidColor(C.text),
                decorationBox = { inner ->
                    if (d.logQuery.isEmpty()) T("buscar (token, agente, stop, tormenta…)", ts(15f, C.muted, mono = true, lh = 1.2f), maxLines = 1, ellipsis = true)
                    inner()
                })
            if (d.logQuery.isNotEmpty()) T("✕", ts(12f, C.muted), Modifier.align(Alignment.CenterEnd).clickable { d.logQuery = "" })
        }
        val maxH = if (fullView) (screenH - 260).dp else (screenH * 0.65f).dp
        if (rows.isEmpty()) {
            T("Sin líneas para este filtro${if (d.logQuery.isNotEmpty()) " («${d.logQuery}»). Pulsa ✕ para verlo todo." else "."}", ts(11f, C.muted), Modifier.padding(top = 8.dp).heightIn(min = 200.dp))
        } else {
            LazyColumn(Modifier.padding(top = 8.dp).fillMaxWidth().heightIn(min = 200.dp, max = maxH).padding(end = 4.dp)) {
                items(rows) { l ->
                    val label = if (l.agent == "BOT7_STORM") "SENTINEL" else l.agent
                    val warn = l.level == "ERROR" || l.level == "WARN"
                    T(buildAnnotatedString {
                        withStyle(sp(C.muted)) { append(if (l.ms != 0L) Fmt.hhmmss(l.ms) else "Invalid Date") }
                        append(" ")
                        withStyle(sp(C.agent(l.agent), bold = true)) { append("[$label]") }
                        append(" ")
                        withStyle(sp(if (warn) Color(0xFFE9C27A) else Color(0xFFC8D1DE))) { append(l.message) }
                    }, ts(13f, Color(0xFFC8D1DE), mono = true, lh = 1.45f), Modifier.fillMaxWidth().drawBehind {
                        drawRect(Color(0xFF161D28), Offset(0f, size.height - 1.dp.toPx()), Size(size.width, 1.dp.toPx()))
                    }.padding(vertical = 8.dp))
                }
            }
        }
    }
}

// =============================================================== Bot 7, controles y motor
@Composable
fun SentinelCard(d: Desk, v: View) {
    val s = d.remote!!; val st = s.o("stormMode"); val c = d.cfg()
    val floor = s.o("capital").n("protectionFloor"); val aug = s.o("capital").n("augmentedCapital")
    val active = st.b("active")
    val nExit = st.n("exitTrades")
    val w = st.o("window")
    val exitRule = if (nExit > 0) "hasta que las últimas ${Fmt.f0(nExit)} compras ficticias vendidas sumen en positivo"
                   else "hasta lograr ≥ ${Fmt.f0(c.n("stormExitWinRate") * 100)} % de acierto en ${Fmt.f0(st.n("windowSize"))} operaciones ficticias"
    val desc = if (active) "Compras reales bloqueadas: el saldo perforó el suelo de ${Fmt.f2(floor)} $. Bot 7 opera en sombra $exitRule. ${st.s("lastEvaluation") ?: ""}"
               else "Cortafuegos armado: si el saldo cae por debajo de ${Fmt.f2(floor)} $ (−${Fmt.f0(c.n("drawdownLimitPct") * 100)} % del capital de trabajo ${Fmt.f2(aug)} $) se bloquean las compras y Bot 7 opera en sombra $exitRule."
    val margin = v.balance - floor
    Card(borderColor = if (active) C.rgba(248, 113, 113, .5f) else C.border) {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Column {
                T(buildAnnotatedString {
                    withStyle(sp(if (active) C.red else C.green)) { append("● ") }
                    withStyle(sp(C.amber, bold = true)) { append("BOT 7 · SENTINEL") }
                    withStyle(sp(C.muted)) { append(" · MODO TORMENTA · ") }
                    withStyle(sp(C.muted)) { append("ESTADO:") }
                    append(" ")
                    append(if (active) "TORMENTA ACTIVA" else "VIGILANCIA PREVENTIVA")
                }, ts(12.5f, C.text, mono = true, lh = 1.5f))
                T(desc, ts(14f, C.text, lh = 1.5f), Modifier.padding(top = 6.dp))
                if (d.pcLive() && d.store.token.isNotEmpty() && active && d.deskMode == "main") {
                    var ask by remember { mutableStateOf(false) }
                    Btn("☀ Salir de tormenta", BtnKind.GREEN, Modifier.padding(top = 8.dp), enabled = !d.pc.busy) { ask = true }
                    if (ask) ConfirmDialog("¿Salir del modo tormenta ahora? El bot volverá a comprar (simulado) y el nuevo suelo será un 10 % por debajo del saldo actual.",
                        onYes = { ask = false; d.pcControl("storm-exit") }, onNo = { ask = false })
                }
            }
            val tile: @Composable (Modifier, String, String, Color) -> Unit = { m, l, value, col ->
                val sh = RoundedCornerShape(5.dp)
                Column(m.clip(sh).background(C.panel2).border(1.dp, C.border, sh).padding(horizontal = 10.dp, vertical = 8.dp)) {
                    T(l, lblStyle()); T(value, ts(16f, col, mono = true, weight = FontWeight.Bold), Modifier.padding(top = 2.dp))
                }
            }
            Grid2(gap = 6.dp, rowGap = 6.dp, items = listOf(
                { m -> tile(m, "OPS SOMBRA", if (nExit > 0) "${Fmt.f0(w.n("count"))} / ${Fmt.f0(nExit)}" else "${Fmt.f0(st.n("fictionalCount"))} / ${Fmt.f0(st.n("windowSize"))}", C.text) },
                { m -> tile(m, if (nExit > 0) "BALANCE SOMBRA" else "WIN RATE SOMBRA", if (nExit > 0) "${Fmt.sgn(w.n("pnl"))}${Fmt.f2(w.n("pnl"))} $" else "${Fmt.f1(st.n("fictionalWinRate"))} %", C.text) },
                { m -> tile(m, "MARGEN HASTA SUELO", "${Fmt.sgn(margin)}${Fmt.f2(margin)} $", C.pn(margin >= 0)) }
            ))
        }
    }
}

@Composable
fun FeedBar(d: Desk) {
    val c = d.cfg()
    val on = d.pcLive(); val info = d.pc.info
    val paused = on && info.b("paused")
    val worker = if (on) "EN ${info.s("host")} · ${Fmt.f0(info.n("fastSeconds"))} S / ${Math.round(info.n("scanSeconds") / 60)} MIN${if (paused) " · APAGADO" else ""}" else "CADA 30 MIN"
    Card(pad = PaddingValues(14.dp)) {
        T(buildAnnotatedString {
            append("FEED "); withStyle(sp(C.amber, bold = true)) { append("DEXSCREENER") }; append(" "); withStyle(sp(C.muted, bold = true)) { append("EN VIVO") }
            withStyle(sp(C.muted)) { append("  ·  ") }; append("WORKER "); withStyle(sp(C.muted, bold = true)) { append(worker) }
            withStyle(sp(C.muted)) { append("  ·  ") }; append("SIZING "); withStyle(sp(C.blue, bold = true)) { append("${Fmt.f0(c.n("allocPct") * 100)}%") }
            withStyle(sp(C.muted)) { append("  ·  ") }; append("POLL "); withStyle(sp(C.muted, bold = true)) { append(if (on) "${PC_POLL_MS / 1000}s" else "${POLL_MS / 1000}s") }
            withStyle(sp(C.muted)) { append("  ·  ") }; append("MÁX "); withStyle(sp(C.muted, bold = true)) { append(Fmt.f0(c.n("maxOpenPositions"))) }; append(" POSICIONES")
        }, ts(12.5f, C.muted, ls = 0.02f, lh = 1.6f))
        Spacer(Modifier.height(10.dp))
        val btns = ArrayList<@Composable (Modifier) -> Unit>()
        btns.add { m -> Btn(if (d.paused) "▶ Reanudar auto-refresco" else "❚❚ Pausar auto-refresco", if (d.paused) BtnKind.AMBER else BtnKind.GREEN, m, size = 13f, minHeight = 44.dp) { d.setPausedTo(!d.paused) } }
        btns.add { m -> Btn("⚡ Actualizar ahora", BtnKind.AMBER, m, size = 13f, minHeight = 44.dp) { d.toast("Actualizando…"); d.refreshNow() } }
        if (!on) btns.add { m -> Btn("▶ Ejecutar 1 ciclo", BtnKind.PLAIN, m, size = 13f, minHeight = 44.dp) { d.launchWorker() } }
        if (on && d.deskMode == "main") btns.add { m -> Btn(if (paused) "Encender bot" else "Apagar bot", if (paused) BtnKind.GREEN else BtnKind.AMBER, m, size = 13f, minHeight = 44.dp, enabled = !d.pc.busy, icon = { c -> PowerIcon(c) }) { d.pcControl(if (paused) "resume" else "pause") } }
        if (on && !paused && d.deskMode == "main") btns.add { m -> Btn("Buscar ahora", BtnKind.PLAIN, m, size = 13f, minHeight = 44.dp, enabled = !d.pc.busy, icon = { c -> RefreshIcon(c) }) { d.pcControl("scan-now") } }
        Grid2(items = btns)
    }
}

@Composable
fun EngineBar(d: Desk) {
    val e = engineInfo(d)
    val sh = RoundedCornerShape(12.dp)
    Column(Modifier.fillMaxWidth().clip(sh).background(C.panel).cssGradient(90f, C.rgba(245, 176, 65, .06f), .6f).border(1.dp, C.rgba(245, 176, 65, .55f), sh).padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)) {
        T(buildAnnotatedString {
            withStyle(sp(C.amber, bold = true)) { append("MOTOR DE AUTO-REFRESCO") }
        }, ts(12.5f, C.amber, mono = true, lh = 1.5f), Modifier.padding(start = 15.dp).drawBehind {
            drawCircle(e.dot, 3.5.dp.toPx(), Offset(-11.5.dp.toPx(), size.height / 2))
        })
        T(e.status, ts(12.5f, C.muted, mono = true, lh = 1.5f))
        val stat: @Composable (Modifier, String, String, Color) -> Unit = { m, l, v, col ->
            T(buildAnnotatedString { append("$l: "); withStyle(sp(col).copy(fontWeight = FontWeight.SemiBold)) { append(v) } }, ts(12.5f, C.muted, mono = true, lh = 1.5f), m)
        }
        Grid2(gap = 12.dp, rowGap = 6.dp, items = listOf(
            { m -> stat(m, "LATENCIA", e.latency, C.green) },
            { m -> stat(m, "SINCRONIZACIONES", e.syncs, C.green) },
            { m -> stat(m, "PRECIOS EN VIVO", e.prices, C.green) },
            { m -> stat(m, "REINTENTOS", e.retries, if (e.warnBar) C.amber else C.green) },
            { m -> stat(m, "PRÓXIMO CICLO WORKER", e.next, C.green) }
        ))
    }
}

@Composable
fun Foot(d: Desk) {
    val r = d.remote
    val data = if (r != null) "worker v${r.o("meta").s("version")} · run #${r.o("workerTelemetry").s("githubRunNumber") ?: "–"} · ${r.o("meta").s("updatedAt")}" else "–"
    T("App Android v${BuildInfo.version} · socios · datos: state/latest.json (worker) + precios DexScreener en vivo · $data", ts(11f, C.muted, mono = true, lh = 1.5f),
        Modifier.padding(start = 2.dp, end = 2.dp, top = 4.dp, bottom = 4.dp))
    // La app se actualiza sola; esto fuerza la consulta ahora mismo.
    val ctx = androidx.compose.ui.platform.LocalContext.current
    val scope = rememberCoroutineScope()
    T("⟳ Buscar actualización", ts(12f, C.green, mono = true),
        Modifier.clickable { scope.launch { d.toast("Buscando actualización…"); d.toast(Updater.check(ctx, force = true)) } }
            .padding(start = 2.dp, end = 2.dp, top = 4.dp, bottom = 12.dp))
}

object BuildInfo { var version = "1.0" }


// =============================================================== qué hace cada cartera
/** Explicación de la cartera que se mira y su comparación; la cabecera (DeskBar) la enseña plegada. */
@Composable
fun MesaNote(d: Desk) {
    if (d.blofinMode()) { BlofinNote(d); return }
    if (d.scalpMode()) { ScalpingNote(d); return }
    if (d.invMode()) { InversionesNote(d); return }
    if (d.waitMode()) { WaitNote(d); return }
    if (d.ferMode()) { FerNote(d); return }
    if (d.bigMode()) { BigNote(d); return }
    val sim = d.simMode()
    val cap = d.simCapital()
    T(buildAnnotatedString {
        if (sim) {
            withStyle(sp(C.amber, bold = true)) { append("Simulación con ${Fmt.f0(cap)} $") }
            append(" · mismo motor, mismas reglas y mismos porcentajes que la de verdad, pero puede usar los ${Fmt.f0(cap)} $. Copia lo que hagas en «Con ${Fmt.f0(d.mainCap)} $».")
        } else {
            withStyle(sp(C.text, bold = true)) { append("Bot de verdad") }
            append(" (el que corre en el PC).")
        }
    }, ts(13f, C.muted, lh = 1.45f))
    val c = d.compare
    val p = c.o("principal"); val s = c.o("sombra")
    if (p != null && s != null) {
        val since = c.t("since")?.let { java.text.SimpleDateFormat("dd/MM HH:mm", java.util.Locale("es", "ES")).format(java.util.Date(it)) } ?: ""
        val pct: (JsonObject) -> String = { o -> if (o.has("pct")) "${Fmt.sgn(o.n("pct"))}${Fmt.f2(o.n("pct"))} %" else "–" }
        val diff = s.n("pnl") - p.n("pnl")
        T(buildAnnotatedString {
            withStyle(sp(C.muted)) { append("DESDE $since\n") }
            append("CON ${Fmt.f0(d.mainCap)}: "); withStyle(sp(C.pn(p.n("pnl") >= 0), bold = true)) { append("${Fmt.sgn(p.n("pnl"))}${Fmt.f2(p.n("pnl"))} $") }; append(" (${pct(p)})\n")
            append("CON ${Fmt.f0(c.n("capital"))}: "); withStyle(sp(C.pn(s.n("pnl") >= 0), bold = true)) { append("${Fmt.sgn(s.n("pnl"))}${Fmt.f2(s.n("pnl"))} $") }; append(" (${pct(s)})\n")
            append("DIFERENCIA: "); withStyle(sp(C.pn(diff >= 0), bold = true)) { append("${Fmt.sgn(diff)}${Fmt.f2(diff)} $") }
        }, ts(12.5f, C.text, mono = true, lh = 1.6f))
    }
}

/** Qué es la mesa Fer, cómo va frente a la principal y su botón de encender (mismos textos que la web). */
@Composable
fun FerNote(d: Desk) {
    val f = d.fer
    T(buildAnnotatedString {
        withStyle(sp(C.amber, bold = true)) { append("Mesa Fer · simulación") }
        append(" · memecoins con nuestra regla más estricta y lo mejor del documento de Fernando: pide vendedores distintos para no caer en monedas de las que no se puede salir, no repite un nombre con el que ya perdió y cobra comisiones más reales. Tiene su propio saldo.")
    }, ts(13f, C.muted, lh = 1.45f))
    val stop = if (f.n("reviewTrades") > 0) " A las ${Fmt.f0(f.n("reviewTrades"))} ventas, si pierde de media, se apaga sola." else ""
    T("Ninguna de las dos reglas ha demostrado ganar con el histórico: es una prueba.$stop", ts(13f, C.muted, lh = 1.45f))
    if (f == null) return
    val paused = f.b("paused")
    val mine = f.o("compare").o("fer"); val main = f.o("compare").o("principal")
    if (mine != null && main != null) T(buildAnnotatedString {
        f.t("since")?.let { withStyle(sp(C.muted)) { append("DESDE ${java.text.SimpleDateFormat("dd/MM HH:mm", java.util.Locale("es", "ES")).format(java.util.Date(it))}\n") } }
        for ((name, x) in listOf("FER" to mine, "PRINCIPAL" to main)) {
            append("$name: "); withStyle(sp(C.pn(x.n("pnl") >= 0), bold = true)) { append(Fmt.sUsd(x.n("pnl"))) }
            append(" (${if (x.has("pct")) Fmt.sPct(x.n("pct")) else "–"}) · ${if (x.n("closed") == 1.0) "1 venta" else "${Fmt.f0(x.n("closed"))} ventas"}")
            if (x.has("meanPct")) append(", media ${Fmt.sPct(x.n("meanPct"))}")
            append("\n")
        }
        withStyle(sp(if (paused) C.amber else C.green, bold = true)) { append(if (!paused) "EN MARCHA" else if (f.has("reviewedAt")) "APAGADA POR EL FRENO DE LAS 30 VENTAS" else "APAGADA") }
    }, ts(12.5f, C.text, mono = true, lh = 1.6f))
    if (d.canTrade()) Btn(if (d.bigBusy) "…" else if (paused) "Encender la mesa Fer" else "Apagar la mesa Fer", if (paused) BtnKind.GREEN else BtnKind.AMBER,
        Modifier.fillMaxWidth(), size = 13f, minHeight = 44.dp, enabled = !d.bigBusy, icon = { c -> PowerIcon(c) }) { d.toggleBig() }
}

/** Qué hace la simulación de memecoins grandes, cómo va y su botón de encender (mismos textos que la web). */
@Composable
fun BigNote(d: Desk) {
    val big = d.big
    T(buildAnnotatedString {
        withStyle(sp(C.amber, bold = true)) { append("Memecoins grandes · simulación con ${Fmt.f0(d.simCapital())} $") }
        append(" · solo monedas conocidas (BONK, WIF, TRUMP, PENGU…). Compra cuando una cae un 8 % o más en 1 h y el SOL no sube en 24 h. Vende con stop del −20 %, trailing desde +30 % (−5 %) o a las 72 h. Tiene su propio saldo y no copia a la otra.")
    }, ts(13f, C.muted, lh = 1.45f))
    T("En el histórico: +2 % de media por compra en los últimos 6 meses, pero con tan pocas compras (62) que puede ser suerte.", ts(13f, C.muted, lh = 1.45f))
    if (big == null) return
    val paused = big.b("paused")
    val since = big.t("since")
    if (since == null) T("PREPARADA, SIN ENCENDER", ts(12.5f, C.amber, mono = true, weight = FontWeight.Bold))
    else {
        val pnl = big.n("total") - big.n("capital")
        T(buildAnnotatedString {
            withStyle(sp(C.muted)) { append("DESDE ${java.text.SimpleDateFormat("dd/MM HH:mm", java.util.Locale("es", "ES")).format(java.util.Date(since))}\n") }
            withStyle(sp(C.pn(pnl >= 0), bold = true)) { append("${Fmt.sgn(pnl)}${Fmt.f2(pnl)} $") }
            if (big.n("capital") > 0) append(" (${Fmt.sgn(pnl)}${Fmt.f2(pnl / big.n("capital") * 100)} %)")
            append(" · ${Fmt.f0(big.n("open"))} abiertas · ${Fmt.f0(big.n("closed"))} cerradas\n")
            withStyle(sp(if (paused) C.amber else C.green, bold = true)) { append(if (paused) "APAGADA" else "EN MARCHA") }
        }, ts(12.5f, C.text, mono = true, lh = 1.6f))
    }
    if (d.canTrade()) Btn(if (d.bigBusy) "…" else if (paused) "Encender memecoins grandes" else "Apagar memecoins grandes", if (paused) BtnKind.GREEN else BtnKind.AMBER,
        Modifier.fillMaxWidth(), size = 13f, minHeight = 44.dp, enabled = !d.bigBusy, icon = { c -> PowerIcon(c) }) { d.toggleBig() }
}
