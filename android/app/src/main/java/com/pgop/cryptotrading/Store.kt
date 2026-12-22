package com.pgop.cryptotrading

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey

/**
 * Credenciales y ajustes guardados SOLO en este móvil, cifrados con una clave del
 * Android Keystore (EncryptedSharedPreferences). Equivale al localStorage de la web.
 */
class Store(private val prefs: SharedPreferences) {
    companion object {
        @Volatile private var inst: Store? = null
        fun get(ctx: Context): Store = inst ?: synchronized(this) {
            inst ?: Store(open(ctx.applicationContext)).also { inst = it }
        }
        private fun open(ctx: Context): SharedPreferences = try {
            val key = MasterKey.Builder(ctx).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build()
            EncryptedSharedPreferences.create(ctx, "ct_secure", key,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM)
        } catch (e: Exception) {
            // Si el Keystore falla (muy raro), se borra y se empieza de cero antes que guardar en claro.
            ctx.deleteSharedPreferences("ct_secure")
            val key = MasterKey.Builder(ctx).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build()
            EncryptedSharedPreferences.create(ctx, "ct_secure", key,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM)
        }
        fun raw(s: Store): SharedPreferences = s.prefs
        /** Para las pruebas en el ordenador (sin Keystore). */
        fun plain(ctx: Context): Store = Store(ctx.getSharedPreferences("ct_plain_test", Context.MODE_PRIVATE))
    }

    private fun str(k: String) = prefs.getString(k, "") ?: ""
    private fun put(k: String, v: String) = prefs.edit().putString(k, v).apply()

    /** Clave del PC (operador) o sesión de socio. */
    var token: String get() = str("token"); set(v) = put("token", v)
    var user: String get() = str("user"); set(v) = put("user", v)
    /** Dirección forzada del PC; vacía = la que publica el PC en state/endpoint.json. */
    var url: String get() = str("url"); set(v) = put("url", v)
    var ghRepo: String get() = str("ghRepo").ifEmpty { "pgop83-cell/CryptoTrading" }; set(v) = put("ghRepo", v)
    var ghWorkflow: String get() = str("ghWorkflow").ifEmpty { "worker-pipeline.yml" }; set(v) = put("ghWorkflow", v)
    var ghToken: String get() = str("ghToken"); set(v) = put("ghToken", v)

    var notifyTrades: Boolean
        get() = prefs.getBoolean("notifyTrades", true)
        set(v) = prefs.edit().putBoolean("notifyTrades", v).apply()
    /** Operaciones ya avisadas (ids), para no repetir avisos. */
    var seenTrades: Set<String>
        get() = prefs.getStringSet("seenTrades", emptySet()) ?: emptySet()
        set(v) = prefs.edit().putStringSet("seenTrades", v).apply()
    var seenInit: Boolean
        get() = prefs.getBoolean("seenInit", false)
        set(v) = prefs.edit().putBoolean("seenInit", v).apply()
    var lastEndpoint: String get() = str("lastEndpoint"); set(v) = put("lastEndpoint", v)
    /** «main» = la mesa de verdad (Con 100); «sim» = la simulación con más capital (Con 500). */
    var deskMode: String get() = str("deskMode").ifEmpty { "main" }; set(v) = put("deskMode", v)
    /** Dentro de la de 500: «same» = copia de la principal; «big» = memecoins grandes. */
    var strat: String get() = str("strat").ifEmpty { "same" }; set(v) = put("strat", v)
}
