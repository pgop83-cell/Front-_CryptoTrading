package com.pgop.cryptotrading

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.serialization.json.JsonObject

/**
 * Las carteras (mesas) de la app, en un solo sitio. Una cartera nueva es una entrada más de MESAS:
 * sale sola en la pantalla «Carteras», donde se comparan todas, y no añade botones a ninguna parte.
 */
class Mesa(
    /** El del PC (?desk=); «main» es la de verdad. */
    val id: String,
    /** Desk.deskMode y, dentro de la de 500, Desk.strat. */
    val mode: String, val strat: String? = null,
    val name: (Desk) -> String,
    /** Foto publicada: state/<file>.json. */
    val file: (Desk) -> String = { "latest-$id" },
    val has: (Desk) -> Boolean
)

val MESAS = listOf(
    Mesa("main", "main", name = { "Con ${Fmt.f0(it.mainCap)} $" }, file = { "latest" }) { true },
    Mesa("espera2", "espera2", name = { "Espera 2 min" }) { it.hasWait("espera2") },
    Mesa("rebote", "rebote", name = { "Caída y rebote" }) { it.hasWait("rebote") },
    Mesa("tendencia", "tendencia", name = { "Tendencia 3 h" }) { it.hasWait("tendencia") },
    Mesa("scalping", "scalping", name = { "Scalping" }) { it.hasScalp || it.scalpMode() },
    Mesa("fer", "fer", name = { "Fer" }) { it.hasFer || it.ferMode() },
    Mesa("sombra", "sim", "same", { "Con ${Fmt.f0(it.simCapital())} $" }, { "latest-${it.simCapital().toLong()}" }) { it.shadowCap != null || it.simMode() },
    Mesa("grandes", "sim", "big", { "Memecoins grandes" }, { "latest-grandes-${it.simCapital().toLong()}" }) { it.big != null || it.bigMode() },
    Mesa("blofin", "blofin", name = { "BloFin" }) { it.hasBlofin || it.deskMode == "blofin" },
    Mesa("blofin8", "blofin8", name = { "BloFin 8 monedas" }) { it.hasBlofin8 || it.deskMode == "blofin8" },
    Mesa("inversiones", "inversiones", name = { "Inversiones" }) { it.hasInv || it.invMode() }
)

/** Lo que se compara de cada cartera en el periodo elegido. Con el baúl incluido. */
class MesaRow(val mesa: Mesa, val total: Double?, val pnl: Double, val pct: Double, val ops: String, val open: Int, val since: Long?, val paused: Boolean)

/** Últimos datos de cada cartera para la pantalla «Carteras». */
class Mesas(private val d: Desk) {
    /** Periodo comparado: «all» (desde que empezó cada una), «7d» o «day». */
    var period by mutableStateOf("all")
    val data = HashMap<String, JsonObject>()
    private val etags = HashMap<String, String>()
    var lastAt = 0L
    var busy by mutableStateOf(false)

    /** Las que existen en esta cuenta. Un socio solo tiene la suya. */
    fun list(): List<Mesa> = if (d.socios.blockFallback()) MESAS.take(1) else MESAS.filter { it.has(d) }
    fun current(): Mesa = MESAS.first { it.mode == d.deskMode && (it.strat == null || it.strat == d.strat) }
    fun open(m: Mesa) { d.setDesk(m.mode, m.strat ?: d.strat); d.view = "resumen"; d.bump() }

    /** Pide todas al PC; la que no conteste, de su foto publicada. */
    suspend fun refresh() {
        if (busy) return
        busy = true
        try {
            var pcOk = d.pcUrl().isNotEmpty() && d.store.token.isNotEmpty() && (d.pcLive() || d.pc.fails == 0)
            for (group in list().chunked(3)) coroutineScope {
                group.map { m -> async { if (!fetch(m, pcOk)) pcOk = false } }.awaitAll()
                d.bump()
            }
            lastAt = d.now()
        } finally { busy = false }
    }

    /** Devuelve false si el PC no contesta, para no esperarlo también en las siguientes. */
    private suspend fun fetch(m: Mesa, usePc: Boolean): Boolean {
        var pcOk = true
        if (usePc) try {
            val h = etags[m.id]?.takeIf { m.id in data }?.let { mapOf("If-None-Match" to it) } ?: emptyMap()
            val r = Net.call("GET", d.pcUrl() + "/api/state" + (if (m.id == "main") "" else "?desk=${m.id}"), token = d.store.token, headers = h)
            if (r.status == 304) return true
            if (r.ok && r.body.o("capital") != null) {
                data[m.id] = r.body
                if (r.etag != null) etags[m.id] = r.etag else etags.remove(m.id)
                return true
            }
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            pcOk = false
            d.pushDiag("MESAS_PC_FAIL", "${m.id} $e")
        }
        if (!d.socios.blockFallback()) try {
            val r = Net.call("GET", "${PAGES}state/${m.file(d)}.json?t=${d.now()}")
            val old = data[m.id]
            if (r.ok && r.body.o("capital") != null && (old == null || (r.body.o("meta").t("updatedAt") ?: 0) > (old.o("meta").t("updatedAt") ?: 0))) {
                data[m.id] = r.body; etags.remove(m.id)
            }
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            d.pushDiag("MESAS_FILE_FAIL", "${m.id} $e")
        }
        return pcOk
    }

    /** Curva con el baúl, ya leída: se repinta cada pocos segundos y no hace falta leer las fechas otra vez. */
    private class Parsed(val src: JsonObject, val curve: List<Px>, val trades: List<Px>)
    private val parsed = HashMap<String, Parsed>()
    private fun parse(id: String, s: JsonObject): Parsed = parsed[id]?.takeIf { it.src === s } ?: Parsed(s,
        s.objs("equityCurve").mapNotNull { p -> p.t("time")?.let { Px(it, p.n("equity") + p.n("vault")) } },
        s.objs("trades").filter { !it.b("fictional") }.mapNotNull { t -> t.t("time")?.let { Px(it, t.n("pnlNet")) } }).also { parsed[id] = it }

    fun row(m: Mesa): MesaRow {
        val active = m === current()
        val s = (if (active) (if (d.ownMode()) d.blofin else d.remote) else null) ?: data[m.id]
            ?: return MesaRow(m, null, 0.0, 0.0, "", 0, null, false)
        val cap = s.o("capital"); val cnt = s.o("counters"); val meta = s.o("meta")
        val live = if (active && !d.ownMode()) d.lastView else null
        val total = (live?.balance ?: cap.n("current")) + cap.n("vault")
        val since = meta.t("rangeStart") ?: meta.t("startedAt")
        val initial = cap.n("initial")
        val from = when (period) { "day" -> Fmt.startOfToday(d.now()); "7d" -> d.now() - 7 * 86400_000L; else -> 0L }
        val base = if (from == 0L || (since != null && since >= from)) initial else baseAt(parse(m.id, s), s, total, from)
        val pnl = total - base
        val ops = when {
            cnt.has("payments") -> cuantos(cnt.n("payments"), "cobro", "cobros")
            cnt.has("closedTrades") -> cuantos(cnt.n("closedTrades"), "venta", "ventas")
            else -> cuantos(cnt.n("trades"), "operación", "operaciones")
        }
        // Encendida o apagada: el PC lo dice en «live»; de la principal dependen las que se apagan con ella.
        val paused = when (m.id) { "fer" -> d.fer.b("paused"); "grandes" -> d.big.b("paused"); else -> s.o("live").b("paused") }
        return MesaRow(m, total, pnl, if (base != 0.0) pnl / base * 100 else 0.0, ops, if (cnt.has("payments") || cnt.has("trades")) 0 else s.objs("positions").size, since, paused)
    }

    /** Lo que valía la cartera en `from`. La curva de las memecoins solo guarda el último día: antes, se descuentan las ventas. */
    private fun baseAt(p: Parsed, s: JsonObject, total: Double, from: Long): Double {
        p.curve.lastOrNull { it.t <= from }?.let { return it.p }
        val open = s.objs("positions").sumOf { if (it.has("cost")) it.n("qty") * it.n("lastPrice") - it.n("cost") else 0.0 }
        return total - open - p.trades.filter { it.t >= from }.sumOf { it.p }
    }

    /** De mejor a peor en %; las que aún no tienen datos, al final. */
    fun ranking(): List<MesaRow> = list().map { row(it) }.sortedWith(compareBy<MesaRow> { it.total == null }.thenByDescending { it.pct })
}

private fun cuantos(n: Double, one: String, many: String) = "${Fmt.f0(n)} ${if (n == 1.0) one else many}"
private fun dm(ms: Long) = java.text.SimpleDateFormat("dd/MM", Fmt.ES).format(java.util.Date(ms))

@Composable
fun CarterasScreen(d: Desk) {
    @Suppress("UNUSED_VARIABLE") val rev = d.rev
    val ms = d.mesas
    val rows = ms.ranking()
    Card {
        CardH(bottom = 4.dp, left = { T("Carteras", ts(17f, C.text, weight = FontWeight.SemiBold)) },
            right = { T(if (ms.busy) "ACTUALIZANDO…" else if (ms.lastAt > 0) "A LAS ${Fmt.hhmm(ms.lastAt)}" else "", lblStyle()) })
        T("De mejor a peor resultado. Toca una para ver todos sus datos.", ts(13f, C.muted, lh = 1.45f), Modifier.padding(bottom = 10.dp))
        Seg(listOf("all" to "DESDE EL INICIO", "7d" to "7 DÍAS", "day" to "HOY"), ms.period, Modifier.fillMaxWidth(), size = 12f,
            pad = PaddingValues(horizontal = 4.dp, vertical = 11.dp), fill = true) { ms.period = it }
        Column(Modifier.padding(top = 10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            rows.forEachIndexed { i, r -> MesaCell(d, i + 1, r) }
        }
        T("Cada cartera empezó un día distinto. Con menos de 30 ventas, la diferencia puede ser suerte.", ts(12.5f, C.muted, lh = 1.45f), Modifier.padding(top = 12.dp))
    }
}

@Composable
private fun MesaCell(d: Desk, pos: Int, r: MesaRow) {
    val sh = RoundedCornerShape(6.dp)
    val main = r.mesa.id == "main"
    Row(Modifier.fillMaxWidth().clip(sh).background(C.panel2).border(1.dp, if (main) C.rgba(96, 165, 250, .4f) else C.border, sh)
        .clickable { d.mesas.open(r.mesa) }.padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        T(if (r.total == null) "–" else "$pos", ts(15f, C.muted, mono = true, weight = FontWeight.Bold), Modifier.widthIn(min = 20.dp))
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                T(r.mesa.name(d), ts(15f, C.text, weight = FontWeight.Bold), Modifier.weight(1f, fill = false), maxLines = 1, ellipsis = true)
                if (main) Tag("PRINCIPAL", "rule")
                if (r.paused) Tag("APAGADA", "warn")
            }
            T(if (r.total == null) "cargando…" else listOfNotNull(r.ops, if (r.open > 0) cuantos(r.open.toDouble(), "abierta", "abiertas") else null, r.since?.let { "desde ${dm(it)}" }).joinToString(" · "),
                ts(12f, C.muted, mono = true), Modifier.padding(top = 1.dp))
        }
        if (r.total != null) Column(horizontalAlignment = Alignment.End) {
            val c = if (Math.abs(r.pnl) < 0.005) C.muted else C.pn(r.pnl > 0)
            T(Fmt.sPct(r.pct), ts(16f, c, mono = true, weight = FontWeight.Bold), maxLines = 1)
            T(Fmt.sUsd(r.pnl), ts(12f, c, mono = true), maxLines = 1)
        }
        T("›", ts(18f, C.muted, lh = 1f))
    }
}

/** Cabecera del detalle de una cartera: volver a la lista, pasar a la de al lado y, plegado, qué hace. */
@Composable
fun DeskBar(d: Desk, open: Boolean = false) {
    @Suppress("UNUSED_VARIABLE") val rev = d.rev
    if (d.mesas.list().size < 2) return
    val m = d.mesas.current()
    var info by remember(m.id) { mutableStateOf(open) }
    val sh = RoundedCornerShape(12.dp)
    Column(Modifier.fillMaxWidth().clip(sh).background(C.panel).border(1.dp, if (m.id != "main") C.rgba(245, 176, 65, .55f) else C.border, sh).padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)) {
        val near = { step: Int -> val l = d.mesas.ranking().map { it.mesa }; d.mesas.open(l[Math.floorMod(l.indexOf(m) + step, l.size)]) }
        val pad = PaddingValues(horizontal = 14.dp, vertical = 8.dp)
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Btn("‹ Carteras", size = 13f, minHeight = 44.dp, pad = pad) { d.view = "carteras"; d.bump() }
            T(m.name(d), ts(16f, C.text, weight = FontWeight.Bold), Modifier.weight(1f), maxLines = 1, ellipsis = true)
            Btn("‹", size = 16f, minHeight = 44.dp, pad = pad) { near(-1) }
            Btn("›", size = 16f, minHeight = 44.dp, pad = pad) { near(1) }
        }
        val power = m.id == "fer" || m.id == "grandes"
        T("${if (power) "Qué hace y encender o apagar" else "Qué hace esta cartera"} ${if (info) "▴" else "▾"}", ts(13f, C.blue),
            Modifier.fillMaxWidth().clickable { info = !info }.padding(vertical = 6.dp))
        if (info) MesaNote(d)
    }
}
