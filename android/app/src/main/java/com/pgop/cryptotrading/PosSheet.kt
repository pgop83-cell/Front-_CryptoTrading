package com.pgop.cryptotrading

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.JsonObject

/** Ficha de una operación: hoja inferior como la web en el móvil (≤640 px). */
@Composable
fun PosSheet(d: Desk) {
    val id = d.pm.id ?: return
    @Suppress("UNUSED_VARIABLE") val rev = d.rev
    @Suppress("UNUSED_VARIABLE") val tick = d.nowTick
    if (d.pm.kind != "trade") { PosPage(d, id); return }
    val maxH = (LocalConfiguration.current.screenHeightDp * 0.92f).dp
    Scrim({ d.closePos() }) {
        val sh = RoundedCornerShape(topStart = 12.dp, topEnd = 12.dp)
        Column(Modifier.align(Alignment.BottomCenter).fillMaxWidth().heightIn(max = maxH).clip(sh).background(C.panel).border(1.dp, C.border2, sh)
            .noRipple { }.verticalScroll(rememberScrollState()).padding(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 16.dp)) {
            TradeBody(d, id)
        }
    }
}

/** Una posición abierta a pantalla completa: gráfico de 24 h, tendencias, detalle y estado. */
@Composable
private fun PosPage(d: Desk, id: String) {
    // key: al pasar de una posición a otra se empieza arriba del todo.
    key(id) {
        Column(Modifier.fillMaxSize().background(C.panel).noRipple { }.verticalScroll(rememberScrollState()).padding(start = 14.dp, end = 14.dp, top = 14.dp, bottom = 40.dp)) {
            if (d.pm.kind == "blofin") BlofinPosBody(d, id) else PosBody(d, id)
        }
    }
}

/** Casillas de tendencia: las líneas de progresión (con su color) y las demás. flat: % por debajo del cual es lateral. */
@Composable
private fun Trends(prog: List<Prog>, list: List<Trend>, flat: Double, colors: Boolean) {
    val cells = prog.map { Trend(if (it.min == 60) "1 HORA" else "${it.min} MIN", it.pct) to (if (colors) progColor(it.min) else null) } + list.map { it to null }
    Column(Modifier.padding(vertical = 4.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        for (row in cells.chunked(3)) Row(Modifier.height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            for ((t, color) in row) {
                val sh = RoundedCornerShape(6.dp); val p = t.pct
                val (txt, col) = when { p == null -> "–" to C.muted; p > flat -> "▲ SUBE" to C.green; p < -flat -> "▼ BAJA" to C.red; else -> "▶ LATERAL" to C.muted }
                Column(Modifier.weight(1f).fillMaxHeight().clip(sh).background(C.panel2).border(1.dp, C.border, sh).padding(horizontal = 8.dp, vertical = 6.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                        if (color != null) Box(Modifier.size(12.dp, 3.dp).background(color, RoundedCornerShape(2.dp)))
                        Lbl(t.label)
                    }
                    T(txt, ts(13f, col, mono = true, weight = FontWeight.Bold), maxLines = 1)
                    T(if (p == null) "sin datos" else "${Fmt.sgn(p)}${Fmt.f1(p)} %", ts(12f, col, mono = true))
                }
            }
        }
    }
}

@Composable
private fun ZoomBar(d: Desk, buyT: Long?) {
    val z = d.pm.zoom
    val pad = PaddingValues(horizontal = 13.dp, vertical = 8.dp)
    Row(Modifier.fillMaxWidth().padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Btn("+", size = 13f, pad = pad) { z.zoom(0.6, 1.0) }
        Btn("−", size = 13f, pad = pad) { z.zoom(1 / 0.6, 1.0) }
        Btn("TODO", if (z.all) BtnKind.GREEN else BtnKind.PLAIN, pad = pad) { z.showAll() }
        if (buyT != null) Btn("COMPRA", pad = pad) { z.goTo(buyT) }
        Btn("INICIO", pad = pad) { z.reset() }
    }
    Row(Modifier.fillMaxWidth().padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
        Btn("NIVELES", if (z.levels) BtnKind.GREEN else BtnKind.PLAIN, pad = pad) { z.levels = !z.levels }
        Btn("10·30·60 MIN", if (z.prog) BtnKind.GREEN else BtnKind.PLAIN, pad = pad) { z.prog = !z.prog; if (z.prog) z.trend = false }
        if (buyT != null) Btn("MEDIAS", if (z.trend) BtnKind.GREEN else BtnKind.PLAIN, pad = pad) { z.trend = !z.trend; if (z.trend) z.prog = false }
    }
    if (buyT != null && z.trend) {
        Row(Modifier.fillMaxWidth().padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
            for ((c, s) in listOf(C.cyan to "media 9", C.purple to "21", C.amber to "recta")) { Box(Modifier.size(12.dp, 2.dp).background(c)); T(s, ts(10.5f, C.muted), maxLines = 1) }
        }
    }
}

/** Gráfico de la pantalla de una posición: velas de mercado de 24 h más lo que sabe la app. */
@Composable
private fun PageChart(d: Desk, src: Src, entry0: Double, t0: Long, price: Double, local: List<Candle>, flat: Double, source: String, lines: (Double) -> List<HLine>, marks: List<Mark>) {
    // Se leen aquí: Compose se salta esta función si sus parámetros no cambian y la ficha se quedaría parada.
    @Suppress("UNUSED_VARIABLE") val rev = d.rev
    @Suppress("UNUSED_VARIABLE") val tick = d.nowTick
    val now = d.srvNow()
    val from = if (src.kind == "gt") minOf(now - Velas.DAY, t0 - 3600_000L) else now - Velas.DAY
    val mk = d.velas.get(src, d.pm.tf, from)
    val ks = Velas.build(mk.rows, local, d.pm.tf, from, now)
    val entry = if (entry0 > 0) entry0 else (ks.find { it.t + d.pm.tf * 60000L > t0 } ?: ks.firstOrNull())?.o ?: 0.0
    val prog = Velas.progress(Velas.closes(mk.rows, Velas.baseOf(d.pm.tf), local, now, price), now)
    Trends(prog, Velas.trends(ks, price, now).drop(1) + Trend("DESDE LA COMPRA", if (entry > 0 && price > 0) (price / entry - 1) * 100 else null), flat, d.pm.zoom.prog)
    TfSeg(d, page = true)
    val def = (ks.count { it.t >= t0 } * 1.25).toInt().coerceIn(60, 75)
    ChartBox { Column { CandleChart(ks, entry, lines(entry), listOf(VLine(t0, "pm-buy", "compra ${Fmt.hhmm(t0)}")), marks = marks, tf = d.pm.tf, z = d.pm.zoom,
        height = (LocalConfiguration.current.screenHeightDp * 0.4f).coerceIn(240f, 420f), def = def, trend = d.pm.zoom.trend, now = price, buyT = t0, mini = true, prog = prog) } }
    ZoomBar(d, t0)
    T(when (mk.state) {
        "ok" -> "Velas de las últimas 24 horas: $source."
        "error" -> "$source no responde ahora mismo: se ve lo guardado por el bot. Se reintenta solo."
        else -> "Pidiendo las velas de las últimas 24 horas a $source…"
    }, ts(11f, C.muted, mono = true), Modifier.padding(top = 6.dp, bottom = 10.dp))
}

/** Una moneda de la mesa BloFin: contado y corto a la vez, así que manda la financiación. */
@Composable
private fun BlofinPosBody(d: Desk, id: String) {
    // Se leen aquí: Compose se salta esta función si sus parámetros no cambian y la ficha se quedaría parada.
    @Suppress("UNUSED_VARIABLE") val rev = d.rev
    @Suppress("UNUSED_VARIABLE") val tick = d.nowTick
    val s = d.blofin
    val p = s.objs("positions").find { it.s("id") == id }
    if (s == null || p == null) {
        Header(d, "··", "–") {}
        T("Esta posición ya no está abierta.", ts(12f, C.muted, mono = true))
        return
    }
    val coin = p.s("coin") ?: "?"
    val t0 = p.t("openedAt") ?: 0L
    val pnl = p.n("pnl"); val cap = p.n("capital"); val price = p.n("markPrice")
    Header(d, coin, "$coin · contado + corto") { Tag("BLOFIN") }
    Row(Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 6.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.Bottom) {
        Column { Lbl("VALE AHORA"); T(Fmt.usd(p.n("equity")), ts(36f, C.text, mono = true, weight = FontWeight.Bold, ls = -0.01f)) }
        T("${Fmt.sUsd(pnl)} · ${Fmt.sPct(if (cap > 0) pnl / cap * 100 else 0.0)}", ts(16f, C.pn(pnl >= 0), mono = true, weight = FontWeight.Bold))
    }
    val evs = s.objs("events").filter { it.s("coin") == coin && (it.t("time") ?: 0L) >= t0 - 1000 }
    val entry = evs.find { it.s("type") == "abrir" }.n("price")
    val liq = p.n("liqPrice")
    val now = d.srvNow()
    PageChart(d, Src("blofin", p.s("instId") ?: "$coin-USDT"), entry, t0, price, listOf(Candle(now / 60000, now, price, price, price, price)), 0.3, "BloFin", { e ->
        listOf(HLine(0.0, "pm-entry", "entrada ${Fmt.f2(e)}")) + (if (liq > 0 && e > 0) listOf(HLine((liq / e - 1) * 100, "pm-stop", "liquidación del corto ${Fmt.f2(liq)}")) else emptyList())
    }, evs.filter { it.s("type") == "rebalanceo" }.map { Mark(it.t("time") ?: 0L, it.n("price")) })
    val f4 = { v: Double -> "${Fmt.sgn(v)}${Fmt.num(v, 4, 4)}" }
    Facts(listOf(
        "Compra" to "${Fmt.shortDay(t0)} ${Fmt.hhmmss(t0)} · hace ${Fmt.ago(now - t0)}",
        "Capital puesto" to Fmt.usd(cap),
        "Precio entrada" to (if (entry > 0) Fmt.usd(entry) else "–"),
        "Precio ahora" to Fmt.usd(price),
        "Comprado al contado" to "${Fmt.num(p.n("qty"), 0, 6)} $coin · ${Fmt.usd(p.n("spotValue"))}",
        "Vendido en futuros" to Fmt.usd(p.n("shortValue")),
        "Margen del corto" to "${Fmt.usd(p.n("margin"))}${if (p.has("effLeverage")) " · ${Fmt.f2(p.n("effLeverage"))}x" else ""}",
        "Liquidación del corto" to (if (liq > 0 && price > 0) "si sube a ${Fmt.usd(liq)} (${Fmt.sgn(liq / price - 1)}${Fmt.f1((liq / price - 1) * 100)} %)" else "–"),
        "Financiación" to (if (p.has("fundingRate")) "${f4(p.n("fundingRate") * 100)} % cada 8 h (${Fmt.sgn(p.n("fundingAprPct"))}${Fmt.f1(p.n("fundingAprPct"))} % al año)" else "–"),
        "Próximo cobro" to (p.t("nextFundingTime")?.let { "${Fmt.hhmm(it)} · estimado ${f4(p.n("nextPaymentEst"))} $" } ?: "–"),
        "Cobrado hasta ahora" to "${f4(p.n("fundingCollected"))} $ en ${Fmt.f0(p.n("payments"))} cobros",
        "Rebalanceos" to Fmt.f0(p.n("rebalances")),
        "Comisiones" to "${f4(-p.n("fees"))} $"
    ), null)
    T("Que $coin suba o baje casi no cambia el resultado: lo que gana el contado lo pierde el corto. La ganancia sale de la financiación. La mesa es automática y no tiene botones.", ts(11f, C.muted), Modifier.padding(top = 11.dp))
    if (evs.isNotEmpty()) T("Movimientos", ts(13f, C.text, weight = FontWeight.Bold), Modifier.padding(top = 14.dp, bottom = 4.dp))
    for (e in evs.take(12)) T("${e.t("time")?.let { "${Fmt.shortDay(it)} ${Fmt.hhmm(it)}" } ?: "–"} · ${(e.s("type") ?: "").uppercase(Fmt.ES)} · ${e.s("detail") ?: ""}", ts(11.5f, C.muted, mono = true), Modifier.padding(vertical = 4.dp))
}

@Composable
private fun Header(d: Desk, sym: String, title: String, tag: @Composable () -> Unit) {
    Row(Modifier.fillMaxWidth().padding(bottom = 10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        TokenIcon(sym, 30.dp, 11f, ring = false)
        T(title, ts(16f, C.text, weight = FontWeight.SemiBold), maxLines = 1, ellipsis = true)
        tag()
        Spacer(Modifier.weight(1f))
        Btn("✕", pad = PaddingValues(horizontal = 10.dp, vertical = 5.dp)) { d.closePos() }
    }
}

@Composable
private fun TfSeg(d: Desk, page: Boolean = false) {
    Row(Modifier.fillMaxWidth().padding(top = 4.dp, bottom = 6.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
        Lbl("VELAS DE")
        Seg(listOf("1" to "1 MIN", "5" to "5 MIN", "10" to "10 MIN") + (if (page) listOf("15" to "15 MIN") else emptyList()), d.pm.tf.toString(), size = 12f, pad = PaddingValues(horizontal = if (page) 9.dp else 12.dp, vertical = 7.dp)) { d.pm.tf = it.toInt() }
    }
}

@Composable
private fun ChartBox(content: @Composable () -> Unit) {
    val sh = RoundedCornerShape(6.dp)
    Box(Modifier.fillMaxWidth().clip(sh).background(C.panel2).border(1.dp, C.border, sh).padding(4.dp)) { content() }
}

@Composable
private fun Facts(rows: List<Pair<String, String>>, url: String?) {
    val uri = LocalUriHandler.current
    val dash = PathEffect.dashPathEffect(floatArrayOf(3f, 3f))
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        val line = Modifier.fillMaxWidth().drawBehind { drawLine(C.border, Offset(0f, size.height - .5f), Offset(size.width, size.height - .5f), density, pathEffect = dash) }.padding(vertical = 3.dp)
        for ((k, v) in rows) Row(line, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            T(k, ts(12f, C.muted, mono = true))
            T(v, ts(12f, C.text, mono = true), Modifier.weight(1f), align = TextAlign.End)
        }
        if (url != null) Row(line, horizontalArrangement = Arrangement.SpaceBetween) {
            T("Gráfico", ts(12f, C.muted, mono = true))
            T("Ver en DexScreener ↗", ts(12f, C.text, mono = true), Modifier.clickable { uri.openUri(url) })
        }
    }
}

@Composable
private fun PosBody(d: Desk, id: String) {
    // Se leen aquí: Compose se salta esta función si sus parámetros no cambian y la ficha se quedaría parada.
    @Suppress("UNUSED_VARIABLE") val rev = d.rev
    @Suppress("UNUSED_VARIABLE") val tick = d.nowTick
    val v = d.lastView ?: return
    val p = (v.pos + v.fpos).find { it.id == id }
    if (p == null) {
        // Se ha vendido con la ficha abierta: se pasa a la ficha de la venta (la última, si fue por partes).
        val trade = (d.remote.objs("trades") + d.remote.objs("fictionalTradesLog")).filter { (it.s("id") ?: "").startsWith(id) }.maxByOrNull { it.t("time") ?: 0L }?.s("id")
        if (trade != null) LaunchedEffect(trade) { d.openPos(trade, "trade") }
        Header(d, "··", "–") {}
        val sold = d.remote.objs("trades").any { (it.s("id") ?: "").startsWith(id) }
        T("Esta operación ya no está abierta${if (sold) ": se ha vendido (la tienes en Operaciones)." else "."}", ts(12f, C.muted, mono = true))
        return
    }
    val r = d.posRules(p.p)
    val sym = p.symbol
    val up = p.pnl >= 0
    Header(d, sym, starred(p.pair ?: sym, p.p)) {
        if (p.fictional) Tag("SOMBRA · BOT 7") else if (p.status.contains("PEND")) Tag(p.status, "warn") else if (p.trailing) Tag("TRAILING", "trail") else Tag("ABIERTA")
    }
    Row(Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 6.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.Bottom) {
        Column { Lbl("VALE AHORA"); T(Fmt.usd(p.value), ts(40f, C.text, mono = true, weight = FontWeight.Bold, ls = -0.01f)) }
        T("${Fmt.sUsd(p.pnl)} · ${Fmt.sgn(p.pct)}${Fmt.f1(p.pct)} %", ts(17f, C.pn(up), mono = true, weight = FontWeight.Bold))
    }
    val entry = p.entry
    val t0 = p.p.t("openedAt") ?: p.p.n("openedAtMs").toLong()
    val k = (p.p.s("pairAddress") ?: p.id).lowercase()
    val extra = (d.priceHist[k] ?: emptyList()).filter { it.t >= t0 }.toMutableList()
    if (p.livePrice != 0.0) extra.add(Px(d.srvNow(), p.livePrice))
    val samples = p.p.o("path").a("samples").map { e -> e.a().map { it.n() } }
    val ticks = p.p.a("ticks").map { e -> e.a().map { it.n() } }
    if (samples.isEmpty() && ticks.isEmpty()) extra.add(0, Px(t0, entry))
    val stopPct = -r.n("stopLossPct") * 100; val armPct = r.n("trailActivatePct") * 100
    val lines = arrayListOf(HLine(0.0, "pm-entry", "entrada ${Fmt.price(entry)}"), HLine(stopPct, "pm-stop", "stop ${Fmt.sgn(stopPct)}${Fmt.f1(stopPct)} %"))
    if (p.trailing) { val tp = (p.trailLvl / entry - 1) * 100; lines.add(HLine(tp, "pm-trail", "trailing ${Fmt.sgn(tp)}${Fmt.f1(tp)} %")) }
    else lines.add(HLine(armPct, "pm-arm", "arma trailing +${Fmt.f1(armPct)} %"))
    val marks = p.p.objs("adds").map { a -> Mark(a.t("at") ?: a.n("atMs").toLong(), a.n("price")) }
    val pool = p.p.s("pairAddress")
    if (!pool.isNullOrEmpty()) PageChart(d, Src("gt", pool), entry, t0, p.livePrice, buildCandles(samples, ticks, t0, entry, extra, 1), 1.0, "GeckoTerminal", { lines }, marks)
    else {
        TfSeg(d)
        ChartBox { Column { CandleChart(buildCandles(samples, ticks, t0, entry, extra, d.pm.tf), entry, lines, marks = marks, tf = d.pm.tf, z = d.pm.zoom) } }
        ZoomBar(d, null)
    }

    val pth = p.p.o("path")
    val maxUp = if (entry != 0.0) (maxOf(pth.n("high"), p.high) / entry - 1) * 100 else 0.0
    val maxDown = if (entry != 0.0 && pth.n("low") != 0.0) (pth.n("low") / entry - 1) * 100 else null
    val dec = p.p.o("decision")
    val fees = p.p.n("feeIn") + p.p.n("slippageIn")
    val adds = p.p.objs("adds")
    val now = d.srvNow()
    val rows = arrayListOf(
        "Compra" to (if (t0 > 0) "${Fmt.shortDay(t0)} ${Fmt.hhmmss(t0)} · hace ${Fmt.ago(now - t0)}" else "–"),
        "Pagado" to "${Fmt.usd(p.cost)}${if (adds.isNotEmpty()) " (${adds.size} compra${if (adds.size > 1) "s" else ""} manual${if (adds.size > 1) "es" else ""})" else ""}",
        "Precio entrada" to Fmt.price(entry),
        "Precio ahora" to "${Fmt.price(p.livePrice)}${p.liveTs?.let { " · hace ${Fmt.ago(d.now() - it)}" } ?: ""}${p.p.s("liveSource")?.let { " · $it" } ?: ""}",
        "Máximo" to "${Fmt.price(maxOf(pth.n("high"), p.high))} (${Fmt.sgn(maxUp)}${Fmt.f1(maxUp)} %)${pth.s("highAt")?.let { " a las ${Fmt.hhmm(it)}" } ?: ""}",
        "Mínimo" to (if (maxDown == null) "–" else "${Fmt.price(pth.n("low"))} (${Fmt.sgn(maxDown)}${Fmt.f1(maxDown)} %)${pth.s("lowAt")?.let { " a las ${Fmt.hhmm(it)}" } ?: ""}"),
        (if (p.trailing) "Trailing" else "Stop") to (if (p.trailing) "vende si cae a ${Fmt.price(p.trailLvl)} (−${Fmt.f0(r.n("trailRetracePct") * 100)} % desde el máximo)"
            else "vende si cae a ${Fmt.price(p.stopLvl)} (−${Fmt.f0(r.n("stopLossPct") * 100)} %) · trailing al llegar a ${Fmt.price(entry * (1 + r.n("trailActivatePct")))} (+${Fmt.f0(r.n("trailActivatePct") * 100)} %)"),
        "Cantidad" to "${Fmt.f0(p.p.n("qty"))} $sym",
        "Costes de entrada" to "${Fmt.usd(fees)} (comisión y slippage)"
    )
    dec.o("filter")?.let { f -> rows.add("Por qué se compró" to "vol 1h ${Fmt.f0(f.n("volumeH1"))} $ · liq ${Fmt.f0(f.n("liquidityUsd"))} $${dec.o("analyst")?.let { a -> " · #${Fmt.f0(a.n("rank"))} de ${Fmt.f0(a.n("of"))} candidatos" } ?: ""}") }
    for (a in adds) rows.add("Compra manual" to "${Fmt.hhmm(a.s("at"))} · ${Fmt.usd(a.n("amount"))} a ${Fmt.price(a.n("price"))} (${Fmt.sgn(a.n("pctFromEntry"))}${Fmt.f1(a.n("pctFromEntry"))} %)${a.s("by")?.let { " · $it" } ?: ""}")
    Facts(rows, p.p.s("url")?.takeIf { it.startsWith("https://") })
    PosActions(d, p)
}

@Composable
private fun PosActions(d: Desk, p: LivePos) {
    val s = d.remote ?: return
    val storm = s.o("stormMode").b("active")
    val cash = s.o("capital").n("cash"); val vault = s.o("capital").n("vault")
    val small = ts(11f, C.muted)
    Column(Modifier.padding(top = 2.dp)) {
        when {
            p.fictional -> T("Es una compra ficticia del Bot 7 (modo tormenta): no lleva dinero y no se puede ampliar ni vender a mano.", small, Modifier.padding(top = 11.dp))
            d.waitMode() -> T("Esta mesa compra y vende sola. No admite órdenes a mano, para que la prueba sea limpia.", small, Modifier.padding(top = 11.dp))
            d.ferMode() -> T("La mesa Fer compra y vende sola con sus reglas. No admite órdenes a mano, para que la prueba sea limpia.", small, Modifier.padding(top = 11.dp))
            d.bigMode() -> T("Memecoins grandes es una simulación automática: compra y vende sola, sin botones por posición.", small, Modifier.padding(top = 11.dp))
            d.simMode() -> T("Simulación con ${Fmt.f0(d.simCapital())} $: no tiene botones propios. Lo que hagas en «Con ${Fmt.f0(d.mainCap)} $» se copia aquí en la misma proporción.", small, Modifier.padding(top = 11.dp))
            !d.canTrade() -> T("Para comprar más o vender a mano hace falta el bot del PC encendido y conectado, con tu clave o tu sesión de socio.", small, Modifier.padding(top = 11.dp))
            else -> {
                val bal = d.lastView?.balance ?: 0.0
                if (d.pm.amount.isEmpty()) d.pm.amount = Fmt.toFixed(maxOf(1.0, minOf(cash, Math.round(bal * d.cfg().n("allocPct").let { if (it == 0.0) 0.1 else it } * 100) / 100.0)), 2)
                val armBtn: @Composable (Modifier, String, String, BtnKind, Boolean) -> Unit = { m, what, label, kind, big ->
                    val armed = d.pm.armed == what
                    Btn(if (armed) "¿Seguro? Pulsa otra vez" else label, if (armed) BtnKind.ARMED else kind, m, size = 13f, minHeight = 40.dp, enabled = !d.pm.busy, bold = big) { d.posOrder(what) }
                }
                T("Comprar más", ts(13f, C.text, weight = FontWeight.Bold), Modifier.padding(top = 14.dp, bottom = 6.dp))
                if (storm) T("En modo tormenta las compras están bloqueadas.", small)
                else {
                    Row(Modifier.padding(bottom = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Input(d.pm.amount, { d.pm.amount = it }, Modifier.width(110.dp), size = 16f, keyboard = KeyboardType.Decimal)
                        T("$", ts(15f, C.muted, mono = true))
                        for (x in listOf(5, 10, 20)) Btn("$x $", size = 13f, minHeight = 40.dp) { d.pm.amount = "$x" }
                    }
                    armBtn(Modifier.fillMaxWidth(), "buy", "Comprar más", BtnKind.GREEN, true)
                }
                T("Libre para comprar: ${Fmt.usd(cash)}${if (vault > 0) " · el baúl (${Fmt.usd(vault)}) no se usa" else ""}", ts(11f, C.muted, mono = true))
                T("Vender", ts(13f, C.text, weight = FontWeight.Bold), Modifier.padding(top = 14.dp, bottom = 6.dp))
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    armBtn(Modifier.weight(1f), "sell-0.25", "25 %", BtnKind.RED, false)
                    armBtn(Modifier.weight(1f), "sell-0.5", "50 %", BtnKind.RED, false)
                    armBtn(Modifier.weight(1.4f), "sell-1", "Todo", BtnKind.RED, true)
                }
                T("Se hace al precio en vivo en la siguiente revisión del bot (cada segundo), con comisión y slippage simulados. Comprar más no cambia el stop ni el trailing: siguen contando desde la primera entrada.",
                    small, Modifier.padding(top = 11.dp))
            }
        }
    }
}

@Composable
private fun TradeBody(d: Desk, id: String) {
    val s = d.remote ?: return
    val tr = d.pm.trade
    val data = if (tr != null && !tr.has("error")) tr else null
    val t = data.o("trade") ?: s.objs("trades").find { it.s("id") == id } ?: s.objs("fictionalTradesLog").find { it.s("id") == id }
    if (t == null) { Header(d, "··", "–") {}; T("No encuentro esa operación.", ts(12f, C.muted, mono = true)); return }
    val sym = t.s("symbol") ?: (t.s("pair") ?: "").split("/")[0]
    val up = t.n("pnlNet") > 0
    val kindTag = if (t.b("fictional")) "SOMBRA · BOT 7" else when (t.s("exitReason")) { "STOP_LOSS" -> "STOP"; "TRAILING_STOP" -> "TRAILING"; "MANUAL" -> "MANUAL"; "MAX_HOLD" -> "TOPE"; else -> "CERRADA" }
    Header(d, sym, starred(t.s("pair") ?: sym, t)) { Tag("$kindTag · CERRADA", if (up) "trail" else "warn") }
    Row(Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 6.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.Bottom) {
        Column { Lbl("RESULTADO"); T(Fmt.sUsd(t.n("pnlNet")), ts(40f, C.pn(up), mono = true, weight = FontWeight.Bold, ls = -0.01f)) }
        T("${Fmt.sgn(t.n("pnlPct"))}${Fmt.f1(t.n("pnlPct"))} %", ts(17f, C.pn(up), mono = true, weight = FontWeight.Bold))
    }
    // Del diario del PC; sin él (sin conexión con el PC) se dibuja con las velas de mercado.
    val noPc = !d.canTrade() || (tr != null && tr.has("error"))
    val ch = data.o("chart") ?: if (data != null || noPc) t.with("closedAt" to t.s("time")) else null
    val t0 = ch.t("openedAt"); val tEnd = ch.t("closedAt")
    var legend = ""
    if (ch != null && t0 != null && tEnd != null) {
        val entry = ch.n("entryPrice"); val exit = ch.n("exitPrice"); val hour = 3600_000L
        val from = minOf(t0 - 600_000L, tEnd - hour)
        fun rows(k: String) = ch.a(k).map { e -> e.a().map { it.n() } }
        val own = rows("preEntry") + rows("samples")
        val after0 = rows("after").filter { it.getOrElse(0) { 0.0 } > tEnd }
        // Al diario le puede faltar parte de la hora anterior a la venta: se completa con velas de mercado.
        val pool = t.s("pairAddress")
        val covered = own.any { it.getOrElse(0) { 0.0 } <= tEnd - hour + 360_000 } && after0.isNotEmpty()
        val mk = if (!covered && !pool.isNullOrEmpty()) d.velas.around(pool, tEnd) else null
        val samples = (mk?.rows.orEmpty().map { listOf(it.t.toDouble(), it.o, it.h, it.l, it.c) } + own + after0).filter { it.getOrElse(0) { 0.0 } >= from && it.getOrElse(0) { 0.0 } <= tEnd + hour }
        val ticks = rows("ticks")
        val extra = if (exit != 0.0) listOf(Px(tEnd, exit)) else emptyList()
        val prog = Velas.progress(Velas.closes(emptyList(), 1, buildCandles(samples, ticks, t0, entry, extra, 1), tEnd, exit), tEnd)
        val candles = buildCandles(samples, ticks, t0, entry, extra, d.pm.tf)
        val after = candles.count { it.t > tEnd }
        val r = merge(d.cfg(), ch.o("rules"))
        val stopPct = -r.n("stopLossPct") * 100
        // Al abrir se ve la hora anterior a la venta y lo de después; la compra también, si no fue hace mucho.
        val before = ((tEnd - t0) / 60000 + 10).coerceIn(65, 120).toInt() / d.pm.tf
        Trends(prog, emptyList(), 1.0, d.pm.zoom.prog)
        TfSeg(d)
        ChartBox { Column { CandleChart(candles, entry, listOf(HLine(0.0, "pm-entry", "entrada ${Fmt.price(entry)}"), HLine(stopPct, "pm-stop", "stop ${Fmt.sgn(stopPct)}${Fmt.f1(stopPct)} %")),
            listOf(VLine(t0, "pm-buy", "compra"), VLine(tEnd, "pm-sell", "venta")), if (after > 0) tEnd + 1 else null, tf = d.pm.tf, z = d.pm.zoom, def = after + before, prog = prog) } }
        ZoomBar(d, null)
        legend = listOfNotNull("Líneas: hacia dónde iba el precio en los 10, 30 y 60 minutos antes de vender.",
            if (after > 0) "En gris: lo que hizo en la hora siguiente a la venta." else null,
            when (mk?.state) { "cargando" -> "Pidiendo a GeckoTerminal las velas que faltan…"; "error" -> "GeckoTerminal no responde ahora mismo: se reintenta solo."; else -> null }).joinToString(" ")
    } else {
        ChartBox {
            T(if (ch == null) "Cargando la gráfica del diario del PC…" else "Todavía no hay precios guardados para dibujar esta operación.",
                ts(11f, C.muted), Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 30.dp), align = TextAlign.Center)
        }
    }
    T(legend, ts(11f, C.muted, mono = true), Modifier.padding(top = 4.dp, bottom = 10.dp))

    // explicación
    if (data != null) {
        val sh = RoundedCornerShape(6.dp)
        Column(Modifier.fillMaxWidth().padding(top = 6.dp, bottom = 12.dp).clip(sh).background(C.panel2).cssGradient(135f, C.rgba(192, 132, 252, .07f), .7f)
            .border(1.dp, C.rgba(192, 132, 252, .35f), sh).padding(12.dp)) {
            val ex = data.o("explanation"); val ai = data.o("ai")
            val block: @Composable (JsonObject, String) -> Unit = { e, label ->
                T("¿Por qué se compró?", ts(13f, C.text, weight = FontWeight.Bold)); T(e.s("compra") ?: "", ts(14f, C.text, lh = 1.5f), Modifier.padding(top = 2.dp, bottom = 10.dp))
                T("¿Por qué se vendió?", ts(13f, C.text, weight = FontWeight.Bold)); T(e.s("venta") ?: "", ts(14f, C.text, lh = 1.5f), Modifier.padding(top = 2.dp, bottom = 10.dp))
                e.s("leccion")?.takeIf { it.isNotEmpty() }?.let { T("Lección", ts(13f, C.text, weight = FontWeight.Bold)); T(it, ts(14f, C.text, lh = 1.5f), Modifier.padding(top = 2.dp, bottom = 10.dp)) }
                T(label, ts(11f, C.muted, mono = true))
            }
            if (d.pm.explaining) T("✨ Gemini está redactando la explicación…", ts(15f, C.muted), Modifier.padding(vertical = 10.dp))
            else if (ex != null && ex.s("source") == "gemini") {
                block(ex, "Redactado por Gemini (${ex.s("model") ?: ""})${if (ex.b("withAfter")) " con lo que pasó después de vender" else ""} ·")
                T("volver a explicar", ts(11f, C.purple, mono = true).copy(textDecoration = TextDecoration.Underline), Modifier.clickable { d.explainTrade(true) })
            } else {
                (ex ?: data.o("fallback"))?.let { block(it, "Texto del bot, sin IA.") }
                d.pm.explainError?.let { T(it, ts(11f, C.red), Modifier.padding(top = 8.dp)) }
                if (ai.b("configured")) Btn("✨ Explicar con Gemini", BtnKind.GREEN, Modifier.fillMaxWidth().padding(top = 8.dp), size = 13f, minHeight = 40.dp, bold = true) { d.explainTrade(true) }
                else if (ai.b("canSetKey")) {
                    var key by remember { mutableStateOf("") }
                    T("Para que Gemini lo explique en lenguaje sencillo, pega una clave de la API de Gemini. Se crea gratis en aistudio.google.com/apikey y se guarda solo en el PC del bot.", ts(11f, C.text), Modifier.padding(vertical = 8.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                        Input(key, { key = it }, Modifier.weight(1f), placeholder = "clave de Gemini (AIza…)", password = true, size = 16f)
                        Btn("Guardar", BtnKind.GREEN, size = 13f, minHeight = 40.dp) { d.saveGeminiKey(key) }
                    }
                } else T("Las explicaciones con Gemini se activan cuando el administrador guarda la clave en el PC.", ts(11f, C.muted), Modifier.padding(top = 8.dp))
            }
        }
    }
    val hp = t.n("highPrice"); val ep = t.n("entryPrice")
    Facts(listOf(
        "Compra" to (t.s("openedAt")?.let { "${Fmt.hhmmss(it)} · ${Fmt.price(ep)}" } ?: Fmt.price(ep)),
        "Venta" to "${t.s("time")?.let { Fmt.hhmmss(it) } ?: "–"} · ${Fmt.price(t.n("exitPrice"))}",
        "En cartera" to (if (t.has("holdMinutes")) "${Fmt.f0(t.n("holdMinutes"))} min" else "–"),
        "Pagado / recibido" to "${Fmt.usd(t.n("entryAmount"))} → ${Fmt.usd(t.n("exitAmount"))}",
        "Máximo" to (if (hp != 0.0 && ep != 0.0) "${Fmt.price(hp)} (${Fmt.sgn((hp / ep - 1) * 100)}${Fmt.f1((hp / ep - 1) * 100)} %)" else "–"),
        "Motivo del bot" to (t.s("reason")?.takeIf { it.isNotEmpty() } ?: "–"),
        "Costes" to Fmt.usd(t.n("fees") + t.n("slippage"))
    ), t.s("url")?.takeIf { it.startsWith("https://") })
}

/** Campo de texto como .search / .inp de la web. */
@Composable
fun Input(value: String, onChange: (String) -> Unit, modifier: Modifier = Modifier, placeholder: String = "", password: Boolean = false, size: Float = 16f,
          mono: Boolean = true, big: Boolean = false, keyboard: KeyboardType = KeyboardType.Text, radius: Int = 4, pad: PaddingValues = PaddingValues(horizontal = 8.dp, vertical = 6.dp),
          bg: Color = Color(0xFF0C1119), enabled: Boolean = true) {
    val sh = RoundedCornerShape(radius.dp)
    var focused by remember { mutableStateOf(false) }
    Box(modifier.clip(sh).background(bg).border(1.dp, if (focused) (if (radius >= 10) C.green else Color(0xFF3A4659)) else C.border2, sh).padding(pad)) {
        BasicTextField(value, onChange, Modifier.fillMaxWidth().onFocusChangedCompat { focused = it }, singleLine = true, enabled = enabled,
            textStyle = ts(size, C.text, mono = mono, weight = if (big) FontWeight.SemiBold else FontWeight.Normal, lh = 1.25f), cursorBrush = SolidColor(C.text),
            visualTransformation = if (password) PasswordVisualTransformation() else androidx.compose.ui.text.input.VisualTransformation.None,
            keyboardOptions = KeyboardOptions(keyboardType = if (password) KeyboardType.Password else keyboard),
            decorationBox = { inner -> if (value.isEmpty() && placeholder.isNotEmpty()) T(placeholder, ts(size, C.muted, mono = mono, lh = 1.25f), maxLines = 1, ellipsis = true); inner() })
    }
}

fun Modifier.onFocusChangedCompat(f: (Boolean) -> Unit): Modifier = this.onFocusChanged { f(it.isFocused) }
