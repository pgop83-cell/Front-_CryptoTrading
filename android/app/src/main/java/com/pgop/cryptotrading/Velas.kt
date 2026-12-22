package com.pgop.cryptotrading

import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive
import kotlin.math.max
import kotlin.math.min

/** De dónde salen las velas de una posición: "gt" (pool de Solana) o "blofin" (contrato). */
data class Src(val kind: String, val key: String)
class Trend(val label: String, val pct: Double?)

/**
 * Velas de mercado de las últimas 24 horas y tendencias (velas.js de la web).
 * GeckoTerminal corta con muy pocas peticiones seguidas: las de 5 min llegan en una sola llamada,
 * las de 1 min solo se piden si se eligen, y entre llamadas se espera.
 */
class Velas(private val d: Desk) {
    class Entry { var rows: List<Candle> = emptyList(); var at = 0L; var state = "cargando"; var fails = 0; var busy = false; var retryAt = 0L }
    private val store = HashMap<String, Entry>()
    private var gtNext = 0L

    fun get(src: Src, tf: Int, from: Long): Entry {
        val base = baseOf(tf)
        val e = store.getOrPut("${src.kind}|${src.key}|$base") { Entry() }
        val t = d.now()
        val scope = d.scope
        if (scope != null && !e.busy && t >= e.retryAt && t - e.at > REFRESH_MS) {
            e.busy = true
            scope.launch {
                try {
                    val rows = fetch(src, base, from) { part -> if (e.rows.isEmpty()) { e.rows = part; d.bump() } }
                    val first = rows.firstOrNull()?.t ?: Long.MAX_VALUE
                    // Un refresco incompleto no borra las velas antiguas que ya se tenían.
                    e.rows = e.rows.filter { it.t < first } + rows
                    e.at = d.now(); e.fails = 0; e.state = "ok"
                } catch (x: kotlinx.coroutines.CancellationException) { throw x }
                catch (_: Exception) {
                    e.fails++
                    e.retryAt = d.now() + min(120_000L, 10_000L shl min(4, e.fails - 1))
                    if (e.rows.isEmpty()) e.state = "error"
                } finally { e.busy = false; d.bump() }
            }
        }
        return e
    }

    private suspend fun fetch(src: Src, base: Int, from: Long, onPart: (List<Candle>) -> Unit): List<Candle> {
        if (src.kind == "blofin") {
            val r = Net.call("GET", "https://openapi.blofin.com/api/v1/market/candles?instId=${enc(src.key)}&bar=${base}m&limit=${if (base == 1) 1440 else 1000}", timeoutMs = 15000)
            if (!r.ok || r.body.s("code") != "0") throw IllegalStateException("sin velas")
            return parseRows(r.body, listOf("data"), 1)
        }
        val rows = gtPage(src.key, base, null)
        // 1000 velas de 1 min son 16 h 40 min: hace falta una segunda página para llegar a 24 h.
        if (base == 1 && rows.size > 500 && rows[0].t > from) {
            onPart(rows)
            try { val old = gtPage(src.key, base, rows[0].t / 1000); return old.filter { it.t < rows[0].t } + rows }
            catch (x: kotlinx.coroutines.CancellationException) { throw x }
            catch (_: Exception) { }
        }
        return rows
    }

    private suspend fun gtPage(pool: String, base: Int, before: Long?): List<Candle> {
        val wait = gtNext - d.now()
        gtNext = max(d.now(), gtNext) + GAP_MS
        if (wait > 0) delay(wait)
        val r = Net.call("GET", "https://api.geckoterminal.com/api/v2/networks/solana/pools/${enc(pool)}/ohlcv/minute?aggregate=$base&limit=1000&currency=usd&token=base${before?.let { "&before_timestamp=$it" } ?: ""}", timeoutMs = 15000)
        if (!r.ok) throw IllegalStateException("HTTP ${r.status}")
        return parseRows(r.body, listOf("data", "attributes", "ohlcv_list"), 1000)
    }

    companion object {
        const val DAY = 24 * 3600_000L
        const val REFRESH_MS = 5 * 60_000L
        const val GAP_MS = 8000L
        private fun enc(s: String) = java.net.URLEncoder.encode(s, "UTF-8")
        fun baseOf(tf: Int) = if (tf < 5) 1 else 5

        /** Lista [[hora, o, h, l, c, …]] en `path`, de más antigua a más nueva y sin repetidas. */
        fun parseRows(body: JsonObject, path: List<String>, mult: Long): List<Candle> {
            var o: JsonObject? = body
            for (k in path.dropLast(1)) o = o.o(k)
            val m = java.util.TreeMap<Long, Candle>()
            for (r in o.a(path.last())) {
                val v = r.a().map { it.jsonPrimitive.contentOrNull?.toDoubleOrNull() ?: 0.0 }
                if (v.size < 5 || v.take(5).any { !(it > 0) }) continue
                val t = v[0].toLong() * mult
                m[t] = Candle(t / 60000, t, v[1], v[2], v[3], v[4])
            }
            return m.values.toList()
        }

        /** Mercado + lo que sabe la pantalla, en velas de tf minutos desde `from` y sin huecos. */
        fun build(rows: List<Candle>, local: List<Candle>, tf: Int, from: Long, to: Long): List<Candle> {
            val base = baseOf(tf) * 60000L; val step = tf * 60000L
            val lastMarket = rows.lastOrNull()?.t ?: Long.MIN_VALUE
            val out = java.util.TreeMap<Long, Candle>()
            fun put(k: Candle) {
                val t = k.t.floorDiv(step) * step
                val b = out[t]
                if (b == null) out[t] = Candle(t / 60000, t, k.o, k.h, k.l, k.c)
                else { b.h = max(b.h, k.h); b.l = min(b.l, k.l); b.c = k.c }
            }
            for (k in rows) if (k.t + base > from) put(k)
            for (k in local) if (k.t >= lastMarket && k.t + 60000 > from) put(k)
            if (out.isEmpty()) return emptyList()
            val full = ArrayList<Candle>()
            val end = max(out.lastKey(), to.floorDiv(step) * step)
            var t = out.firstKey(); var prev = out[t]!!
            while (t <= end) {
                prev = out[t] ?: Candle(t / 60000, t, prev.c, prev.c, prev.c, prev.c)
                full.add(prev); t += step
            }
            return full
        }

        /** Media móvil exponencial de los cierres; null hasta tener `len` velas. */
        fun ema(ks: List<Candle>, len: Int): List<Double?> {
            val k = 2.0 / (len + 1); var v = 0.0
            return ks.mapIndexed { i, c ->
                if (i < len) { v += c.c / len; if (i == len - 1) v else null } else { v = c.c * k + v * (1 - k); v }
            }
        }

        /** Recta que mejor ajusta los cierres: valor = a + b·i. */
        fun fitLine(ks: List<Candle>): Pair<Double, Double>? {
            val n = ks.size
            if (n < 5) return null
            var sx = 0.0; var sy = 0.0; var sxy = 0.0; var sxx = 0.0
            ks.forEachIndexed { i, c -> sx += i; sy += c.c; sxy += i * c.c; sxx += i.toDouble() * i }
            val b = (n * sxy - sx * sy) / (n * sxx - sx * sx)
            return (sy - b * sx) / n to b
        }

        /** Cambio del precio en 1 h, 6 h y 24 h; null si no hay velas de tan atrás. */
        fun trends(ks: List<Candle>, price: Double, now: Long): List<Trend> = listOf(1, 6, 24).map { h ->
            val t = now - h * 3600_000L
            val step = if (ks.size > 1) ks[1].t - ks[0].t else 60000L
            val ref = ks.lastOrNull { it.t <= t }?.c ?: ks.firstOrNull()?.takeIf { it.t - t <= step }?.o
            Trend("$h H", if (ref != null && price > 0) (price / ref - 1) * 100 else null)
        }
    }
}
