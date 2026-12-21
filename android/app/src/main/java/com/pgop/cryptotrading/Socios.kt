package com.pgop.cryptotrading

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.math.BigInteger

enum class Sheet { NONE, AUTH, WIZARD, AJUSTES, REGLAS }

class Wizard(var step: Int, var wallet: String, var capital: String, var profile: String)

/** Cuentas de socio (socios.js): entrar, bienvenida, Ajustes y Reglas por niveles. */
class Socios(private val d: Desk) {
    var health by mutableStateOf<JsonObject?>(null)
    var me by mutableStateOf<JsonObject?>(null)
    var sheet by mutableStateOf(Sheet.NONE)
    var authMode by mutableStateOf("login")
    var authMsg by mutableStateOf("")
    var authInvite by mutableStateOf("")
    var authBusy by mutableStateOf(false)
    var wizard by mutableStateOf<Wizard?>(null)
    var wizMsg by mutableStateOf("")
    var wizRev by mutableIntStateOf(0)
    /** Ajustes en edición (clave → valor). */
    val draft = mutableStateMapOf<String, JsonElement>()
    var rulesDraft by mutableStateOf<JsonObject?>(null)
    var users by mutableStateOf<List<JsonObject>?>(null)
    var inviteCode by mutableStateOf<String?>(null)
    /** Código de un solo uso para cambiar la contraseña de un socio: (usuario, código). */
    var resetCode by mutableStateOf<Pair<String, String>?>(null)
    var saving by mutableStateOf(false)
    var offline = false
    var tab by mutableStateOf("resumen")

    private val store get() = d.store
    private fun base() = d.pcUrl()

    suspend fun api(method: String, path: String, body: Any? = null, auth: Boolean = true, timeout: Long = 12000): Resp =
        Net.call(method, "${base()}$path", body, if (auth) store.token else null, timeoutMs = timeout)

    fun user(): JsonObject? = me.o("user")
    fun catalog(): JsonObject? = me.o("catalog")

    fun isSolanaAddress(addr: String): Boolean {
        val s = addr.trim()
        if (s.length < 32 || s.length > 44) return false
        val b58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
        var n = BigInteger.ZERO
        for (ch in s) { val i = b58.indexOf(ch); if (i < 0) return false; n = n.multiply(BigInteger.valueOf(58)).add(BigInteger.valueOf(i.toLong())) }
        var bytes = 0
        while (n.signum() > 0) { n = n.shiftRight(8); bytes++ }
        for (ch in s) { if (ch == '1') bytes++ else break }
        return bytes == 32
    }

    fun fmtSetting(def: JsonObject, v: JsonElement?): String {
        val kind = def.s("kind")
        val step = def.n("step")
        return when {
            kind == "pct" && step < 0.01 -> "${Fmt.num(Math.round(v.n() * 1000) / 10.0, 0, 3)} %"
            kind == "pct" -> "${Fmt.f0(Math.round(v.n() * 100).toDouble())} %"
            kind == "usd" -> "${Fmt.f0(v.n())} $"
            kind == "min" -> if (v.n() >= 60 && v.n() % 60 == 0.0) "${Fmt.num(v.n() / 60, 0, 3)} h" else "${Fmt.f0(v.n())} min"
            kind == "hours" -> v.s()?.takeIf { it.isNotEmpty() } ?: "24 h"
            else -> Fmt.f0(v.n())
        }
    }

    fun currentValues(): Map<String, JsonElement> {
        val u = user() ?: return emptyMap()
        val c = catalog() ?: return emptyMap()
        val profs = c.o("profiles")
        val pName = u.s("profile")?.takeIf { it.isNotEmpty() } ?: c.s("defaultProfile") ?: "medio"
        val base = profs.o(pName)?.o("values") ?: profs.o(c.s("defaultProfile") ?: "medio").o("values") ?: EMPTY
        return LinkedHashMap<String, JsonElement>(base).apply { putAll(u.o("settings") ?: EMPTY) }
    }

    private fun js(e: JsonElement?): String = when {
        e == null || e is kotlinx.serialization.json.JsonNull -> "undefined"
        e is JsonPrimitive && !e.isString -> e.content.let { c -> c.toDoubleOrNull()?.let { dv -> if (dv == Math.floor(dv) && !c.contains("e")) dv.toLong().toString() else dv.toString() } ?: c }
        else -> (e as? JsonPrimitive)?.content ?: e.toString()
    }
    fun same(a: JsonElement?, b: JsonElement?) = js(a) == js(b)

    fun matchProfile(values: Map<String, JsonElement>): String? {
        val c = catalog() ?: return null
        for ((name, p) in c.o("profiles") ?: EMPTY) {
            val pv = p.o().o("values")
            if (c.objs("settings").all { def -> same(pv?.get(def.s("key")!!), values[def.s("key")!!]) }) return name
        }
        return null
    }

    // ------------------------------------------------------------ pantallas
    fun show(s: Sheet) { sheet = s }

    fun renderAuth(mode: String = "login", msg: String = "", invite: String = "") {
        authMode = mode; authMsg = msg; authInvite = invite; show(Sheet.AUTH)
    }

    fun login(username: String, password: String, password2: String, invite: String) {
        val reg = authMode == "register"
        if (reg && password != password2) { authMsg = "Las contraseñas no coinciden."; return }
        authBusy = true
        d.scope?.launch {
            try {
                val r = api("POST", if (reg) "/api/auth/register" else "/api/auth/login",
                    mapOf("username" to username.trim(), "password" to password, "invite" to (if (reg) invite else null), "device" to "móvil"), auth = false)
                if (!r.ok) { authMsg = r.body.s("error") ?: "Error ${r.status}"; return@launch }
                store.token = r.body.s("token") ?: ""
                store.user = r.body.o("user").s("username") ?: ""
                me = r.body
                afterLogin()
            } catch (_: Exception) {
                authMsg = "No hay conexión con el PC del bot. Prueba en un momento."
            } finally { authBusy = false }
        }
    }

    /** Contraseña olvidada: usuario + código de un solo uso (del PC o del admin) + contraseña nueva. */
    fun resetPassword(username: String, code: String, password: String, password2: String) {
        if (password != password2) { authMsg = "Las contraseñas no coinciden."; return }
        authBusy = true
        d.scope?.launch {
            try {
                val r = api("POST", "/api/auth/reset", mapOf("username" to username.trim(), "code" to code, "password" to password, "device" to "móvil"), auth = false)
                if (!r.ok) { authMsg = if (r.status == 404) "El bot del PC aún no tiene esta función: hay que actualizarlo." else (r.body.s("error") ?: "Error ${r.status}"); return@launch }
                store.token = r.body.s("token") ?: ""
                store.user = r.body.o("user").s("username") ?: ""
                me = r.body
                d.toast("Contraseña cambiada.")
                afterLogin()
            } catch (_: Exception) {
                authMsg = "No hay conexión con el PC del bot. Prueba en un momento."
            } finally { authBusy = false }
        }
    }

    /** Admin: crea un código para que [name] ponga una contraseña nueva (24 h, un solo uso). */
    fun createResetCode(name: String) {
        d.scope?.launch {
            try {
                val r = api("POST", "/api/admin/reset-codes", mapOf("username" to name))
                if (!r.ok) { d.toast(r.body.s("error") ?: "Error ${r.status}"); return@launch }
                resetCode = (r.body.s("username") ?: name) to (r.body.s("code") ?: ""); inviteCode = null
            } catch (_: Exception) { d.toast("No hay conexión con el PC del bot.") }
        }
    }
    fun resetMessage(user: String, code: String) = "Código para cambiar tu contraseña de CryptoTrading: $code (usuario $user, caduca en 24 h). En la web o en la app: Entrar → «Tengo un código para cambiar la contraseña»."

    fun afterLogin() {
        val u = user()
        d.resetPc()
        if (u != null && !u.b("setupDone")) {
            wizard = Wizard(0, u.o("wallet").s("address") ?: "", "200", catalog().s("defaultProfile") ?: "medio")
            wizMsg = ""; show(Sheet.WIZARD); return
        }
        show(Sheet.NONE)
    }

    fun wizardSteps(): List<String> = if (user().b("legacy")) listOf("hola", "cartera", "perfil", "listo") else listOf("hola", "cartera", "capital", "perfil", "listo")

    private fun parseCapital(s: String) = s.replace(".", "").replace(",", ".").toDoubleOrNull() ?: 0.0

    fun wizardNext() {
        val w = wizard ?: return
        val c = catalog() ?: return
        val steps = wizardSteps(); val id = steps[w.step]
        if (id == "cartera" && w.wallet.isNotEmpty() && !isSolanaAddress(w.wallet)) { wizMsg = "Esa dirección no parece de Solana. Cópiala otra vez desde Phantom."; wizRev++; return }
        val cap = parseCapital(w.capital)
        if (id == "capital" && !(cap >= c.o("capital").n("min") && cap <= c.o("capital").n("max"))) { wizMsg = "Elige una cantidad entre ${Fmt.f0(c.o("capital").n("min"))} y ${Fmt.f0(c.o("capital").n("max"))} $."; wizRev++; return }
        wizMsg = ""
        if (w.step < steps.size - 1) { w.step++; wizRev++; return }
        saving = true
        d.scope?.launch {
            try {
                val r = api("POST", "/api/me/setup", mapOf("initialCapital" to cap, "profile" to w.profile, "wallet" to w.wallet.ifEmpty { null }))
                if (!r.ok) { wizMsg = r.body.s("error") ?: "Error ${r.status}"; wizRev++; return@launch }
                me = r.body; wizard = null; show(Sheet.NONE)
                d.toast("¡Tu bot está en marcha (simulado)!")
                d.resetPc()
            } catch (_: Exception) { wizMsg = "No hay conexión con el PC del bot."; wizRev++ } finally { saving = false }
        }
    }

    // ------------------------------------------------------------ Ajustes
    fun openAjustes() {
        val m = me
        if (m != null && m.b("operator") && !m.b("legacyClaimed")) { confirmAdmin = true; return }
        if (m == null || user() == null) {
            if (health.b("accounts")) { renderAuth("login", "Entra con tu usuario para ver tus ajustes."); return }
            d.openRules(); tab = d.view; return
        }
        d.scope?.launch {
            try { val r = api("GET", "/api/me"); if (r.ok) me = r.body else if (r.status == 401) { sessionLost(); return@launch } } catch (_: Exception) {}
            resetDraft(); users = null; inviteCode = null; resetCode = null
            show(Sheet.AJUSTES)
            if (user().s("role") == "admin") loadUsers()
        }
    }
    var confirmAdmin by mutableStateOf(false)

    fun claimAdmin() {
        confirmAdmin = false
        d.scope?.launch {
            try {
                val r = api("POST", "/api/admin/invites", mapOf("legacy" to true))
                if (r.ok) { renderAuth("register", "Elige tu usuario y contraseña de administrador.", r.body.s("code") ?: ""); return@launch }
                d.toast(r.body.s("error") ?: "Error ${r.status}")
            } catch (_: Exception) { d.toast("No hay conexión con el PC del bot.") }
        }
    }

    fun resetDraft() { draft.clear(); draft.putAll(currentValues()) }
    fun dirty(): Boolean { val cur = currentValues(); return catalog().objs("settings").any { def -> !same(draft[def.s("key")!!], cur[def.s("key")!!]) } }

    fun pickProfile(name: String) {
        val v = catalog().o("profiles").o(name).o("values") ?: return
        draft.clear(); draft.putAll(v)
    }

    fun saveSettings() {
        saving = true
        d.scope?.launch {
            try {
                val r = api("POST", "/api/me/settings", mapOf("settings" to JsonObject(draft.toMap())))
                if (!r.ok) { d.toast(r.body.s("error") ?: "Error ${r.status}"); return@launch }
                me = r.body; resetDraft()
                val n = r.body.a("changes").size
                d.toast(if (n > 0) "Guardado: $n cambio(s). Se aplican a las compras nuevas." else "Sin cambios.")
                d.resetPc()
            } catch (_: Exception) { d.toast("No hay conexión con el PC del bot.") } finally { saving = false }
        }
    }

    fun setWallet(addr: String) {
        if (addr.isNotBlank() && !isSolanaAddress(addr)) { d.toast("Esa dirección no parece de Solana."); return }
        d.scope?.launch {
            try {
                val r = api("POST", "/api/me/wallet", mapOf("address" to addr.trim().ifEmpty { null }))
                if (!r.ok) { d.toast(r.body.s("error") ?: "Error ${r.status}"); return@launch }
                me = r.body; d.toast("Cartera guardada.")
            } catch (_: Exception) { d.toast("No hay conexión con el PC del bot.") }
        }
    }

    fun resetSim(capText: String, confirmed: Boolean): Boolean {
        val c = catalog() ?: return false
        val v = parseCapital(capText)
        if (!(v >= c.o("capital").n("min") && v <= c.o("capital").n("max"))) { d.toast("Escribe un capital entre ${Fmt.f0(c.o("capital").n("min"))} y ${Fmt.f0(c.o("capital").n("max"))} $."); return false }
        if (!confirmed) return true
        d.scope?.launch {
            try {
                val r = api("POST", "/api/me/reset", mapOf("initialCapital" to v))
                if (!r.ok) { d.toast(r.body.s("error") ?: "Error ${r.status}"); return@launch }
                me = r.body; d.toast("Simulación reiniciada."); d.resetPc()
            } catch (_: Exception) { d.toast("No hay conexión con el PC del bot.") }
        }
        return true
    }

    fun changePassword(old: String, new: String, done: () -> Unit) {
        d.scope?.launch {
            try {
                val r = api("POST", "/api/me/password", mapOf("current" to old, "next" to new, "device" to "móvil"))
                if (!r.ok) { d.toast(r.body.s("error") ?: "Error ${r.status}"); return@launch }
                store.token = r.body.s("token") ?: store.token
                d.toast("Contraseña cambiada. Se han cerrado tus otras sesiones.")
                done()
            } catch (_: Exception) { d.toast("No hay conexión con el PC del bot.") }
        }
    }

    fun createInvite() {
        d.scope?.launch {
            try {
                val r = api("POST", "/api/admin/invites", emptyMap<String, Any>())
                if (!r.ok) { d.toast(r.body.s("error") ?: "Error ${r.status}"); return@launch }
                inviteCode = r.body.s("code"); resetCode = null
            } catch (_: Exception) { d.toast("No hay conexión con el PC del bot.") }
        }
    }
    fun inviteMessage(code: String) = "Te invito al bot de CryptoTrading. Abre ${PAGES} (o la app de Android) → «Tengo una invitación» y usa este código: $code (caduca en 7 días)."

    fun loadUsers() {
        d.scope?.launch {
            try { val r = api("GET", "/api/admin/users"); if (r.ok) users = r.body.objs("users") } catch (_: Exception) {}
        }
    }

    // ------------------------------------------------------------ Reglas por niveles
    fun savedRules(): JsonObject? = user().o("rules")

    fun openReglas() {
        if (me == null || user() == null) {
            if (health.b("accounts")) { renderAuth("login", "Entra con tu usuario para ver tus reglas."); return }
            d.toast("Las reglas por niveles necesitan el bot del PC actualizado y entrar con tu usuario."); tab = d.view
            return
        }
        d.scope?.launch {
            try { val r = api("GET", "/api/me"); if (r.ok) me = r.body else if (r.status == 401) { sessionLost(); return@launch } } catch (_: Exception) {}
            if (user().o("rules") == null || catalog().o("tiers") == null) { d.toast("El bot del PC aún no tiene las reglas por niveles: hay que instalar la nueva versión."); tab = d.view; return@launch }
            rulesDraft = savedRules()
            show(Sheet.REGLAS)
        }
    }

    fun setTierValue(i: Int, key: String, v: Double) {
        val rd = rulesDraft ?: return
        val tiers = rd.a("tiers").toMutableList()
        tiers[i] = (tiers[i] as JsonObject).with(key to v)
        rulesDraft = rd.with("tiers" to JsonArray(tiers))
    }
    fun setTierEnabled(i: Int, on: Boolean) {
        val rd = rulesDraft ?: return
        val tiers = rd.a("tiers").toMutableList()
        tiers[i] = (tiers[i] as JsonObject).with("enabled" to on)
        rulesDraft = rd.with("tiers" to JsonArray(tiers))
    }
    fun setRulesActive(on: Boolean) { rulesDraft = rulesDraft?.with("active" to on) }

    fun rulesDirty(): Boolean = rulesDraft.toString() != savedRules().toString()

    fun saveRules() {
        val rd = rulesDraft ?: return
        saving = true
        d.scope?.launch {
            try {
                val r = api("POST", "/api/me/rules", mapOf("active" to rd.b("active"), "tiers" to rd["tiers"]))
                if (!r.ok) { d.toast(r.body.s("error") ?: "Error ${r.status}"); return@launch }
                me = r.body; rulesDraft = savedRules()
                val n = r.body.a("changes").size
                d.toast(if (n > 0) "Reglas guardadas ($n cambio(s)). Se aplican a las compras nuevas." else "Sin cambios.")
                d.resetPc()
            } catch (_: Exception) { d.toast("No hay conexión con el PC del bot.") } finally { saving = false }
        }
    }

    class TierStat(var n: Int = 0, var win: Int = 0, var pnl: Double = 0.0)
    fun tierStats(): Pair<Map<String, TierStat>, Map<String, Int>> {
        val s = d.remote
        val out = HashMap<String, TierStat>()
        for (t in s.objs("trades")) {
            if (t.b("fictional")) continue
            val id = t.s("ruleId")?.takeIf { it.isNotEmpty() } ?: "antes"
            val o = out.getOrPut(id) { TierStat() }
            o.n++; if (t.n("pnlNet") > 0) o.win++; o.pnl += t.n("pnlNet")
        }
        val open = HashMap<String, Int>()
        for (p in s.objs("positions")) { val id = p.s("ruleId")?.takeIf { it.isNotEmpty() } ?: "antes"; open[id] = (open[id] ?: 0) + 1 }
        return out to open
    }

    fun closeAjustes() { show(Sheet.NONE); tab = d.view }

    // ------------------------------------------------------------ sesión
    fun logout() {
        d.scope?.launch {
            try { api("POST", "/api/auth/logout") } catch (_: Exception) {}
            store.token = ""; store.user = ""
            me = null; d.resetPc(); renderAuth("login")
        }
    }

    fun sessionLost() {
        if (sheet == Sheet.AUTH) return
        store.token = ""; store.user = ""
        me = null
        renderAuth("login", "Tu sesión ha caducado. Vuelve a entrar.")
    }

    fun userChip(): String? {
        val m = me ?: return null
        val u = user()
        if (u == null && !m.b("operator")) return null
        return if (u != null) "👤 ${u.s("username")}" else "🔑 operador"
    }

    fun blockFallback(): Boolean { val u = user(); return u != null && !u.b("legacy") }

    suspend fun boot() {
        var i = 0
        while (i < 20 && base().isEmpty()) { delay(500); i++ }
        if (base().isEmpty()) { offline = true; return }
        try { health = api("GET", "/api/health", auth = false, timeout = 8000).body } catch (_: Exception) { offline = true }
        if (!health.b("accounts")) return
        if (store.token.isEmpty()) { renderAuth("login"); return }
        try {
            val r = api("GET", "/api/me")
            if (r.status == 401) { sessionLost(); return }
            if (r.ok) { me = r.body; afterLogin() }
        } catch (_: Exception) {}
    }
}
