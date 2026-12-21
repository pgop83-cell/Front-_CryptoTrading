package com.pgop.cryptotrading

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import kotlinx.coroutines.*
import kotlinx.serialization.json.JsonObject

/**
 * Avisos de cada compra y de cada venta, sin Claude: un servicio en primer plano consulta el estado
 * (el PC con tu clave o sesión; si no, la foto de GitHub Pages) y, por cada compra nueva, saca una
 * notificación con el par, el nivel y el importe, y por cada venta nueva, otra con la ganancia o la
 * pérdida y el importe.
 */
object TradeWatch {
    const val CH_TRADES = "trades"
    const val CH_WATCH = "watch"
    const val CH_OPENS = "opens"

    fun channels(ctx: Context) {
        if (Build.VERSION.SDK_INT < 26) return
        val nm = ctx.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CH_TRADES, "Operaciones cerradas", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "Un aviso por cada operación vendida, con la ganancia o la pérdida"
        })
        nm.createNotificationChannel(NotificationChannel(CH_OPENS, "Compras", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "Un aviso por cada compra del bot, con el par, el nivel y el importe"
        })
        nm.createNotificationChannel(NotificationChannel(CH_WATCH, "Vigilancia en segundo plano", NotificationManager.IMPORTANCE_MIN).apply {
            description = "Aviso fijo mientras la app vigila las operaciones"; setShowBadge(false)
        })
    }

    fun sync(ctx: Context) {
        val st = Store.get(ctx)
        val i = Intent(ctx, TradeWatchService::class.java)
        if (st.notifyTrades) {
            try { androidx.core.content.ContextCompat.startForegroundService(ctx, i) } catch (_: Exception) { }
        } else ctx.stopService(i)
    }

    fun tradeId(t: JsonObject) = t.s("id")?.takeIf { it.isNotEmpty() } ?: "${t.s("time")}|${t.s("pair")}"

    /** Una consulta. Devuelve la espera hasta la siguiente (ms). */
    suspend fun checkOnce(ctx: Context): Long {
        val st = Store.get(ctx)
        var state: JsonObject? = null
        var source = "pages"
        var fast = false
        if (st.token.isNotEmpty()) {
            var base = st.url.trim().trimEnd('/')
            if (base.isEmpty()) {
                try { val r = Net.call("GET", "${PAGES}state/endpoint.json?t=${System.currentTimeMillis()}"); r.body.s("url")?.let { st.lastEndpoint = it } } catch (_: Exception) {}
                base = st.lastEndpoint.trimEnd('/')
            }
            if (base.isNotEmpty()) try {
                val r = Net.call("GET", "$base/api/state", token = st.token)
                if (r.ok) { state = r.body; source = "pc:" + (r.body.o("live").o("desk").s("id") ?: st.user); fast = true }
            } catch (_: Exception) {}
        }
        if (state == null && st.user.isEmpty()) {
            // Solo el operador (o sin sesión) ve la foto pública; un socio no recibe avisos de la mesa del operador.
            try { val r = Net.call("GET", "${PAGES}state/latest.json?t=${System.currentTimeMillis()}"); if (r.ok) state = r.body } catch (_: Exception) {}
        }
        val s = state ?: return 60_000
        val trades = s.objs("trades").filter { !it.b("fictional") }
        val ids = trades.map { tradeId(it) }
        val positions = s.objs("positions").filter { !it.b("fictional") }
        val posIds = positions.map { posId(it) }
        val prevSource = st.lastSource
        if (!st.seenInit || prevSource != source || !st.seenOpensInit) {
            // Primera consulta (o cambio de fuente): lo que ya está abierto o cerrado no se avisa.
            st.seenTrades = ids.toSet(); st.seenOpens = posIds.toSet(); st.seenInit = true; st.seenOpensInit = true; st.lastSource = source
            return if (fast) 15_000 else 60_000
        }
        // Compras nuevas. Una compra que se abre y se cierra entre dos consultas también se avisa.
        val seenOpens = st.seenOpens
        val closedNow = trades.filter { tradeId(it) !in st.seenTrades }
        val freshOpens = positions.filter { posId(it) !in seenOpens } +
            closedNow.filter { t -> t.s("id")?.let { it !in seenOpens && it !in posIds } == true && (t.s("openedAt") ?: "") > (st.lastOpenAt) }
        for (p in freshOpens.sortedBy { it.s("openedAt") ?: "" }.takeLast(6)) notifyOpen(ctx, p)
        freshOpens.mapNotNull { it.s("openedAt") }.maxOrNull()?.let { if (it > st.lastOpenAt) st.lastOpenAt = it }
        positions.mapNotNull { it.s("openedAt") }.maxOrNull()?.let { if (it > st.lastOpenAt) st.lastOpenAt = it }
        // Se recuerdan las abiertas ahora y las ya avisadas (las cerradas salen de la lista para no crecer sin fin).
        st.seenOpens = (posIds + freshOpens.map { posId(it) }).toSet()
        val seen = st.seenTrades
        val fresh = trades.filter { tradeId(it) !in seen }
        // El motor guarda lo más nuevo primero: se avisa en orden de cierre.
        for (t in fresh.reversed().takeLast(6)) notifyTrade(ctx, t)
        if (fresh.isNotEmpty()) st.seenTrades = (seen + fresh.map { tradeId(it) }).let { all -> if (all.size > 600) ids.toSet() else all }
        return if (fast) 15_000 else 60_000
    }

    fun posId(p: JsonObject) = p.s("id")?.takeIf { it.isNotEmpty() } ?: "${p.s("openedAt")}|${p.s("pair")}"

    fun notifyOpen(ctx: Context, p: JsonObject) {
        if (Build.VERSION.SDK_INT >= 33 && ctx.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) return
        val open = PendingIntent.getActivity(ctx, 0, Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE)
        val text = TradeWatchPreview.openText(p)
        val n = NotificationCompat.Builder(ctx, CH_OPENS).setSmallIcon(R.drawable.ic_stat).setContentTitle(TradeWatchPreview.openTitle(p)).setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setColor(0xFF60A5FA.toInt()).setAutoCancel(true).setContentIntent(open)
            .setPriority(NotificationCompat.PRIORITY_HIGH).build()
        try { NotificationManagerCompat.from(ctx).notify(("open:" + posId(p)).hashCode(), n) } catch (_: SecurityException) {}
    }

    fun notifyTrade(ctx: Context, t: JsonObject) {
        if (Build.VERSION.SDK_INT >= 33 && ctx.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) return
        val win = t.n("pnlNet") > 0
        val title = TradeWatchPreview.title(t)
        val text = TradeWatchPreview.text(t)
        val open = PendingIntent.getActivity(ctx, 0, Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE)
        val n = NotificationCompat.Builder(ctx, CH_TRADES).setSmallIcon(R.drawable.ic_stat).setContentTitle(title).setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText("$text\n${t.s("reason") ?: ""}".trim()))
            .setColor(if (win) 0xFF4ADE80.toInt() else 0xFFF87171.toInt()).setAutoCancel(true).setContentIntent(open)
            .setPriority(NotificationCompat.PRIORITY_HIGH).build()
        try { NotificationManagerCompat.from(ctx).notify(tradeId(t).hashCode(), n) } catch (_: SecurityException) {}
    }
}

var Store.seenOpens: Set<String>
    get() = Store.raw(this).getStringSet("seenOpens", emptySet()) ?: emptySet()
    set(v) { Store.raw(this).edit().putStringSet("seenOpens", v).apply() }

var Store.seenOpensInit: Boolean
    get() = Store.raw(this).getBoolean("seenOpensInit", false)
    set(v) { Store.raw(this).edit().putBoolean("seenOpensInit", v).apply() }

/** Hora (ISO) de la compra más reciente ya vista: evita avisar compras antiguas que se cierran. */
var Store.lastOpenAt: String
    get() = Store.raw(this).getString("lastOpenAt", "") ?: ""
    set(v) { Store.raw(this).edit().putString("lastOpenAt", v).apply() }

var Store.lastSource: String
    get() = Store.raw(this).getString("lastSource", "") ?: ""
    set(v) { Store.raw(this).edit().putString("lastSource", v).apply() }

class TradeWatchService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var loop: Job? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        TradeWatch.channels(this)
        val open = PendingIntent.getActivity(this, 1, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val n: Notification = NotificationCompat.Builder(this, TradeWatch.CH_WATCH).setSmallIcon(R.drawable.ic_stat)
            .setContentTitle("CryptoTrading vigila tus operaciones").setContentText("Te avisa de cada compra y de cada venta, con el importe.")
            .setOngoing(true).setContentIntent(open).setPriority(NotificationCompat.PRIORITY_MIN).build()
        try {
            ServiceCompat.startForeground(this, 7, n, if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0)
        } catch (_: Exception) { stopSelf(); return START_NOT_STICKY }
        if (!Store.get(this).notifyTrades) { stopSelf(); return START_NOT_STICKY }
        if (loop?.isActive != true) loop = scope.launch {
            while (isActive) {
                val wait = try { TradeWatch.checkOnce(this@TradeWatchService) } catch (_: Exception) { 60_000L }
                // Con la app cerrada también se actualiza (como mucho una consulta cada 30 min).
                try { Updater.check(this@TradeWatchService) } catch (_: Exception) {}
                delay(wait)
            }
        }
        return START_STICKY
    }

    override fun onDestroy() { scope.cancel(); super.onDestroy() }
}

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED && Store.get(context).notifyTrades) TradeWatch.sync(context)
    }
}

/** Texto de los avisos (separado para poder probarlo). */
object TradeWatchPreview {
    fun openTitle(p: JsonObject): String {
        val pair = starred(p.s("pair") ?: p.s("symbol") ?: "Compra", p)
        return "🛒 Compra · $pair"
    }
    fun openText(p: JsonObject): String {
        val tier = p.s("ruleLabel")?.let { "regla $it · " } ?: ""
        val r = p.o("rules")
        val stop = r.n("stopLossPct"); val arm = r.n("trailActivatePct")
        val exits = if (stop > 0) " · stop −${Fmt.f1(stop * 100)} % · trailing desde +${Fmt.f1(arm * 100)} %" else ""
        val amount = p.n("cost").takeIf { it > 0 } ?: p.n("entryAmount")
        return "${tier}${Fmt.usd(amount)} a ${Fmt.price(p.n("entryPrice"))}$exits${p.s("openedAt")?.let { " · ${Fmt.hhmm(it)}" } ?: ""}"
    }
    fun title(t: JsonObject): String {
        val pnl = t.n("pnlNet"); val pair = starred(t.s("pair") ?: t.s("symbol") ?: "Operación", t)
        return if (pnl > 0) "✅ Ganancia ${Fmt.sUsd(pnl)} · $pair" else "🔻 Pérdida ${Fmt.f2(pnl)} $ · $pair"
    }
    fun text(t: JsonObject): String {
        val why = when (t.s("exitReason")) { "STOP_LOSS" -> "stop"; "TRAILING_STOP" -> "trailing"; "MANUAL" -> "venta manual"; "MAX_HOLD" -> "tope de velas"; else -> "cierre" }
        return "${Fmt.sgn(t.n("pnlPct"))}${Fmt.f1(t.n("pnlPct"))} % · $why · pagado ${Fmt.usd(t.n("entryAmount"))} → recibido ${Fmt.usd(t.n("exitAmount"))}${t.s("time")?.let { " · ${Fmt.hhmm(it)}" } ?: ""}"
    }
}
