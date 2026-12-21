package com.pgop.cryptotrading

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive

/** Datos derivados (equivalen a computeView / livePosition de app.js). */
data class Pt(val t: Long, val equity: Double, val floor: Double, val live: Boolean)
data class Px(val t: Long, val p: Double)
data class LogL(val timestamp: String, val ms: Long, val agent: String, val level: String, val message: String, val k: String? = null)

class LivePos(
    val p: JsonObject,
    val livePrice: Double, val liveTs: Long?, val high: Double, val value: Double, val pnl: Double, val pct: Double,
    val trailing: Boolean, val stopLvl: Double, val trailLvl: Double, val status: String
) {
    val id get() = p.s("id") ?: ""
    val fictional get() = p.b("fictional")
    val symbol get() = p.s("symbol") ?: (p.s("pair") ?: "").split("/")[0]
    val pair get() = p.s("pair")
    val cost get() = p.n("cost")
    val entry get() = p.n("entryPrice")
    val ruleLabel get() = p.s("ruleLabel")?.takeIf { it.isNotEmpty() }
    val star get() = isStar(p)
}

/** ⭐: compra hecha por la regla estricta (la prioritaria). Igual que isStar() de la web. */
fun isStar(x: JsonObject?): Boolean = x != null && x.s("ruleId") == "estricta"
fun starred(name: String, x: JsonObject?) = if (isStar(x)) "⭐ $name" else name

class View(
    val pos: List<LivePos>, val fpos: List<LivePos>, val hasLive: Boolean, val invested: Double, val cash: Double,
    val balance: Double, val initial: Double, var curve: List<Pt>, val peak: Double,
    val closed: List<JsonObject>, val wins: Int, val losses: Int, val winRate: Double,
    val profitFactor: Double?, val expectancy: Double?, val maxDd: Double, val costs: Double
)

class OpRow(
    val id: Int, val opened: Long?, val sym: String, val url: String?, val dex: String, val invested: Double,
    val net: Double, val pct: Double, val costs: Double, val status: String, val open: Boolean, val key: String, val why: String,
    val star: Boolean = false
)

class DayStats(val base: Double, val pnl: Double, val pct: Double, val realized: Double, val unrealized: Double,
               val ops: Int, val wins: Int, val best: JsonObject?, val worst: JsonObject?)

object Engine {
    private fun defaults(base: Map<String, Any?>, cur: JsonObject?): JsonObject = merge(toJson(base) as JsonObject, cur)

    /** window.CryptoTradingEngine.ensureDefaults */
    fun ensureDefaults(raw: JsonObject): JsonObject {
        val meta0 = raw.o("meta") ?: EMPTY
        val meta = merge(meta0,
            JsonObject(mapOf(
                "appName" to JsonPrimitive(meta0.s("appName")?.takeIf { it.isNotEmpty() } ?: "CryptoTrading Autonomous Desk"),
                "version" to JsonPrimitive(meta0.s("version")?.takeIf { it.isNotEmpty() } ?: "desconocida"),
                "currency" to JsonPrimitive(meta0.s("currency")?.takeIf { it.isNotEmpty() } ?: "USD"),
                "config" to defaults(mapOf("stormWindowSize" to 20, "stormExitWinRate" to 0.6, "drawdownLimitPct" to 0.1, "importantGainPct" to 0.15, "minVolume1hUsd" to 40000), meta0.o("config"))
            )))
        val cfg = meta.o("config")
        val capital = defaults(mapOf("initial" to 200, "current" to 200, "augmentedCapital" to 200, "drawdownLimitPct" to 0.1, "protectionFloor" to 180,
            "periodPnlUsd" to 0, "periodPnlPct" to 0, "totalPnlUsd" to 0, "totalPnlPct" to 0), raw.o("capital"))
        val storm = defaults(mapOf("active" to false, "botName" to "BOT 7 (TORMENTA)",
            "windowSize" to (cfg.n("stormWindowSize").takeIf { it != 0.0 } ?: 20.0),
            "exitThreshold" to (cfg.n("stormExitWinRate").takeIf { it != 0.0 } ?: 0.6),
            "fictionalTrades" to emptyList<Any>(), "fictionalCount" to 0, "fictionalWins" to 0, "fictionalWinRate" to 0,
            "lastEvaluation" to "Operativa normal habilitada · Listo para leer DexScreener real"), raw.o("stormMode"))
        val counters = defaults(mapOf("scannedPairs" to 0, "filteredPairs" to 0, "closedTrades" to 0, "openTrades" to 0, "wins" to 0,
            "losses" to 0, "winRate" to 0, "feesUsd" to 0, "slippageUsd" to 0), raw.o("counters"))
        val agents = raw.a("agents").takeIf { it.isNotEmpty() } ?: toJson(listOf(
            mapOf("id" to "SCOUT", "name" to "SCOUT", "count" to 0, "summary" to "Escanea pares reales en DexScreener"),
            mapOf("id" to "FILTER", "name" to "FILTER", "count" to 0, "summary" to "Filtra volumen 1h >= \$40k y liquidez"),
            mapOf("id" to "ANALYST", "name" to "ANALYST", "count" to 0, "summary" to "Ordena candidatos reales por volumen 1h"),
            mapOf("id" to "EXECUTOR", "name" to "EXECUTOR", "count" to 0, "summary" to "Asigna 10% con costes y slippage"),
            mapOf("id" to "RISK", "name" to "RISK", "count" to 0, "summary" to "Stop -8% · Trailing +15% · Suelo -10%"),
            mapOf("id" to "LOGGER", "name" to "LOGGER", "count" to 1, "summary" to "Registro limpio v2.1 listo"),
            mapOf("id" to "BOT7_STORM", "name" to "BOT 7 · TORMENTA", "count" to 0, "summary" to "Ventana 20 ops ficticias · Salida >= 60%")
        )) as JsonArray
        fun arr(k: String) = (raw[k] as? JsonArray) ?: JsonArray(emptyList())
        return merge(raw, JsonObject(mapOf(
            "meta" to meta, "capital" to capital, "stormMode" to storm, "counters" to counters,
            "agents" to JsonArray(agents.toList()), "equityCurve" to arr("equityCurve"), "positions" to arr("positions"),
            "fictionalPositions" to arr("fictionalPositions"), "trades" to arr("trades"), "logs" to arr("logs")
        )))
    }
}
