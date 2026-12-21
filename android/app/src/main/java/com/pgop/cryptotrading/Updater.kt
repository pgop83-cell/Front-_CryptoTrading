package com.pgop.cryptotrading

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonObject
import okhttp3.Request
import java.io.File
import java.util.concurrent.TimeUnit

/**
 * Actualización automática de la app.
 *
 * Cada build de `main` publica en GitHub Releases la etiqueta `android-build-N` (N = versionCode)
 * como «latest». La app mira esa release al abrirse y cada 30 min desde el servicio de avisos; si N
 * es mayor que la versión instalada, baja el APK y lo instala con el PackageInstaller del sistema.
 *
 * La primera vez Android pide permiso para «instalar apps desconocidas» y una confirmación. A partir
 * de ahí la app es la instaladora de sí misma y, en Android 12 o superior, se actualiza sin preguntar.
 * Las builds de ramas (pruebas de PR) salen como «prerelease» y nunca se instalan solas.
 */
object Updater {
    const val REPO = "pgop83-cell/Front-_CryptoTrading"
    const val APK_ASSET = "CryptoTrading.apk"
    const val CH_UPDATE = "update"
    private const val CHECK_EVERY_MS = 30 * 60_000L
    /** Si una build falla al instalarse, no se reintenta hasta pasadas 6 h. */
    private const val RETRY_FAILED_MS = 6 * 3600_000L
    private const val NOTIF_ID = 77

    private val lock = Mutex()
    @Volatile private var lastCheck = 0L
    /** Confirmación del sistema pendiente (primera actualización o Android < 12): se abre con la app delante. */
    @Volatile var pendingConfirm: Intent? = null

    class Release(val code: Long, val apkUrl: String, val name: String)

    /** Lee la respuesta de `releases/latest`. Solo vale una etiqueta `android-build-N` con el APK adjunto. */
    fun parseRelease(r: JsonObject): Release? {
        if (r.b("prerelease") || r.b("draft")) return null
        val code = r.s("tag_name")?.removePrefix("android-build-")?.toLongOrNull() ?: return null
        val url = r.objs("assets").firstOrNull { it.s("name") == APK_ASSET }?.s("browser_download_url") ?: return null
        return Release(code, url, r.s("name") ?: "build $code")
    }

    fun installedCode(ctx: Context): Long = try {
        val pi = ctx.packageManager.getPackageInfo(ctx.packageName, 0)
        if (Build.VERSION.SDK_INT >= 28) pi.longVersionCode else @Suppress("DEPRECATION") pi.versionCode.toLong()
    } catch (_: Exception) { Long.MAX_VALUE }

    /** Comprueba y, si hay versión nueva, la instala. `force` salta la espera de 30 min. Devuelve un texto para el usuario. */
    suspend fun check(ctx: Context, force: Boolean = false): String = withContext(Dispatchers.IO) {
        val app = ctx.applicationContext
        if (!lock.tryLock()) return@withContext "Ya estoy buscando una actualización…"
        try {
            val now = System.currentTimeMillis()
            if (!force && now - lastCheck < CHECK_EVERY_MS) return@withContext ""
            lastCheck = now
            val r = Net.call("GET", "https://api.github.com/repos/$REPO/releases/latest",
                headers = mapOf("Accept" to "application/vnd.github+json"))
            if (!r.ok) return@withContext if (r.status == 404) "Aún no hay ninguna versión publicada desde main" else "No se pudo consultar GitHub (${r.err()})"
            val rel = parseRelease(r.body) ?: return@withContext "La última versión publicada no trae APK"
            val mine = installedCode(app)
            if (rel.code <= mine) return@withContext "Ya tienes la última versión (build $mine)"
            val st = Store.get(app)
            if (!force && st.updFailedCode == rel.code && now - st.updFailedAt < RETRY_FAILED_MS) return@withContext ""
            val apk = download(app, rel) ?: return@withContext "No se pudo descargar la build ${rel.code}"
            install(app, apk, rel.code)
            "Instalando la build ${rel.code}…"
        } catch (e: Exception) {
            "No se pudo actualizar: ${e.message ?: e.javaClass.simpleName}"
        } finally { lock.unlock() }
    }

    private fun download(ctx: Context, rel: Release): File? {
        val dir = File(ctx.cacheDir, "update").apply { mkdirs() }
        dir.listFiles()?.filter { it.name != "build-${rel.code}.apk" }?.forEach { it.delete() }
        val out = File(dir, "build-${rel.code}.apk")
        if (out.exists() && isOurApk(ctx, out, rel.code)) return out
        val tmp = File(dir, "build-${rel.code}.part")
        val client = Net.client.newBuilder().readTimeout(60, TimeUnit.SECONDS).callTimeout(10, TimeUnit.MINUTES).build()
        client.newCall(Request.Builder().url(rel.apkUrl).build()).execute().use { resp ->
            if (!resp.isSuccessful) return null
            val body = resp.body ?: return null
            tmp.outputStream().use { o -> body.byteStream().use { it.copyTo(o) } }
        }
        if (!tmp.renameTo(out)) return null
        return if (isOurApk(ctx, out, rel.code)) out else { out.delete(); null }
    }

    /** El APK tiene que ser de esta app y de la build anunciada (la firma la comprueba Android al instalar). */
    private fun isOurApk(ctx: Context, f: File, code: Long): Boolean {
        val info = ctx.packageManager.getPackageArchiveInfo(f.path, 0) ?: return false
        val v = if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else @Suppress("DEPRECATION") info.versionCode.toLong()
        return info.packageName == ctx.packageName && v == code
    }

    private fun install(ctx: Context, apk: File, code: Long) {
        val installer = ctx.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(ctx.packageName)
            setSize(apk.length())
            if (Build.VERSION.SDK_INT >= 31) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
            if (Build.VERSION.SDK_INT >= 34) setRequestUpdateOwnership(true)
        }
        val id = installer.createSession(params)
        installer.openSession(id).use { s ->
            s.openWrite("CryptoTrading.apk", 0, apk.length()).use { o ->
                apk.inputStream().use { it.copyTo(o) }
                s.fsync(o)
            }
            val i = Intent(ctx, UpdateReceiver::class.java).putExtra("code", code)
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
            s.commit(PendingIntent.getBroadcast(ctx, id, i, flags).intentSender)
        }
    }

    /** Si hay una confirmación pendiente, la abre (se llama con la app delante). */
    fun showPendingConfirm(ctx: Context) {
        val i = pendingConfirm ?: return
        pendingConfirm = null
        try { ctx.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: Exception) {}
        NotificationManagerCompat.from(ctx).cancel(NOTIF_ID)
    }

    fun notify(ctx: Context, title: String, text: String, openApp: Boolean) {
        if (Build.VERSION.SDK_INT >= 33 && ctx.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) return
        if (Build.VERSION.SDK_INT >= 26) ctx.getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(CH_UPDATE, "Actualizaciones de la app", NotificationManager.IMPORTANCE_DEFAULT).apply {
                description = "Avisa cuando la app se actualiza sola o necesita que confirmes la instalación"
            })
        val b = NotificationCompat.Builder(ctx, CH_UPDATE).setSmallIcon(R.drawable.ic_stat).setContentTitle(title).setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text)).setAutoCancel(true)
        if (openApp) b.setContentIntent(PendingIntent.getActivity(ctx, 2,
            Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE))
        try { NotificationManagerCompat.from(ctx).notify(NOTIF_ID, b.build()) } catch (_: SecurityException) {}
    }
}

var Store.updFailedCode: Long
    get() = Store.raw(this).getLong("updFailedCode", 0)
    set(v) { Store.raw(this).edit().putLong("updFailedCode", v).apply() }
var Store.updFailedAt: Long
    get() = Store.raw(this).getLong("updFailedAt", 0)
    set(v) { Store.raw(this).edit().putLong("updFailedAt", v).apply() }

/** Resultado de la instalación que lanza [Updater]. */
class UpdateReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        val code = intent.getLongExtra("code", 0)
        when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                @Suppress("DEPRECATION") val confirm = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT) ?: return
                Updater.pendingConfirm = confirm
                if (MainActivity.visible) Updater.showPendingConfirm(ctx)
                else Updater.notify(ctx, "Actualización lista · build $code", "Toca para abrir la app y confirmar la instalación.", openApp = true)
            }
            PackageInstaller.STATUS_SUCCESS -> Unit // la app se reinicia; el aviso sale desde PackageReplacedReceiver
            else -> {
                val st = Store.get(ctx)
                st.updFailedCode = code; st.updFailedAt = System.currentTimeMillis()
                val msg = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "error desconocido"
                Updater.notify(ctx, "No se pudo actualizar a la build $code", "$msg. Lo vuelvo a intentar en unas horas.", openApp = false)
            }
        }
    }
}

/** Tras actualizarse, vuelve a arrancar los avisos de operaciones y dice a qué versión ha pasado. */
class PackageReplacedReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        if (Store.get(ctx).notifyTrades) TradeWatch.sync(ctx)
        Updater.notify(ctx, "CryptoTrading actualizada", "Ya tienes la build ${Updater.installedCode(ctx)}.", openApp = true)
    }
}
