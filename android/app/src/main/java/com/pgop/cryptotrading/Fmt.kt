package com.pgop.cryptotrading

import java.math.BigDecimal
import java.math.RoundingMode
import java.time.Instant
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.time.format.TextStyle
import java.util.Locale
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.log10
import kotlin.math.roundToLong

/** Formato de números y horas idéntico al de la web (Intl es-ES). */
object Fmt {
    val ES: Locale = Locale("es", "ES")
    var zone: ZoneId = ZoneId.systemDefault()

    /** Intl.NumberFormat("es-ES"): coma decimal, punto de miles solo desde 5 cifras. */
    fun num(v: Double, minFrac: Int, maxFrac: Int): String {
        if (v.isNaN()) return "NaN"
        if (v.isInfinite()) return if (v > 0) "∞" else "-∞"
        val neg = v < 0 || (v == 0.0 && 1.0 / v < 0)
        var bd = BigDecimal(abs(v).toString()).setScale(maxFrac, RoundingMode.HALF_UP)
        var s = bd.toPlainString()
        var intPart = s.substringBefore('.')
        var frac = if (s.contains('.')) s.substringAfter('.') else ""
        while (frac.length > minFrac && frac.endsWith("0")) frac = frac.dropLast(1)
        if (intPart.length >= 5) {
            val sb = StringBuilder()
            for ((i, c) in intPart.withIndex()) {
                if (i > 0 && (intPart.length - i) % 3 == 0) sb.append('.')
                sb.append(c)
            }
            intPart = sb.toString()
        }
        return (if (neg) "-" else "") + intPart + (if (frac.isNotEmpty()) ",$frac" else "")
    }

    fun f2(v: Double) = num(v, 2, 2)
    fun f1(v: Double) = num(v, 1, 1)
    fun f0(v: Double) = num(v, 0, 0)
    fun f0(v: Int) = num(v.toDouble(), 0, 0)
    fun sgn(v: Double) = if (v >= 0) "+" else ""
    fun usd(v: Double) = "${f2(v)} $"
    fun sUsd(v: Double) = "${sgn(v)}${f2(v)} $"
    fun sPct(v: Double) = "${sgn(v)}${f2(v)} %"

    private fun zdt(ms: Long) = ZonedDateTime.ofInstant(Instant.ofEpochMilli(ms), zone)
    private val HMS = DateTimeFormatter.ofPattern("HH:mm:ss")
    private val HM = DateTimeFormatter.ofPattern("HH:mm")
    fun hhmmss(ms: Long) = zdt(ms).format(HMS)
    fun hhmm(ms: Long) = zdt(ms).format(HM)
    fun hhmmss(iso: String?) = parseTime(iso)?.let { hhmmss(it) } ?: "Invalid Date"
    fun hhmm(iso: String?) = parseTime(iso)?.let { hhmm(it) } ?: "Invalid Date"

    /** "jueves, 17 de diciembre" */
    fun longDay(ms: Long): String {
        val d = zdt(ms)
        return "${d.dayOfWeek.getDisplayName(TextStyle.FULL, ES)}, ${d.dayOfMonth} de ${d.month.getDisplayName(TextStyle.FULL_STANDALONE, ES).lowercase(ES)}"
    }
    /** "17 dic" */
    fun shortDay(ms: Long): String {
        val d = zdt(ms)
        val m = d.month.getDisplayName(TextStyle.SHORT, ES).lowercase(ES).trimEnd('.')
        return "${d.dayOfMonth} $m"
    }
    /** Hora de una operación; si no es de hoy, con el día delante: "27 dic 10:39". */
    fun whenTxt(ms: Long?, now: Long): String = if (ms == null) "–" else if (ms >= startOfToday(now)) hhmm(ms) else "${shortDay(ms)} ${hhmm(ms)}"
    fun startOfToday(now: Long): Long = zdt(now).toLocalDate().atStartOfDay(zone).toInstant().toEpochMilli()

    fun parseTime(v: Any?): Long? {
        return when (v) {
            null -> null
            is Number -> v.toLong()
            is String -> {
                if (v.isBlank()) null
                else try { Instant.parse(v).toEpochMilli() } catch (_: Exception) {
                    try { java.time.OffsetDateTime.parse(v).toInstant().toEpochMilli() } catch (_: Exception) {
                        try { java.time.LocalDateTime.parse(v).atZone(zone).toInstant().toEpochMilli() } catch (_: Exception) { null }
                    }
                }
            }
            else -> null
        }
    }

    /** fmtPrice de la web: ≥1 con 4 decimales; si no, 4 cifras significativas (toPrecision). */
    fun price(p: Double): String {
        val v = p
        if (v == 0.0 || v.isNaN()) return "0"
        if (v >= 1) return BigDecimal(v).setScale(4, RoundingMode.HALF_UP).toPlainString()
        return toPrecision(v, 4)
    }

    fun toPrecision(v: Double, p: Int): String {
        if (v == 0.0) return "0.000".take(p + 1)
        val neg = v < 0
        val a = abs(v)
        var e = floor(log10(a)).toInt()
        var bd = BigDecimal(a).round(java.math.MathContext(p, RoundingMode.HALF_UP))
        // el redondeo puede subir de orden (9.9996 -> 10.00)
        e = bd.precision() - bd.scale() - 1
        val out = if (e < -6 || e >= p) {
            val m = bd.movePointLeft(e).setScale(p - 1, RoundingMode.HALF_UP).toPlainString()
            "$m" + "e" + (if (e < 0) "-" else "+") + abs(e)
        } else {
            bd.setScale(maxOf(0, p - 1 - e), RoundingMode.HALF_UP).toPlainString()
        }
        return (if (neg) "-" else "") + out
    }

    fun ago(ms: Long): String {
        val s = maxOf(0L, (ms / 1000.0).roundToLong())
        if (s < 60) return "$s s"
        val m = (s / 60.0).roundToLong()
        if (m < 60) return "$m min"
        return "${m / 60} h ${m % 60} min"
    }

    fun toFixed(v: Double, d: Int): String = BigDecimal(v).setScale(d, RoundingMode.HALF_UP).toPlainString()
}
