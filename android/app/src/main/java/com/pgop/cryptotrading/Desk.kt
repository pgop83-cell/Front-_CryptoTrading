package com.pgop.cryptotrading

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToLong

const val APP_VERSION = "4.5.0"
/** Operaciones que salen en el resumen; el resto, en la ventana «Ventas». */
const val LAST_OPS = 10
const val POLL_MS = 15000L
const val MAX_BACKOFF_MS = 120000L
const val PC_POLL_MS = 3000L
const val MESAS_POLL_MS = 60_000L
const val PC_ENDPOINT_REFRESH_MS = 5 * 60_000L
val AGENTS = listOf("SCOUT", "FILTER", "ANALYST", "EXECUTOR", "RISK", "LOGGER", "BOT7_STORM")

class NetStat { var fails = 0; var lastOk = 0L; var latency: Long? = null; var syncs = 0; var ok = 0; var total = 0 }

class PcState {
    var url: String? = null; var host: String? = null; var etag: String? = null; var fails = 0; var lastOk = 0L
    var latency: Long? = null; var endpointAt = 0L; var consoleAfter = 0L; val lines = ArrayList<LogL>()
    var info: JsonObject? = null; var busy = false; var needsKey = false; var alive = false; var skew = 0L
}

/** Ficha de una operación (abierta o cerrada). */
class PmState {
    var id by mutableStateOf<String?>(null)
    var kind by mutableStateOf("pos")
    var tf by mutableIntStateOf(1)
    var armed by mutableStateOf<String?>(null)
    var busy by mutableStateOf(false)
    var trade by mutableStateOf<JsonObject?>(null)
    var explaining by mutableStateOf(false)
    var explainError by mutableStateOf<String?>(null)
    var amount by mutableStateOf("")
    var armJob: Job? = null
    /** Zoom de la gráfica de la ficha abierta. */
    var zoom by mutableStateOf(ChartZoom())
}

/**
 * El escritorio: el mismo motor de refresco de app.js (estado del PC o de GitHub Pages y
 * precios en vivo de DexScreener), con el estado en variables observables por Compose.
 */
class Desk(val store: Store, val clock: () -> Long = { System.currentTimeMillis() }) {
    /** Se incrementa con cada cambio de datos: las pantallas se repintan. */
    var rev by mutableIntStateOf(0)
    /** Reloj de la pantalla (cada segundo). */
    var nowTick by mutableLongStateOf(clock())

    var remote: JsonObject? = null
    private var remoteKey: String? = null
    var liveKey: String? = null
    val livePrices = HashMap<String, Px>()
    val liveHighs = HashMap<String, Double>()
    val livePoints = ArrayList<Px>()
    val liveLogs = ArrayList<LogL>()
    val secPoints = ArrayList<Px>()
    val priceHist = HashMap<String, MutableList<Px>>()
    val diag = ArrayList<Map<String, Any?>>()

    // ui
    var rangeH by mutableIntStateOf(8)
    var chartMin by mutableIntStateOf(15)
    /** «carteras» (la lista para compararlas), «resumen» (el detalle de una) o «log». */
    var view by mutableStateOf("carteras")
    var logAgent by mutableStateOf("TODOS")
    var logQuery by mutableStateOf("")
    /** Ventana «Ventas» abierta y lo que enseña: "all", "win" o "loss". */
    var salesOpen by mutableStateOf(false)
    var salesFilter by mutableStateOf("all")
    var paused by mutableStateOf(false)
    var visible = true
    var online = true

    val netState = NetStat()
    val netPrice = NetStat()
    var retries = 0
    val pc = PcState()
    val pm = PmState()
    val velas = Velas(this)

    var toastMsg by mutableStateOf<String?>(null)
    private var toastJob: Job? = null
    var rulesOpen by mutableStateOf(false)
    var pcFeedback by mutableStateOf("")
    var ghFeedback by mutableStateOf("")

    var lastView: View? = null
    val socios = Socios(this)
    val mesas = Mesas(this)

    // ---- «Con 100» / «Con 500»: la mesa de verdad o la simulación con más capital (mismo motor)
    var deskMode by mutableStateOf(store.deskMode)
    var shadowCap by mutableStateOf<Double?>(null)
    var compare by mutableStateOf<JsonObject?>(null)
    var mainCap by mutableStateOf(100.0)
    fun simMode() = deskMode == "sim"
    fun simCapital() = shadowCap ?: 500.0
    /** Parámetro ?desk= del PC según la mesa elegida (null = la de verdad). */
    fun deskId(): String? = when (deskMode) { "sim" -> if (bigMode()) "grandes" else "sombra"; "blofin" -> "blofin"; "blofin8" -> "blofin8"; "fer" -> "fer"; "inversiones" -> "inversiones"; "scalping" -> "scalping"; in WAIT_DESKS -> deskMode; else -> null }
    private fun deskQuery(first: Boolean) = deskId()?.let { (if (first) "?" else "&") + "desk=" + it } ?: ""

    // ---- Memecoins grandes: otra estrategia dentro de la de 500, con su propio saldo
    var strat by mutableStateOf(store.strat)
    fun bigMode() = simMode() && strat == "big"
    /** Resumen que anuncia el PC (state.shadow.big): total, abiertas, cerradas, encendida o apagada. */
    var big by mutableStateOf<JsonObject?>(null)
    var bigBusy by mutableStateOf(false)

    // ---- Mesa Fer (simulada): memecoins con lo mejor de Fernando y lo nuestro; se pinta como la principal
    fun ferMode() = deskMode == "fer"
    /** Resumen de la mesa Fer (state.fer): saldo frente a la principal, encendida o apagada. */
    var fer by mutableStateOf<JsonObject?>(null)
    var hasFer by mutableStateOf(false)

    // ---- «Espera 2 min», «Caída y rebote» y «Tendencia 3 h» (simuladas): las reglas de la principal con otra forma de comprar
    fun waitMode() = deskMode in WAIT_DESKS
    /** Cómo van las dos que esperan frente a la principal (state.waitDesks). */
    var waitDesks by mutableStateOf<JsonObject?>(null)
    /** Lo mismo para «Tendencia 3 h», que empezó otro día (state.trendDesk; en su mesa, waitDesks). */
    var trendDesk by mutableStateOf<JsonObject?>(null)
    private var waitFiles by mutableStateOf(emptySet<String>())
    fun hasWait(id: String) = (if (id == "tendencia") trendDesk else waitDesks) != null || id in waitFiles || deskMode == id

    // ---- Mesa Inversiones (simulada): fondos, oro, bonos y bitcoin; la pinta Inversiones.kt
    fun invMode() = deskMode == "inversiones"
    var hasInv by mutableStateOf(false)
    /** Lo que dice el PC cuando la mesa no puede dar datos (preparándose o parada). */
    var invError by mutableStateOf("")
    // ---- Mesa Scalping (simulada): BTC, ETH y SOL con el libro de órdenes de BloFin; con pantalla propia
    fun scalpMode() = deskMode == "scalping"
    var hasScalp by mutableStateOf(false)
    /** Mesas con pantalla propia: no usan la de memecoins. */
    fun ownMode() = blofinMode() || invMode() || scalpMode()

    // ---- Mesa BloFin (simulada): otra estrategia (cobrar la financiación de futuros); la pinta Blofin.kt
    fun blofinMode() = deskMode == "blofin" || deskMode == "blofin8"
    /** Qué mesa con pantalla propia se mira: "blofin" (BTC, ETH y SOL), "blofin8" (las 8 monedas que mejor pagan) o "inversiones". */
    fun bfId() = if (ownMode()) deskMode else "blofin"
    /** Hay mesa BloFin: el PC la anuncia (state.blofin) o existe la foto state/latest-blofin.json. */
    var hasBlofin by mutableStateOf(false)
    /** Hay mesa BloFin de 8 monedas (state.blofin8 o state/latest-blofin8.json). */
    var hasBlofin8 by mutableStateOf(false)
    private fun markBf(id: String) { when (id) { "blofin8" -> hasBlofin8 = true; "fer" -> hasFer = true; "inversiones" -> hasInv = true; "scalping" -> hasScalp = true; in WAIT_DESKS -> waitFiles = waitFiles + id; else -> hasBlofin = true } }
    private fun hasBf(id: String) = when (id) { "blofin8" -> hasBlofin8; "fer" -> hasFer; "inversiones" -> hasInv; "scalping" -> hasScalp; else -> hasBlofin }
    /** Estado de la mesa con pantalla propia que se está viendo (BloFin, BloFin 8 o Inversiones). */
    var blofin by mutableStateOf<JsonObject?>(null)
    var blofinSource by mutableStateOf("")

    /** Apunta si hay simulación con otro capital y su comparación con la mesa de verdad. */
    fun noteShadow(j: JsonObject) {
        val sh = j.o("shadow") ?: j.o("live").o("shadow")
        if (sh != null) shadowCap = sh.n("capital").takeIf { it > 0 } ?: shadowCap
        sh.o("big")?.let { big = it }
        val c = j.o("compare")
        if (c != null) { compare = c; if (shadowCap == null) shadowCap = c.n("capital").takeIf { it > 0 } }
        if (deskMode == "main") j.o("capital").n("initial").takeIf { it > 0 }?.let { mainCap = it }
        if (j.o("blofin") != null) hasBlofin = true
        if (j.o("blofin8") != null) hasBlofin8 = true
        j.o("fer")?.let { fer = it; hasFer = true }
        if (j.o("inversiones") != null) hasInv = true
        if (j.o("scalping") != null) hasScalp = true
        j.o("waitDesks")?.let { w -> if (w.objs("sides").any { it.s("id") == "tendencia" }) trendDesk = w else waitDesks = w }
        j.o("trendDesk")?.let { trendDesk = it }
    }

    fun setDesk(mode: String, newStrat: String = strat) {
        if (mode == deskMode && newStrat == strat) return
        deskMode = mode; strat = newStrat
        store.deskMode = mode; store.strat = newStrat
        // Otra mesa: se olvida lo que se estaba viendo y se pide de nuevo.
        remote = null; remoteKey = null; lastView = null; liveKey = null; blofin = null
        livePrices.clear(); liveHighs.clear(); livePoints.clear(); secPoints.clear(); priceHist.clear()
        pc.etag = null; pm.id = null; salesOpen = false
        bump()
        refreshNow()
    }
    var scope: CoroutineScope? = null
    private var stateJob: Job? = null
    private var priceJob: Job? = null
    private var stateWake: Job? = null

    fun now() = clock()
    fun srvNow(): Long = now() + (if (pc.info != null && now() - pc.lastOk < 30000) pc.skew else 0)
    fun bump() { rev++ }

    fun pushDiag(step: String, detail: Any?) {
        diag.add(mapOf("ts" to java.time.Instant.ofEpochMilli(now()).toString(), "step" to step, "detail" to detail?.toString()))
        if (diag.size > 300) diag.removeAt(0)
    }

    fun toast(msg: String) {
        toastMsg = msg
        toastJob?.cancel()
        toastJob = scope?.launch { delay(4200); toastMsg = null }
    }

    // ------------------------------------------------------------ red
    fun backoff(fails: Int): Long = if (fails > 0) min(MAX_BACKOFF_MS, (POLL_MS * 2.0.pow(fails - 1)).toLong()) else POLL_MS

    fun pcUrl(): String = (store.url.ifBlank { pc.url ?: "" }).trim().trimEnd('/')
    fun pcLive(): Boolean = pcUrl().isNotEmpty() && pc.info != null && now() - pc.lastOk < 30000

    suspend fun loadEndpoint(force: Boolean) {
        if (!force && now() - pc.endpointAt < PC_ENDPOINT_REFRESH_MS) return
        pc.endpointAt = now()
        try {
            val r = Net.call("GET", "${PAGES}state/endpoint.json?t=${now()}")
            if (!r.ok) return
            val u = r.body.s("url")
            if (u != pc.url) { pc.url = u; pc.etag = null; pc.fails = 0; pc.consoleAfter = 0 }
            pc.host = r.body.s("host")
            if (u != null) store.lastEndpoint = u
        } catch (_: Exception) { }
    }

    /** Lee el estado y la consola directamente del PC. Devuelve true si respondió. */
    suspend fun pollPc(): Boolean {
        val base = pcUrl()
        if (base.isEmpty()) return false
        val token = store.token
        val asked = deskId()
        val t0 = System.nanoTime()
        try {
            if (token.isEmpty()) {
                val h = Net.call("GET", "$base/api/health")
                pc.alive = h.ok; pc.needsKey = true
                return false
            }
            val hdr = if (pc.etag != null) mapOf("If-None-Match" to pc.etag!!) else emptyMap()
            val res = Net.call("GET", "$base/api/state${deskQuery(true)}", token = token, headers = hdr)
            if (asked != deskId()) return false   // se cambió de mesa mientras respondía
            if (res.status == 401 || res.status == 429) {
                pc.needsKey = true; pc.alive = true; pc.info = null
                if (res.status == 401 && store.user.isNotEmpty()) socios.sessionLost()
                return false
            }
            if (res.status == 409) { pc.alive = true; pc.info = null; return false }
            // Bot sin memecoins grandes todavía: se vuelve a la copia de la principal.
            if (res.status == 404 && bigMode()) { setDesk("sim", "same"); return false }
            // Esta cuenta no tiene simulación con otro capital: de vuelta a la de verdad.
            if (res.status == 404 && (simMode() || ferMode() || waitMode())) { setDesk("main"); return false }
            pc.needsKey = false; pc.alive = true
            if (res.status != 304) {
                if (!res.ok) throw IllegalStateException("HTTP ${res.status}")
                val j = res.body
                pc.info = j.o("live") ?: pc.info
                j.o("live")?.t("serverNow")?.let { sn -> pc.skew = sn + ((System.nanoTime() - t0) / 2_000_000) - now() }
                pc.etag = res.etag
                noteShadow(j)
                applyRemote(j)
            }
            val rc = Net.call("GET", "$base/api/console?after=${pc.consoleAfter}", token = token)
            if (rc.ok) {
                val c = rc.body
                if (c.n("last") < pc.consoleAfter) pc.lines.clear()
                for (l in c.objs("lines")) {
                    val lvl = when (l.s("level")) { "ERROR" -> "ERROR"; "WARN" -> "WARN"; else -> "INFO" }
                    val ts = l.s("t") ?: ""
                    pc.lines.add(0, LogL(ts, Fmt.parseTime(ts) ?: 0, "PC", lvl, l.s("msg") ?: ""))
                }
                while (pc.lines.size > 300) pc.lines.removeAt(pc.lines.size - 1)
                if (c.objs("lines").isNotEmpty()) bump()
                pc.consoleAfter = c.n("last").toLong().takeIf { it != 0L } ?: pc.consoleAfter
            }
            pc.latency = (System.nanoTime() - t0) / 1_000_000
            pc.lastOk = now(); pc.fails = 0
            return true
        } catch (e: Exception) {
            pc.fails++; pc.alive = false
            pushDiag("PC_FETCH_FAIL", e.toString())
            if (pc.fails % 3 == 0) loadEndpoint(true)
            return false
        }
    }

    /** Mesas con pantalla propia (BloFin, BloFin 8, Inversiones): del PC (con la clave) o de la foto state/latest-<id>.json. */
    suspend fun pollBlofin(): Long {
        val base = pcUrl(); val token = store.token
        val t0 = System.nanoTime()
        val id = bfId()
        var j: JsonObject? = null; var src = ""
        if (base.isNotEmpty() && token.isNotEmpty()) {
            try {
                val r = Net.call("GET", "$base/api/state?desk=$id", token = token)
                if (r.ok && r.body.o("capital") != null) {
                    j = r.body; src = "pc"; pc.alive = true
                    r.body.o("live")?.t("serverNow")?.let { sn -> pc.skew = sn + ((System.nanoTime() - t0) / 2_000_000) - now() }
                }
                if (id == "inversiones") invError = if (r.status == 503) r.err() else ""
            } catch (e: Exception) { pushDiag("BLOFIN_PC_FAIL", e.toString()) }
        }
        if (j == null && !socios.blockFallback()) {
            try {
                val r = Net.call("GET", "${PAGES}state/latest-$id.json?t=${now()}")
                if (r.ok && r.body.o("capital") != null) { j = r.body; src = "foto"; markBf(id) }
            } catch (e: Exception) { pushDiag("BLOFIN_FILE_FAIL", e.toString()) }
        }
        if (!ownMode() || bfId() != id) return 500
        if (j != null) {
            markBf(id)
            blofin = j; blofinSource = src
            netState.latency = (System.nanoTime() - t0) / 1_000_000
            netState.lastOk = now(); netState.fails = 0; netState.syncs++
        } else {
            netState.fails++
            if (!hasBf(id)) { setDesk("main"); return 500 }
        }
        bump()
        return if (j != null) PC_POLL_MS * 2 else backoff(netState.fails)
    }

    /** ¿Hay foto de las otras mesas? Una consulta al arrancar para enseñar el botón. */
    suspend fun probeBlofin() {
        for (id in WAIT_DESKS + listOf("blofin", "blofin8", "fer", "inversiones", "scalping")) {
            try {
                val r = Net.call("GET", "${PAGES}state/latest-$id.json?t=${now()}")
                if (r.ok && r.body.o("capital") != null) { markBf(id); bump() }
            } catch (_: Exception) { }
        }
    }

    /** Un ciclo del bucle de estado; devuelve la espera hasta el siguiente. */
    suspend fun pollState(): Long {
        loadEndpoint(false)
        if (ownMode()) return pollBlofin()
        if (pollPc()) {
            netState.latency = pc.latency; netState.lastOk = pc.lastOk; netState.fails = 0; netState.syncs++
            bump()
            return PC_POLL_MS
        }
        if (socios.blockFallback()) {
            netState.fails++
            bump()
            return backoff(netState.fails)
        }
        val asked = deskId()
        val t0 = System.nanoTime()
        try {
            val file = if (waitMode()) "latest-$deskMode" else if (ferMode()) "latest-fer" else if (bigMode()) "latest-grandes-${simCapital().toLong()}" else if (simMode()) "latest-${simCapital().toLong()}" else "latest"
            val res = Net.call("GET", "${PAGES}state/$file.json?t=${now()}")
            if (asked != deskId()) return 200
            if (!res.ok) throw IllegalStateException("HTTP ${res.status}")
            noteShadow(res.body)
            netState.latency = (System.nanoTime() - t0) / 1_000_000
            netState.lastOk = now(); netState.fails = 0; netState.syncs++
            applyRemote(res.body)
        } catch (e: Exception) {
            netState.fails++; retries++
            pushDiag("STATE_FETCH_FAIL", e.toString())
        }
        bump()
        return backoff(netState.fails)
    }

    suspend fun pollPrices(): Long {
        if (remote == null) return 3000
        val addrs = allPositions().mapNotNull { it.s("pairAddress")?.takeIf { a -> a.isNotEmpty() } }.distinct().take(30)
        if (addrs.isEmpty()) { netPrice.total = 0; bump(); return POLL_MS }
        netPrice.total = addrs.size
        val t0 = System.nanoTime()
        try {
            val res = Net.call("GET", DEX_API + addrs.joinToString(","))
            if (!res.ok) throw IllegalStateException("HTTP ${res.status}")
            val data = res.body
            val pairs = data.objs("pairs").ifEmpty { listOfNotNull(data.o("pair")) }
            val t = now()
            var got = 0
            for (pr in pairs) {
                val price = pr.n("priceUsd")
                val pa = pr.s("pairAddress")
                if (price == 0.0 || pa.isNullOrEmpty()) continue
                val addr = pa.lowercase()
                val prev = livePrices[addr]
                livePrices[addr] = Px(t, price)
                liveHighs[addr] = max(liveHighs[addr] ?: 0.0, price)
                got++
                noteLivePrice(addr, prev?.p, price)
            }
            netPrice.latency = (System.nanoTime() - t0) / 1_000_000
            netPrice.lastOk = t; netPrice.fails = 0; netPrice.ok = got; netPrice.total = addrs.size
            addLivePoint(t)
            render()
        } catch (e: Exception) {
            netPrice.fails++; retries++
            pushDiag("PRICE_FETCH_FAIL", e.toString())
            bump()
        }
        return backoff(netPrice.fails)
    }

    private var startedAt = 0L
    fun start(scope: CoroutineScope) {
        startedAt = now()
        this.scope = scope
        stateJob?.cancel(); priceJob?.cancel()
        stateJob = scope.launch {
            while (isActive) {
                if (paused || !visible) { delay(500); continue }
                val wait = pollState()
                sleepOrWake(wait)
            }
        }
        priceJob = scope.launch {
            while (isActive) {
                if (paused || !visible) { delay(500); continue }
                val wait = pollPrices()
                delay(wait)
            }
        }
        scope.launch { while (isActive) { tick(); delay(1000 - (now() % 1000)) } }
        scope.launch { socios.boot() }
        // Mientras se mira la lista de carteras, todas al día (la que está abierta ya va por su cuenta).
        scope.launch {
            while (isActive) {
                val due = view == "carteras" && visible && !paused && now() - mesas.lastAt > MESAS_POLL_MS
                if (due && (pcUrl().isNotEmpty() || now() - startedAt > 3000)) mesas.refresh()
                delay(300)
            }
        }
        scope.launch { probeBlofin() }
    }

    private var wakeFlag = false
    private suspend fun sleepOrWake(ms: Long) {
        val until = now() + ms
        while (now() < until && !wakeFlag) delay(100)
        wakeFlag = false
    }

    fun refreshNow() {
        wakeFlag = true
        scope?.launch { delay(150); pollPrices() }
    }

    // ------------------------------------------------------------ datos
    fun applyRemote(raw: JsonObject) {
        val s = Engine.ensureDefaults(raw)
        val key = "${s.o("meta").s("updatedAt")}|${s.o("workerTelemetry").s("githubRunId") ?: ""}"
        if (key == remoteKey) return
        val r = remote
        if (r != null && (s.o("meta").t("updatedAt") ?: 0) < (r.o("meta").t("updatedAt") ?: 0)) return
        val isUpdate = remoteKey != null && !raw.containsKey("live")
        remote = s; remoteKey = key
        if (liveKey != key) {
            liveKey = key
            livePrices.clear(); liveHighs.clear(); livePoints.clear()
            while (liveLogs.size > 60) liveLogs.removeAt(liveLogs.size - 1)
        }
        pushDiag("STATE_UPDATED", s.o("meta").s("updatedAt"))
        if (isUpdate) toast("Nuevo ciclo del worker recibido (${Fmt.hhmm(s.o("meta").s("updatedAt"))}).")
        render()
    }

    /** Lo que en la web hace render(): recalcula y actualiza el recorrido de las fichas. */
    fun render() {
        if (remote == null) { bump(); return }
        val v = computeView()
        lastView = v
        updatePriceHist(v)
        bump()
    }

    fun cfg(): JsonObject = merge(toJson(mapOf("stopLossPct" to 0.08, "trailActivatePct" to 0.15, "trailRetracePct" to 0.1, "feePct" to 0.0035,
        "slippagePct" to 0.004, "allocPct" to 0.1, "maxOpenPositions" to 3, "minVolume1hUsd" to 40000, "minLiquidityUsd" to 25000,
        "stormWindowSize" to 20, "stormExitWinRate" to 0.6, "drawdownLimitPct" to 0.1)) as JsonObject, remote.o("meta").o("config"))

    fun allPositions(): List<JsonObject> = remote?.let { it.objs("positions") + it.objs("fictionalPositions") } ?: emptyList()

    fun posRules(p: JsonObject): JsonObject = merge(cfg(), p.o("rules"))

    fun livePosition(p: JsonObject): LivePos {
        val c = posRules(p)
        val addr = (p.s("pairAddress") ?: "").lowercase()
        val lp = livePrices[addr]
        val price = lp?.p ?: p.n("lastPrice")
        val high = maxOf(p.n("highPrice"), liveHighs[addr] ?: 0.0, price)
        val value = p.n("qty") * price * (1 - c.n("slippagePct")) * (1 - c.n("feePct"))
        val pnl = value - p.n("cost")
        val pct = if (p.n("cost") != 0.0) (pnl / p.n("cost")) * 100 else 0.0
        val trailing = p.b("trailingActive") || high >= p.n("entryPrice") * (1 + c.n("trailActivatePct"))
        val stopLvl = p.n("entryPrice") * (1 - c.n("stopLossPct"))
        val trailLvl = high * (1 - c.n("trailRetracePct"))
        var status = if (trailing) "TRAILING" else "ABIERTA"
        if (!trailing && price <= stopLvl) status = "STOP PEND."
        if (trailing && price <= trailLvl) status = "TRAIL PEND."
        return LivePos(p, price, lp?.t, high, value, pnl, pct, trailing, stopLvl, trailLvl, status)
    }

    fun cashOf(s: JsonObject): Double {
        val cap = s.o("capital")
        return if (cap.has("cash")) cap.n("cash") else cap.n("current") - cap.n("investedMtm")
    }

    fun computeView(): View {
        val s = remote!!
        val pos = s.objs("positions").map { livePosition(it) }
        val fpos = s.objs("fictionalPositions").map { livePosition(it) }
        val hasLive = pos.any { it.liveTs != null }
        val invested = pos.sumOf { it.value }
        val cash = cashOf(s)
        val balance = if (hasLive) cash + invested else s.o("capital").n("current")
        val initial = s.o("capital").n("initial").takeIf { it != 0.0 } ?: 200.0
        val curve = equityPoints(balance)
        val peak = (listOf(s.o("capital").n("augmentedCapital")) + curve.map { it.equity }).max()
        val closed = s.objs("trades").filter { !it.b("fictional") }
        val wins = closed.filter { it.n("pnlNet") > 0 }
        val losses = closed.filter { it.n("pnlNet") <= 0 }
        val grossW = wins.sumOf { it.n("pnlNet") }
        val grossL = abs(losses.sumOf { it.n("pnlNet") })
        var maxDd = 0.0; var runPeak = Double.NEGATIVE_INFINITY
        for (p in curve) {
            runPeak = max(runPeak, p.equity)
            if (runPeak > 0) maxDd = max(maxDd, (runPeak - p.equity) / runPeak)
        }
        return View(pos, fpos, hasLive, if (hasLive) invested else s.o("capital").n("investedMtm"), cash, balance, initial, curve, peak,
            closed, wins.size, losses.size,
            if (closed.isNotEmpty()) wins.size.toDouble() / closed.size * 100 else 0.0,
            if (grossL != 0.0) grossW / grossL else (if (grossW != 0.0) Double.POSITIVE_INFINITY else null),
            if (closed.isNotEmpty()) closed.sumOf { it.n("pnlNet") } / closed.size else null,
            maxDd * 100,
            s.o("counters").n("feesUsd") + s.o("counters").n("slippageUsd"))
    }

    fun equityPoints(balanceNow: Double): List<Pt> {
        val s = remote!!
        val fl = s.o("capital").n("protectionFloor")
        val pts = ArrayList<Pt>()
        for (p in s.objs("equityCurve")) {
            val t = p.t("time") ?: continue
            pts.add(Pt(t, p.n("equity"), p.n("protectionFloor").takeIf { it != 0.0 } ?: fl, false))
        }
        val lastT = pts.lastOrNull()?.t ?: 0
        val extra = (livePoints + secPoints).filter { it.t > lastT }.sortedBy { it.t }
        for (lp in extra) pts.add(Pt(lp.t, lp.p, fl, true))
        if (pts.isEmpty()) pts.add(Pt(now(), balanceNow, fl, true))
        return pts
    }

    fun addLivePoint(t: Long) {
        val r = remote ?: return
        val pos = r.objs("positions").map { livePosition(it) }
        if (pos.none { it.liveTs != null }) return
        val eq = ((cashOf(r) + pos.sumOf { it.value }) * 100).roundToLong() / 100.0
        livePoints.add(Px(t, eq))
        if (livePoints.size > 1500) livePoints.subList(0, livePoints.size - 1500).clear()
    }

    private fun noteLivePrice(addr: String, prevPrice: Double?, price: Double) {
        val p = allPositions().find { (it.s("pairAddress") ?: "").lowercase() == addr } ?: return
        val lp = livePosition(p)
        val ref = prevPrice ?: p.n("lastPrice")
        val move = if (ref != 0.0) (price / ref - 1) * 100 else 0.0
        val key = "$addr:${lp.status}"
        if (lp.status.contains("PEND") && liveLogs.none { it.k == key }) {
            pushLiveLog("RISK", "${p.s("pair")}: precio ${Fmt.price(price)} ${if (lp.status == "STOP PEND.") "por debajo del stop ${Fmt.price(lp.stopLvl)}" else "por debajo del trailing ${Fmt.price(lp.trailLvl)}"}. El worker la cerrará en su próximo ciclo.", "WARN", key)
        } else if (abs(move) >= 0.5) {
            pushLiveLog("LIVE", "${p.s("pair")} ${Fmt.price(ref)} → ${Fmt.price(price)} (${Fmt.sgn(move)}${Fmt.f1(move)} %) · ${Fmt.sgn(lp.pct)}${Fmt.f1(lp.pct)} % desde entrada", "INFO", null)
        }
    }

    private fun pushLiveLog(agent: String, message: String, level: String, k: String?) {
        val t = now()
        liveLogs.add(0, LogL(java.time.Instant.ofEpochMilli(t).toString(), t, agent, level, message, k))
        while (liveLogs.size > 150) liveLogs.removeAt(liveLogs.size - 1)
    }

    fun mergedLogs(): List<LogL> {
        val r = remote ?: return emptyList()
        val rl = r.objs("logs").map { l ->
            val ts = l.s("timestamp") ?: ""
            LogL(ts, Fmt.parseTime(ts) ?: 0, l.s("agent") ?: "", l.s("level") ?: "INFO", l.s("message") ?: "")
        }
        return (liveLogs + pc.lines + rl).sortedByDescending { it.ms }
    }

    fun dexLookup(): (JsonObject) -> String {
        val map = HashMap<String, String>()
        for (p in allPositions()) { val a = p.s("pairAddress"); val d = p.s("dexId"); if (!a.isNullOrEmpty() && !d.isNullOrEmpty()) map[a] = d }
        for (c in remote.o("workerTelemetry").objs("candidateSample")) { val a = c.s("pairAddress"); val d = c.s("dexId"); if (!a.isNullOrEmpty() && !d.isNullOrEmpty()) map[a] = d }
        return { x -> x.s("dexId")?.takeIf { it.isNotEmpty() } ?: map[x.s("pairAddress") ?: ""] ?: "otro" }
    }

    fun dayStats(v: View): DayStats {
        val s = remote!!
        val t0 = Fmt.startOfToday(now())
        val curve = s.objs("equityCurve").mapNotNull { p -> p.t("time")?.let { Px(it, p.n("equity")) } }
        val before = curve.filter { it.t < t0 }
        val startEq = if (before.isNotEmpty()) before.last().p else (if (curve.isNotEmpty()) curve[0].p else v.initial)
        val rs = s.o("meta").t("rangeStart")
        val startIsInitial = before.isEmpty() && (curve.isEmpty() || (rs != null && rs >= t0))
        val base = if (startIsInitial) v.initial else startEq
        val today = v.closed.filter { (it.t("time") ?: Long.MIN_VALUE) >= t0 }
        val realized = today.sumOf { it.n("pnlNet") }
        val unrealized = v.pos.sumOf { it.pnl }
        val wins = today.count { it.n("pnlNet") > 0 }
        var best: JsonObject? = null; var worst: JsonObject? = null
        for (t in today) {
            if (best == null || t.n("pnlNet") > best.n("pnlNet")) best = t
            if (worst == null || t.n("pnlNet") < worst.n("pnlNet")) worst = t
        }
        val pnl = v.balance - base
        return DayStats(base, pnl, if (base != 0.0) pnl / base * 100 else 0.0, realized, unrealized, today.size, wins, best, worst)
    }

    private fun updatePriceHist(v: View) {
        val t = srvNow()
        for (p in v.pos + v.fpos) {
            val k = (p.p.s("pairAddress") ?: p.id).lowercase()
            val t0 = p.p.t("openedAt") ?: t
            val ticks = p.p.a("ticks")
            val saved = ticks.takeLast(120).map { e -> val a = e.a(); Px(t0 + a.getOrNull(0).n().toLong(), p.entry * (1 + a.getOrNull(1).n() / 100)) }
            if (saved.size > 1 && (priceHist[k] == null || priceHist[k]!!.size < saved.size)) priceHist[k] = saved.toMutableList()
            val h = priceHist.getOrPut(k) { mutableListOf(Px(t0, p.entry)) }
            val last = h.last()
            if (p.livePrice != 0.0 && (t - last.t > 2000 || last.p != p.livePrice)) h.add(Px(t, p.livePrice))
            if (h.size > 120) h.subList(1, h.size - 119).clear()
        }
    }

    private fun saleRow(t: JsonObject, id: Int, dexOf: (JsonObject) -> String): OpRow {
        val st = if (t.b("fictional")) "SOMBRA" else when (t.s("exitReason")) { "STOP_LOSS" -> "STOP"; "TRAILING_STOP" -> "TRAILING"; "MAX_HOLD" -> "TOPE"; "MANUAL" -> "MANUAL"; else -> "CERRADA" }
        return OpRow(id, t.t("time"), t.s("symbol") ?: (t.s("pair") ?: "").split("/")[0], t.s("url"), dexOf(t),
            t.n("entryAmount"), t.n("pnlNet"), t.n("pnlPct"), t.n("fees") + t.n("slippage"), st, false, t.s("id") ?: "",
            "${t.s("ruleLabel")?.takeIf { it.isNotEmpty() }?.let { "Regla $it · " } ?: ""}${t.s("reason") ?: ""}${t.t("openedAt")?.let { " · comprada ${Fmt.whenTxt(it, now())}" } ?: ""}", isStar(t))
    }

    /** Las últimas 10, sin filtros: primero lo que sigue abierto y después las ventas, de la más nueva a la más antigua. */
    fun lastOps(v: View): Pair<List<OpRow>, String> {
        val dexOf = dexLookup()
        val closed = remote!!.objs("trades")
        val open = (v.pos + v.fpos).mapIndexed { i, p ->
            OpRow(closed.size + i + 1, p.p.t("openedAt"), p.symbol, p.p.s("url"), dexOf(p.p), p.cost, p.pnl, p.pct,
                p.p.n("feeIn") + p.p.n("slippageIn"), if (p.fictional) "SOMBRA" else p.status, true, p.id,
                if (p.status.contains("PEND"))
                    "${if (p.status == "STOP PEND.") "Precio ${Fmt.price(p.livePrice)} bajo el stop ${Fmt.price(p.stopLvl)}" else "Precio ${Fmt.price(p.livePrice)} bajo el trailing ${Fmt.price(p.trailLvl)}"} · cierre en el próximo ciclo del worker."
                else "${p.ruleLabel?.let { "Regla $it · " } ?: ""}Entrada ${Fmt.price(p.entry)} · ahora ${Fmt.price(p.livePrice)}${if (p.liveTs != null) " (en vivo)" else ""} · máx ${Fmt.price(p.high)} · ${if (p.trailing) "trailing ${Fmt.price(p.trailLvl)}" else "stop ${Fmt.price(p.stopLvl)}"}", p.star)
        }
        val rows = (open + closed.take(LAST_OPS).mapIndexed { i, t -> saleRow(t, closed.size - i, dexOf) }).take(LAST_OPS)
        val total = open.size + closed.size
        return rows to if (total > rows.size) "ÚLTIMAS ${rows.size} DE $total" else "$total EN TOTAL"
    }

    /** Todas las ventas que guarda el bot, de la más reciente a la más antigua. */
    fun sales(): List<OpRow> {
        val all = remote.objs("trades"); val dexOf = dexLookup()
        return all.mapIndexed { i, t -> t to all.size - i }.filter { !it.first.b("fictional") }.sortedByDescending { it.first.t("time") ?: 0L }.map { (t, id) -> saleRow(t, id, dexOf) }
    }

    fun tick() {
        val t = srvNow()
        nowTick = t
        val r = remote; val lv = lastView
        if (r != null && lv != null && visible) {
            secPoints.add(Px(t, (lv.balance * 100).roundToLong() / 100.0))
            if (secPoints.size > 8 * 3600) secPoints.subList(0, secPoints.size - 8 * 3600).clear()
            val ec = r.objs("equityCurve")
            val lastT = ec.lastOrNull()?.t("time") ?: 0
            while (secPoints.isNotEmpty() && secPoints[0].t <= lastT) secPoints.removeAt(0)
            lv.curve = equityPoints(lv.balance)
        }
    }

    fun nextWorkerSlot(t: Long): Long {
        val z = java.time.ZonedDateTime.ofInstant(java.time.Instant.ofEpochMilli(t), Fmt.zone)
        for (i in 0 until 3) for (m in listOf(7, 37)) {
            val c = z.plusHours(i.toLong()).withMinute(m).withSecond(0).withNano(0).toInstant().toEpochMilli()
            if (c > t) return c
        }
        return t + 30 * 60_000
    }

    // ------------------------------------------------------------ acciones
    fun setPausedTo(p: Boolean) { paused = p; if (!p) refreshNow(); bump() }

    fun canTrade() = pcLive() && store.token.isNotEmpty()
    /** Botones de comprar, vender y encender: solo en la mesa de verdad (la simulación la copia). */
    fun canAct() = canTrade() && deskMode == "main"

    fun deviceLabel() = "móvil · app"

    fun pcControl(action: String) {
        val base = pcUrl(); val token = store.token
        if (base.isEmpty() || !pcLive()) { toast("El PC de casa no responde ahora mismo."); return }
        if (ownMode()) { toast("Esta mesa es una simulación automática: no tiene botones."); return }
        if (waitMode()) { toast("Esta mesa se enciende y se apaga con «Con ${Fmt.f0(mainCap)} $»."); return }
        if (ferMode()) { toast("La mesa Fer se enciende y se apaga con su propio botón: arriba, en «Qué hace»."); return }
        if (simMode()) { toast("La simulación con ${Fmt.f0(simCapital())} $ no tiene botones propios: copia la de ${Fmt.f0(mainCap)} $."); return }
        if (token.isEmpty()) { openRules(); pcFeedback = "Escribe la clave del PC para usar los botones del bot."; return }
        pc.busy = true; bump()
        scope?.launch {
            try {
                val res = Net.call("POST", "$base/api/control", mapOf("action" to action, "device" to deviceLabel()), token)
                if (res.status == 401) { toast("Clave del PC incorrecta. Revísala en ⚙ Configuración."); openRules() }
                else if (!res.ok) toast(res.err())
                else {
                    pc.info = merge(pc.info, res.body); pc.etag = null
                    toast(when (action) {
                        "pause" -> "Bot apagado: no comprará nada; vigila lo abierto hasta venderlo."
                        "resume" -> "Bot encendido: busca candidatas ahora mismo."
                        "storm-exit" -> "Tormenta terminada a mano: vuelven las compras simuladas."
                        else -> "Búsqueda lanzada en el PC."
                    })
                }
                pushDiag("PC_CONTROL", "$action ${res.status}")
            } catch (e: Exception) {
                toast("No se pudo contactar con el PC. Prueba de nuevo en un momento.")
                pushDiag("PC_CONTROL_FAIL", e.toString())
            } finally { pc.busy = false; refreshNow(); bump() }
        }
    }

    /** Enciende o apaga la mesa que se mira (Fer o memecoins grandes); la de verdad no cambia. */
    fun toggleBig() {
        val isFer = ferMode()
        val b = (if (isFer) fer else big) ?: return
        val name = if (isFer) "Mesa Fer" else "Memecoins grandes"
        if (bigBusy) return
        if (!canTrade()) { toast("El PC de casa no responde ahora mismo."); return }
        bigBusy = true
        scope?.launch {
            try {
                val res = Net.call("POST", "${pcUrl()}/api/control?desk=${if (isFer) "fer" else "grandes"}", mapOf("action" to if (b.b("paused")) "resume" else "pause", "device" to deviceLabel()), store.token)
                if (!res.ok) toast(res.err())
                else {
                    val paused = res.body.b("paused")
                    val upd = b.with("paused" to paused, "since" to (b.s("since") ?: if (paused) null else res.body.s("pausedChangedAt")))
                    if (isFer) fer = upd else big = upd
                    pc.etag = null
                    toast(if (paused) "$name apagada: no compra; vigila lo abierto hasta venderlo." else "$name encendida (simulación).")
                }
            } catch (e: Exception) {
                toast("No se pudo contactar con el PC. Prueba de nuevo en un momento.")
                pushDiag("BIG_TOGGLE_FAIL", e.toString())
            } finally { bigBusy = false; refreshNow(); bump() }
        }
    }

    fun launchWorker() {
        if (store.ghRepo.isBlank() || store.ghToken.isBlank()) { openRules(); ghFeedback = "Guarda el repo y un token para poder lanzar el worker desde aquí."; return }
        scope?.launch {
            try {
                val res = Net.call("POST", "https://api.github.com/repos/${store.ghRepo}/actions/workflows/${store.ghWorkflow}/dispatches",
                    mapOf("ref" to "main"), store.ghToken, mapOf("Accept" to "application/vnd.github+json", "X-GitHub-Api-Version" to "2022-11-28"))
                if (res.status == 204 || res.ok) toast("Ciclo lanzado en GitHub Actions. Los datos nuevos aparecerán solos en 1–2 minutos.")
                else toast("GitHub respondió HTTP ${res.status}. Revisa el token en ⚙ Configuración.")
            } catch (_: Exception) { toast("No se pudo contactar con GitHub. Prueba de nuevo en un momento.") }
        }
    }

    fun openRules() {
        pcFeedback = if (pcLive()) "Conectado con ${pc.info.s("host")} (${pcUrl()})." else if (pcUrl().isNotEmpty()) "El PC no responde en ${pcUrl()}." else "El PC no ha publicado todavía su dirección."
        rulesOpen = true
    }

    fun savePc(token: String, url: String) {
        store.token = token.trim(); store.url = url.trim()
        pc.etag = null
        pcFeedback = "Guardado en este móvil (cifrado)."
        refreshNow()
    }

    fun resetPc() { pc.etag = null; pc.info = null; pc.consoleAfter = 0; pc.lines.clear(); refreshNow() }

    // ---- ficha de una operación
    /** kind: "pos" y "blofin" (abiertas, a pantalla completa con 24 h de velas) o "trade" (cerrada). */
    fun openPos(id: String, kind: String = "pos") {
        pm.zoom = ChartZoom(); pm.tf = if (kind == "trade") 1 else 5
        pm.id = id; pm.kind = kind; pm.trade = null; pm.armed = null; pm.explainError = null; pm.amount = ""
        if (kind == "trade") loadTrade(id)
        bump()
    }
    fun closePos() { pm.id = null }

    private fun loadTrade(id: String) {
        if (!canTrade()) return
        scope?.launch {
            try {
                val r = Net.call("GET", "${pcUrl()}/api/trade?id=${java.net.URLEncoder.encode(id, "UTF-8")}${deskQuery(false)}", token = store.token)
                if (pm.id != id) return@launch
                pm.trade = if (r.ok) r.body else JsonObject(mapOf("error" to kotlinx.serialization.json.JsonPrimitive(r.err())))
                if (r.ok && !r.body.has("explanation") && r.body.o("ai").b("configured")) explainTrade(false)
            } catch (_: Exception) {
                if (pm.id == id) pm.trade = JsonObject(mapOf("error" to kotlinx.serialization.json.JsonPrimitive("El PC no responde ahora mismo.")))
            }
        }
    }

    fun explainTrade(force: Boolean) {
        val id = pm.id ?: return
        if (pm.explaining) return
        pm.explaining = true
        scope?.launch {
            try {
                val r = Net.call("POST", "${pcUrl()}/api/trade/explain${deskQuery(true)}", mapOf("id" to id, "force" to force), store.token, timeoutMs = 45000)
                val tr = pm.trade
                if (pm.id != id || tr == null) return@launch
                if (r.ok) { pm.trade = tr.with("explanation" to r.body.o("explanation"), "ai" to merge(tr.o("ai"), r.body.o("ai"))); pm.explainError = null }
                else pm.explainError = r.err()
            } catch (_: Exception) {
                if (pm.trade != null) pm.explainError = "No hubo respuesta a tiempo. Prueba otra vez."
            } finally { pm.explaining = false }
        }
    }

    fun saveGeminiKey(key: String) {
        if (key.isBlank()) { toast("Pega la clave de Gemini."); return }
        scope?.launch {
            try {
                val r = Net.call("POST", "${pcUrl()}/api/admin/gemini", mapOf("apiKey" to key.trim()), store.token)
                if (!r.ok) { toast(r.err()); return@launch }
                toast("Clave de Gemini guardada en el PC.")
                pm.trade?.let { pm.trade = it.with("ai" to merge(it.o("ai"), r.body)); explainTrade(true) }
            } catch (_: Exception) { toast("No se pudo contactar con el PC.") }
        }
    }

    fun posOrder(act: String) {
        val id = pm.id ?: return
        if (pm.busy) return
        if (pm.armed != act) {
            pm.armed = act
            pm.armJob?.cancel()
            pm.armJob = scope?.launch { delay(4000); pm.armed = null }
            return
        }
        pm.armJob?.cancel(); pm.armed = null
        val body = HashMap<String, Any?>(mapOf("id" to id, "device" to deviceLabel()))
        if (act == "buy") {
            val amt = pm.amount.replace(",", ".").toDoubleOrNull() ?: 0.0
            if (!(amt >= 1)) { toast("Escribe cuánto comprar (mínimo 1 $)."); return }
            body["action"] = "buy"; body["amount"] = amt
        } else { body["action"] = "sell"; body["fraction"] = act.split("-")[1].toDouble() }
        pm.busy = true
        scope?.launch {
            try {
                val res = Net.call("POST", "${pcUrl()}/api/position", body, store.token, timeoutMs = 20000)
                if (res.status == 401) toast("Clave o sesión incorrecta. Revísala en ⚙ Configuración o vuelve a entrar.")
                else if (!res.ok) toast(res.err())
                else toast("${res.body.s("message") ?: "Orden hecha"} (simulado).")
            } catch (_: Exception) {
                toast("No se pudo contactar con el PC. Mira la ficha antes de repetir: puede que la orden sí llegara.")
            } finally { pm.busy = false; pc.etag = null; refreshNow() }
        }
    }
}
