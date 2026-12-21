package com.pgop.cryptotrading

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlin.math.roundToInt

// ---------------------------------------------------------------- piezas comunes de socios.js
@Composable
fun BigBtn(text: String, modifier: Modifier = Modifier.fillMaxWidth(), enabled: Boolean = true, onClick: () -> Unit) {
    val sh = RoundedCornerShape(12.dp)
    Box(modifier.alpha(if (enabled) 1f else .55f).heightIn(min = 50.dp).clip(sh).background(C.green).clickable(enabled = enabled, onClick = onClick).padding(horizontal = 16.dp),
        contentAlignment = Alignment.Center) { T(text, ts(16f, Color(0xFF05210F), weight = FontWeight.Bold, lh = 1.2f), align = TextAlign.Center) }
}

@Composable
fun GhostBtn(text: String, modifier: Modifier = Modifier, danger: Boolean = false, onClick: () -> Unit) {
    val sh = RoundedCornerShape(10.dp)
    Box(modifier.heightIn(min = 44.dp).clip(sh).background(C.panel2).border(1.dp, if (danger) C.rgba(248, 113, 113, .45f) else C.border2, sh).clickable(onClick = onClick)
        .padding(horizontal = 16.dp), contentAlignment = Alignment.Center) { T(text, ts(14f, if (danger) C.red else C.text, lh = 1.2f), align = TextAlign.Center) }
}

/** .ghost-btn.small-btn */
@Composable
fun SmallBtn(text: String, onClick: () -> Unit) {
    val sh = RoundedCornerShape(10.dp)
    Box(Modifier.padding(start = 6.dp).heightIn(min = 28.dp).clip(sh).background(C.panel2).border(1.dp, C.border2, sh).clickable(onClick = onClick)
        .padding(horizontal = 10.dp), contentAlignment = Alignment.Center) { T(text, ts(12f, C.text, lh = 1.2f), maxLines = 1) }
}

@Composable
fun LinkBtn(text: String, subtle: Boolean = false, modifier: Modifier = Modifier, onClick: () -> Unit) {
    Box(modifier.clickable(onClick = onClick).padding(horizontal = 4.dp, vertical = 12.dp), contentAlignment = Alignment.Center) {
        T(text, ts(if (subtle) 13f else 15f, if (subtle) C.muted else C.blue, lh = 1.2f), align = TextAlign.Center)
    }
}

@Composable
fun Fld(label: String, content: @Composable () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(bottom = 14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        T(label, ts(13f, C.muted)); content()
    }
}

@Composable
fun Inp(value: String, onChange: (String) -> Unit, modifier: Modifier = Modifier.fillMaxWidth(), placeholder: String = "", password: Boolean = false, mono: Boolean = false,
        big: Boolean = false, keyboard: KeyboardType = KeyboardType.Text) =
    Input(value, onChange, modifier, placeholder, password, if (big) 22f else 16f, mono, big, keyboard, radius = 10, pad = PaddingValues(horizontal = 14.dp, vertical = 13.dp), bg = C.panel2)

@Composable
fun Msg(text: String, color: Color = C.red, bg: Color = C.rgba(248, 113, 113, .1f), modifier: Modifier = Modifier) {
    if (text.isEmpty()) return
    Box(modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(bg).padding(horizontal = 12.dp, vertical = 10.dp)) { T(text, ts(14f, color)) }
}

@Composable
fun TagPill(text: String, amber: Boolean = false) {
    Box(Modifier.clip(RoundedCornerShape(999.dp)).background(if (amber) C.rgba(245, 176, 65, .12f) else C.rgba(74, 222, 128, .12f)).padding(horizontal = 8.dp, vertical = 2.dp)) {
        T(text, ts(11f, if (amber) C.amber else C.green, weight = FontWeight.SemiBold))
    }
}

@Composable
fun H2(text: String, modifier: Modifier = Modifier) = T(text, ts(24f, C.text, weight = FontWeight.Bold, ls = -0.01f, lh = 1.2f), modifier.padding(top = 8.dp, bottom = 10.dp))

@Composable
fun H3(text: String, modifier: Modifier = Modifier, trailing: @Composable RowScope.() -> Unit = {}) {
    Row(modifier.fillMaxWidth().padding(bottom = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        T(text.uppercase(Fmt.ES), ts(13f, C.muted, weight = FontWeight.Bold, ls = 0.06f)); trailing()
    }
}

@Composable
fun SetGroup(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    val sh = RoundedCornerShape(16.dp)
    Column(modifier.fillMaxWidth().padding(bottom = 14.dp).clip(sh).background(C.panel).border(1.dp, C.border, sh).padding(16.dp), content = content)
}

@Composable
fun Sw(checked: Boolean, label: String, enabled: Boolean = true, onChange: (Boolean) -> Unit) {
    Row(Modifier.clickable(enabled = enabled) { onChange(!checked) }, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Box(Modifier.size(40.dp, 22.dp).clip(RoundedCornerShape(999.dp)).background(if (checked) C.green else C.border2)) {
            Box(Modifier.padding(3.dp).offset(x = if (checked) 18.dp else 0.dp).size(16.dp).background(Color.White, CircleShape))
        }
        T(label, ts(13f, C.text, weight = FontWeight.Bold))
    }
}

fun copy(ctx: Context, text: String) {
    (ctx.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).setPrimaryClip(ClipData.newPlainText("CryptoTrading", text))
}
fun share(ctx: Context, text: String) {
    ctx.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), "Compartir").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
}

@Composable
fun ConfirmDialog(text: String, onYes: () -> Unit, onNo: () -> Unit) {
    androidx.compose.material3.AlertDialog(onDismissRequest = onNo, containerColor = C.panel, textContentColor = C.text,
        text = { T(text, ts(15f, C.text)) },
        confirmButton = { Btn("Aceptar", BtnKind.GREEN, size = 14f, pad = PaddingValues(horizontal = 14.dp, vertical = 8.dp), onClick = onYes) },
        dismissButton = { Btn("Cancelar", size = 14f, pad = PaddingValues(horizontal = 14.dp, vertical = 8.dp), onClick = onNo) })
}

@Composable
fun PromptDialog(text: String, initial: String, onOk: (String) -> Unit, onCancel: () -> Unit) {
    var v by remember { mutableStateOf(initial) }
    androidx.compose.material3.AlertDialog(onDismissRequest = onCancel, containerColor = C.panel,
        text = { Column(verticalArrangement = Arrangement.spacedBy(10.dp)) { T(text, ts(15f, C.text)); Inp(v, { v = it }, mono = true) } },
        confirmButton = { Btn("Aceptar", BtnKind.GREEN, size = 14f, pad = PaddingValues(horizontal = 14.dp, vertical = 8.dp)) { onOk(v) } },
        dismissButton = { Btn("Cancelar", size = 14f, pad = PaddingValues(horizontal = 14.dp, vertical = 8.dp), onClick = onCancel) })
}

// ---------------------------------------------------------------- entrar
@Composable
fun AuthSheet(d: Desk) {
    val so = d.socios
    val reg = so.authMode == "register"
    var invite by remember(so.authInvite, so.authMode) { mutableStateOf(so.authInvite) }
    var user by remember(so.authMode) { mutableStateOf("") }
    var pass by remember(so.authMode) { mutableStateOf("") }
    var pass2 by remember(so.authMode) { mutableStateOf("") }
    var code by remember(so.authMode) { mutableStateOf("") }
    val rst = so.authMode == "reset"
    BoxWithConstraints(Modifier.fillMaxSize().background(C.bg)) {
        val minH = maxHeight
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()), horizontalAlignment = Alignment.CenterHorizontally) {
        Column(Modifier.widthIn(max = 480.dp).fillMaxWidth().heightIn(min = minH).padding(start = 20.dp, end = 20.dp, top = 28.dp, bottom = 40.dp),
            verticalArrangement = Arrangement.Center) {
            Row(Modifier.padding(bottom = 18.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Box(Modifier.size(44.dp).clip(RoundedCornerShape(12.dp)).background(Brush.linearGradient(listOf(C.green, C.cyan))), contentAlignment = Alignment.Center) {
                    Box(Modifier.size(15.dp).rotate(45f).background(C.bg))
                }
                Column { T("CryptoTrading", ts(15f, C.text, weight = FontWeight.Bold)); T("Bot de socios · simulado", ts(11f, C.muted)) }
            }
            if (rst) {
                H2("Contraseña nueva")
                T(buildAnnotatedString {
                    append("Pide un código al administrador. Si eres el administrador, sácalo en el PC del bot con ")
                    withStyle(sp(C.muted, mono = true)) { append("node scripts\\reset-password.js tu-usuario") }
                    append(". Vale 24 h y una sola vez.")
                }, ts(11f, C.muted), Modifier.padding(bottom = 14.dp))
                Fld("Usuario") { Inp(user, { user = it }, placeholder = "tu usuario") }
                Fld("Código") { Inp(code, { code = it.uppercase() }, placeholder = "XXXX-XXXX-XXXX", mono = true) }
                Fld("Contraseña nueva") { Inp(pass, { pass = it }, placeholder = "al menos 12 caracteres", password = true) }
                Fld("Repite la contraseña") { Inp(pass2, { pass2 = it }, password = true) }
                Msg(so.authMsg, modifier = Modifier.padding(top = 4.dp, bottom = 12.dp))
                BigBtn("Cambiar y entrar", enabled = !so.authBusy) { so.resetPassword(user, code, pass, pass2) }
                LinkBtn("Volver a entrar", modifier = Modifier.align(Alignment.CenterHorizontally)) { so.renderAuth("login") }
            } else {
            H2(if (reg) "Crear mi cuenta" else "Entrar")
            if (reg) Fld("Invitación") { Inp(invite, { invite = it.uppercase() }, placeholder = "XXXX-XXXX-XXXX", mono = true) }
            Fld("Usuario") { Inp(user, { user = it }, placeholder = "tu usuario") }
            Fld("Contraseña") { Inp(pass, { pass = it }, placeholder = if (reg) "al menos 12 caracteres" else "tu contraseña", password = true) }
            if (reg) Fld("Repite la contraseña") { Inp(pass2, { pass2 = it }, password = true) }
            Msg(so.authMsg, modifier = Modifier.padding(top = 4.dp, bottom = 12.dp))
            BigBtn(if (reg) "Crear cuenta" else "Entrar", enabled = !so.authBusy) { so.login(user, pass, pass2, invite) }
            LinkBtn(if (reg) "Ya tengo cuenta: entrar" else "Tengo una invitación", modifier = Modifier.align(Alignment.CenterHorizontally)) { so.renderAuth(if (reg) "login" else "register") }
            if (!reg) LinkBtn("Tengo un código para cambiar la contraseña", modifier = Modifier.align(Alignment.CenterHorizontally)) { so.renderAuth("reset") }
            LinkBtn("Soy el operador: usar la clave del PC", subtle = true, modifier = Modifier.align(Alignment.CenterHorizontally)) { so.show(Sheet.NONE); d.openRules() }
            }
        }
        }
    }
}

// ---------------------------------------------------------------- bienvenida
@Composable
fun ProfileCards(d: Desk, selected: String?, onPick: (String) -> Unit) {
    val c = d.socios.catalog() ?: return
    val icon = mapOf("prudente" to "🛡", "medio" to "⚖", "arriesgado" to "🚀")
    Column(Modifier.padding(bottom = 10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        for ((k, pe) in c.o("profiles") ?: EMPTY) {
            val p = pe.o(); val v = p.o("values"); val on = selected == k
            val sh = RoundedCornerShape(14.dp)
            Column(Modifier.fillMaxWidth().clip(sh).background(if (on) C.rgba(74, 222, 128, .08f).compositeOver(C.panel) else C.panel)
                .border(if (on) 2.dp else 1.dp, if (on) C.green else C.border2, sh).clickable { onPick(k) }.padding(14.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    T(icon[k] ?: "•", ts(20f, C.text, lh = 1.2f)); T(p.s("label") ?: k, ts(17f, C.text, weight = FontWeight.Bold))
                }
                T(p.s("help") ?: "", ts(14f, C.muted), Modifier.padding(top = 4.dp, bottom = 6.dp))
                T("${Fmt.f0(v.n("allocPct") * 100)} % por compra · stop ${Fmt.f0(v.n("stopLossPct") * 100)} % · tormenta al −${Fmt.f0(v.n("drawdownLimitPct") * 100)} %", ts(11.5f, if (on) C.green else C.muted, mono = true))
            }
        }
    }
}

@Composable
fun WizardSheet(d: Desk) {
    val so = d.socios
    val w = so.wizard ?: return
    @Suppress("UNUSED_VARIABLE") val r = so.wizRev
    val u = so.user() ?: return; val c = so.catalog() ?: return
    val steps = so.wizardSteps(); val id = steps[w.step]; val last = w.step == steps.size - 1
    var wallet by remember(w.step) { mutableStateOf(w.wallet) }
    var capital by remember(w.step, so.wizRev) { mutableStateOf(w.capital) }
    var profile by remember(w.step) { mutableStateOf(w.profile) }
    val body = ts(15f, C.text, lh = 1.5f)
    BoxWithConstraints(Modifier.fillMaxSize().background(C.bg)) {
        Column(Modifier.align(Alignment.TopCenter).widthIn(max = 480.dp).fillMaxSize()) {
            Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(start = 20.dp, end = 20.dp, top = 28.dp)) {
                Row(Modifier.fillMaxWidth().padding(bottom = 8.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        steps.indices.forEach { i -> Box(Modifier.size(26.dp, 6.dp).clip(RoundedCornerShape(3.dp)).background(if (i < w.step) C.rgba(74, 222, 128, .45f) else if (i == w.step) C.green else C.border2)) }
                    }
                    LinkBtn("Salir", subtle = true) { so.logout() }
                }
                when (id) {
                    "hola" -> {
                        H2("Hola, ${u.s("username")}")
                        T("Vamos a dejar tu bot listo en ${steps.size - 1} pasos.", body, Modifier.padding(bottom = 14.dp))
                        for (line in listOf(
                            buildAnnotatedString { append("Tu bot opera "); withStyle(sp(C.text, bold = true)) { append("solo con tu capital") }; append(" y "); withStyle(sp(C.text, bold = true)) { append("tus reglas") }; append(".") },
                            buildAnnotatedString { append("De momento "); withStyle(sp(C.text, bold = true)) { append("todo es simulado") }; append(": precios reales, dinero ficticio.") },
                            buildAnnotatedString { append("Dejaremos tu cartera de Solana preparada para cuando paséis a real.") })) {
                            Row(Modifier.fillMaxWidth().padding(vertical = 8.dp)) { T("✓", ts(15f, C.green, weight = FontWeight.Bold), Modifier.width(30.dp).padding(start = 4.dp)); T(line, body) }
                            Box(Modifier.fillMaxWidth().height(1.dp).background(C.border))
                        }
                        Spacer(Modifier.height(16.dp))
                        if (u.b("legacy")) Msg("Te quedas con la simulación que ya estaba en marcha, sin perder nada.", C.blue, C.rgba(96, 165, 250, .1f))
                    }
                    "cartera" -> {
                        H2("Tu cartera de Solana")
                        T(buildAnnotatedString { append("Crea una cartera "); withStyle(sp(C.text, bold = true)) { append("nueva y solo para el bot") }; append(". Así, el día que paséis a real, solo tendrás que enviarle fondos.") }, body, Modifier.padding(bottom = 14.dp))
                        listOf("Instala Phantom desde Google Play.", "Crea una cartera nueva. Apunta en papel sus palabras de recuperación y guárdalas.", "Pulsa en tu cuenta → Copiar dirección de Solana y pégala aquí.")
                            .forEachIndexed { i, s -> Row(Modifier.padding(start = 6.dp, bottom = 6.dp)) { T("${i + 1}.", body, Modifier.width(16.dp)); T(s, body) } }
                        Spacer(Modifier.height(10.dp))
                        Fld("Dirección pública de Solana") { Inp(wallet, { wallet = it; w.wallet = it.trim() }, placeholder = "p. ej. 4Nd1mBQt…", mono = true) }
                        Msg("Nunca pegues aquí tus palabras de recuperación ni tu clave privada. El bot solo necesita la dirección pública.", C.amber, C.rgba(245, 176, 65, .1f))
                    }
                    "capital" -> {
                        H2("¿Con cuánto dinero ficticio empiezas?")
                        T("Es dinero de mentira para probar la estrategia. Podrás reiniciarlo cuando quieras desde Ajustes.", body, Modifier.padding(bottom = 14.dp))
                        val presets = c.o("capital").a("presets").map { it.n() }
                        Column(Modifier.padding(bottom = 16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            presets.chunked(2).forEach { row -> Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                row.forEach { pv ->
                                    val on = (capital.replace(".", "").replace(",", ".").toDoubleOrNull() ?: -1.0) == pv
                                    val sh = RoundedCornerShape(12.dp)
                                    Box(Modifier.weight(1f).heightIn(min = 56.dp).clip(sh).background(if (on) C.rgba(74, 222, 128, .1f).compositeOver(C.panel2) else C.panel2)
                                        .border(1.dp, if (on) C.green else C.border2, sh).clickable { capital = Fmt.num(pv, 0, 2).replace(".", ""); w.capital = capital; so.wizRev++ },
                                        contentAlignment = Alignment.Center) { T("${Fmt.f0(pv)} $", ts(18f, if (on) C.green else C.text, weight = FontWeight.SemiBold)) }
                                }
                            } }
                        }
                        Fld("Otra cantidad (de ${Fmt.f0(c.o("capital").n("min"))} a ${Fmt.f0(c.o("capital").n("max"))} $)") {
                            Inp(capital, { capital = it; w.capital = it }, big = true, mono = true, keyboard = KeyboardType.Decimal)
                        }
                    }
                    "perfil" -> {
                        H2("¿Cuánto quieres arriesgar?")
                        T("Elige un perfil. Podrás afinar cada regla después en Ajustes.", body, Modifier.padding(bottom = 14.dp))
                        ProfileCards(d, profile) { profile = it; w.profile = it }
                    }
                    else -> {
                        val p = c.o("profiles").o(w.profile)
                        H2("Todo listo")
                        val sh = RoundedCornerShape(14.dp)
                        Column(Modifier.fillMaxWidth().padding(bottom = 16.dp).clip(sh).border(1.dp, C.border, sh)) {
                            val rows = arrayListOf("Usuario" to (u.s("username") ?: ""))
                            if (!u.b("legacy")) rows.add("Capital ficticio" to "${Fmt.f2(w.capital.replace(".", "").replace(",", ".").toDoubleOrNull() ?: 0.0)} $")
                            rows.add("Perfil" to (p.s("label") ?: ""))
                            rows.add("Cartera" to (if (w.wallet.isNotEmpty()) w.wallet.take(6) + "…" + w.wallet.takeLast(4) else "pendiente"))
                            rows.forEachIndexed { i, (k, v) ->
                                Row(Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 12.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                                    T(k, ts(15f, C.muted)); T(v, ts(15f, C.text, mono = k == "Cartera", weight = FontWeight.Bold))
                                }
                                if (i < rows.size - 1) Box(Modifier.fillMaxWidth().height(1.dp).background(C.border))
                            }
                        }
                        T("Al pulsar el botón, tu bot empieza a buscar y comprar en simulado con tus reglas.", ts(15f, C.muted))
                    }
                }
                Msg(so.wizMsg, modifier = Modifier.padding(top = 4.dp, bottom = 12.dp))
            }
            Row(Modifier.fillMaxWidth().background(Brush.verticalGradient(0f to Color.Transparent, 0.3f to C.bg)).padding(start = 20.dp, end = 20.dp, top = 16.dp, bottom = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                if (w.step > 0) GhostBtn("Atrás") { w.step--; so.wizMsg = ""; so.wizRev++ }
                if (id == "cartera") LinkBtn("Más tarde") { w.wallet = ""; w.step++; so.wizRev++ }
                BigBtn(if (last) "Encender mi bot" else "Siguiente", Modifier.weight(1f), enabled = !so.saving) { so.wizardNext() }
            }
        }
    }
}

// ---------------------------------------------------------------- Ajustes
@Composable
fun SettingRow(d: Desk, def: JsonObject, value: kotlinx.serialization.json.JsonElement?, changed: Boolean, label: String? = null, offText: String? = null,
               enabled: Boolean = true, showRange: Boolean = true, onChange: (Double) -> Unit) {
    val so = d.socios
    val mn = def.n("min"); val mx = def.n("max"); val step = def.n("step").let { if (it == 0.0) 1.0 else it }
    Column(Modifier.fillMaxWidth().padding(vertical = 12.dp)) {
        Row(Modifier.fillMaxWidth().padding(bottom = 8.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Bottom) {
            T(label ?: def.s("label") ?: "", ts(15f, C.text, weight = FontWeight.SemiBold), Modifier.weight(1f))
            T(offText ?: so.fmtSetting(def, value), ts(20f, if (changed) C.amber else C.green, mono = true, weight = FontWeight.Bold), maxLines = 1)
        }
        val steps = ((mx - mn) / step).roundToInt()
        WebSlider(value.n().coerceIn(mn, mx), mn, mx, enabled) { f ->
            val k = ((f - mn) / step).roundToInt(); onChange(roundStep(mn + k * step, step))
        }
        if (showRange) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            T(so.fmtSetting(def, JsonPrimitive(mn)), ts(11f, C.muted, mono = true)); T(so.fmtSetting(def, JsonPrimitive(mx)), ts(11f, C.muted, mono = true))
        }
        T(def.s("help") ?: "", ts(13f, C.muted), Modifier.padding(top = 6.dp))
    }
}

/** Igual que el <input type=range> de Chrome con accent-color verde: pista fina y bolita. */
@Composable
fun WebSlider(value: Double, mn: Double, mx: Double, enabled: Boolean, onChange: (Double) -> Unit) {
    val frac = if (mx > mn) ((value - mn) / (mx - mn)).toFloat().coerceIn(0f, 1f) else 0f
    var wPx by remember { mutableStateOf(1f) }
    val cb by rememberUpdatedState(onChange)
    val thumb = 16.dp; val track = 6.dp
    Box(Modifier.fillMaxWidth().height(32.dp).alpha(if (enabled) 1f else .5f)
        .onSizeChanged { wPx = it.width.toFloat() }
        .pointerInput(enabled, mn, mx) { if (enabled) detectTapGestures { o -> sliderPick(o.x, wPx, thumb.toPx(), mn, mx, cb) } }
        .pointerInput(enabled, mn, mx) { if (enabled) detectHorizontalDragGestures { ch, _ -> sliderPick(ch.position.x, wPx, thumb.toPx(), mn, mx, cb) } }
        .drawBehind {
            val tp = thumb.toPx(); val th = track.toPx(); val cy = size.height / 2
            val cx = tp / 2 + frac * (size.width - tp)
            val r = androidx.compose.ui.geometry.CornerRadius(th / 2)
            drawRoundRect(Color(0xFF3B4250), androidx.compose.ui.geometry.Offset(0f, cy - th / 2), androidx.compose.ui.geometry.Size(size.width, th), r)
            drawRoundRect(Color(0xFF8A919C), androidx.compose.ui.geometry.Offset(0f, cy - th / 2), androidx.compose.ui.geometry.Size(size.width, th), r, style = androidx.compose.ui.graphics.drawscope.Stroke(1.dp.toPx()))
            drawRoundRect(C.green, androidx.compose.ui.geometry.Offset(0f, cy - th / 2), androidx.compose.ui.geometry.Size(cx, th), r)
            drawCircle(C.green, tp / 2, androidx.compose.ui.geometry.Offset(cx, cy))
        })
}

private fun sliderPick(x: Float, w: Float, tp: Float, mn: Double, mx: Double, onChange: (Double) -> Unit) {
    val f = ((x - tp / 2) / (w - tp).coerceAtLeast(1f)).coerceIn(0f, 1f)
    onChange(mn + f * (mx - mn))
}

fun roundStep(x: Double, step: Double): Double {
    val dec = step.toBigDecimal().stripTrailingZeros().scale().coerceAtLeast(0)
    return java.math.BigDecimal(Math.round(x / step) * step).setScale(dec, java.math.RoundingMode.HALF_UP).toDouble()
}

@Composable
fun Divider() = Box(Modifier.fillMaxWidth().height(1.dp).background(C.border))

@Composable
@OptIn(ExperimentalLayoutApi::class)
fun AjustesSheet(d: Desk) {
    val so = d.socios
    val me = so.me ?: return; val u = so.user() ?: return; val c = so.catalog() ?: return
    val ctx = LocalContext.current; val uri = LocalUriHandler.current
    val cur = so.currentValues()
    val prof = so.matchProfile(so.draft)
    val tiersOn = u.o("rules").b("active") && c.has("tiers")
    val tierKeys = if (tiersOn) c.o("tiers").objs("settings").mapNotNull { it.s("key") }.filter { it != "maxOpenPositions" } else emptyList()
    val admin = u.s("role") == "admin"
    val dirty = so.dirty()
    var askReset by remember { mutableStateOf(false) }
    var askCode by remember { mutableStateOf<String?>(null) }
    var editWallet by remember { mutableStateOf(false) }
    var capTxt by remember { mutableStateOf("") }
    var passOld by remember { mutableStateOf("") }; var passNew by remember { mutableStateOf("") }
    Box(Modifier.fillMaxSize().background(C.bg)) {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(start = 16.dp, end = 16.dp, top = 18.dp, bottom = 140.dp)) {
            Row(Modifier.fillMaxWidth().padding(vertical = 8.dp).padding(bottom = 14.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Column {
                    T("Ajustes de", ts(11f, C.muted))
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        T(u.s("username") ?: "", ts(24f, C.text, weight = FontWeight.Bold, ls = -0.01f, lh = 1.2f)); if (admin) TagPill("admin")
                    }
                }
                GhostBtn("Cerrar") { so.closeAjustes() }
            }
            SetGroup {
                H3("Perfil de riesgo") { TagPill(prof?.let { c.o("profiles").o(it).s("label") } ?: "A medida", amber = prof == null) }
                ProfileCards(d, prof) { so.pickProfile(it) }
                T("Los cambios se aplican a las compras nuevas. Lo que ya está abierto sigue con las reglas con las que se compró.", ts(11f, C.muted))
            }
            for (g in c.objs("groups")) {
                val gid = g.s("id")
                val defs = c.objs("settings").filter { it.s("group") == gid && it.s("key") !in tierKeys }
                val hasTierKeys = tiersOn && c.objs("settings").any { it.s("group") == gid && it.s("key") in tierKeys }
                SetGroup {
                    H3(g.s("label") ?: "")
                    if (hasTierKeys) T(buildAnnotatedString {
                        append("Con las reglas por niveles encendidas, el tamaño de compra, los filtros de entrada, el stop y el trailing se ajustan en ")
                        withStyle(sp(C.muted, bold = true)) { append("☰ Reglas") }; append(", uno por nivel.")
                        if (gid == "compras") append(" Aquí queda el total de compras abiertas a la vez.")
                    }, ts(11f, C.muted), Modifier.padding(bottom = 14.dp))
                    defs.forEachIndexed { i, def ->
                        val key = def.s("key")!!
                        if (def.s("kind") == "hours") {
                            Column(Modifier.padding(vertical = 12.dp)) {
                                Row(Modifier.fillMaxWidth().padding(bottom = 8.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                                    T(def.s("label") ?: "", ts(15f, C.text, weight = FontWeight.SemiBold)); T(so.fmtSetting(def, so.draft[key]), ts(20f, C.green, mono = true))
                                }
                                var hv by remember(key) { mutableStateOf(so.draft[key].s() ?: "") }
                                Inp(hv, { hv = it; so.draft[key] = JsonPrimitive(it.trim()) }, placeholder = "vacío = 24 h · p. ej. 08:00-23:00", mono = true)
                                T(def.s("help") ?: "", ts(13f, C.muted), Modifier.padding(top = 6.dp))
                            }
                        } else SettingRow(d, def, so.draft[key], !so.same(so.draft[key], cur[key])) { so.draft[key] = JsonPrimitive(it) }
                        if (i < defs.size - 1) Divider()
                    }
                }
            }
            val wallet = u.o("wallet").s("address")
            SetGroup {
                H3("Mi cartera de Solana")
                if (wallet != null) {
                    WalletBox(wallet)
                    Row(Modifier.padding(bottom = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        GhostBtn("Copiar") { copy(ctx, wallet); d.toast("Dirección copiada.") }
                        GhostBtn("Ver en Solscan") { uri.openUri("https://solscan.io/account/$wallet") }
                        GhostBtn("Cambiar") { editWallet = true }
                    }
                } else {
                    Msg("Aún no has añadido la cartera del bot. Créala en Phantom y pega aquí su dirección pública.", C.amber, C.rgba(245, 176, 65, .1f), Modifier.padding(bottom = 14.dp))
                    BigBtn("Añadir cartera", Modifier.padding(bottom = 8.dp)) { editWallet = true }
                }
                T("Solo se guarda la dirección pública. Mientras todo sea simulado, el bot no la usa para operar.", ts(11f, C.muted))
            }
            val n = me.o("notify")
            SetGroup {
                H3("Avisos al móvil")
                NotifyToggle(d)
                if (n?.s("topic") != null) {
                    T(buildAnnotatedString { append("También puedes usar la app gratuita "); withStyle(sp(C.text, bold = true)) { append("ntfy") }; append(" y suscribirte a tu canal. Te avisará cuando salte o termine tu modo tormenta y cuando se encienda o apague tu bot.") },
                        ts(11f, C.text), Modifier.padding(top = 12.dp, bottom = 14.dp))
                    WalletBox(n.s("topic")!!)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        GhostBtn("Copiar canal") { copy(ctx, n.s("topic")!!); d.toast("Canal copiado.") }
                        GhostBtn("Abrir en ntfy") { try { uri.openUri("ntfy://${(n.s("server") ?: "").removePrefix("https://").removePrefix("http://")}/${n.s("topic")}") } catch (_: Exception) { d.toast("Instala ntfy desde Google Play.") } }
                    }
                }
            }
            SetGroup {
                H3("Simulación")
                T(buildAnnotatedString {
                    append("Empezaste con "); withStyle(sp(C.text, bold = true)) { append(if (u.has("initialCapital")) "${Fmt.f2(u.n("initialCapital"))} $" else "el capital de siempre") }
                    append(" ficticios. Reiniciar borra tus posiciones y operaciones simuladas (se guarda una copia en el PC) y vuelve a empezar.")
                }, ts(11f, C.text), Modifier.padding(bottom = 14.dp))
                Row(Modifier.padding(bottom = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Inp(capTxt, { capTxt = it }, Modifier.weight(1f), placeholder = "nuevo capital, p. ej. 500", mono = true, keyboard = KeyboardType.Decimal)
                    GhostBtn("Reiniciar simulación", danger = true) { if (so.resetSim(capTxt, false)) askReset = true }
                }
            }
            SetGroup {
                H3("Cuenta")
                Column(Modifier.padding(bottom = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Inp(passOld, { passOld = it }, placeholder = "contraseña actual", password = true)
                    Inp(passNew, { passNew = it }, placeholder = "nueva (al menos 12 caracteres)", password = true)
                    GhostBtn("Cambiar contraseña", Modifier.fillMaxWidth()) { so.changePassword(passOld, passNew) { passOld = ""; passNew = "" } }
                }
                Row { GhostBtn("Cerrar sesión", danger = true) { so.logout() } }
            }
            if (admin) SetGroup {
                H3("Socios") { TagPill("admin") }
                val us = so.users
                if (us == null) T("Cargando…", ts(11f, C.muted)) else if (us.isEmpty()) T("Aún no hay socios.", ts(11f, C.muted))
                else Column(Modifier.padding(bottom = 12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    for (x in us) {
                        val dk = x.o("desk")
                        val info = (if (x.b("setupDone")) (if (dk != null) "${Fmt.f2(dk.n("current"))} $ · ${Fmt.f0(dk.n("open"))} abiertas${if (dk.b("storm")) " · ⛈" else ""}${if (dk.b("paused")) " · apagado" else ""}" else "") else "bienvenida pendiente") + (if (x.b("walletSet")) "" else " · sin cartera")
                        FlowRow(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(C.panel2).padding(10.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            T(x.s("username") ?: "", ts(15f, C.text, weight = FontWeight.Bold)); if (x.s("role") == "admin") TagPill("admin")
                            SmallBtn("🔑 Código") { askCode = x.s("username") }
                            T(info, ts(11f, C.muted))
                        }
                    }
                }
                BigBtn("Crear invitación", Modifier.padding(bottom = 8.dp)) { so.createInvite() }
                so.inviteCode?.let { code ->
                    WalletBox(code, big = true)
                    Row(Modifier.padding(bottom = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        GhostBtn("Copiar mensaje") { copy(ctx, so.inviteMessage(code)); d.toast("Mensaje copiado.") }
                        GhostBtn("Compartir") { share(ctx, so.inviteMessage(code)) }
                    }
                    T("Se usa una sola vez y caduca en 7 días.", ts(11f, C.muted))
                }
                so.resetCode?.let { (who, rc) ->
                    T(buildAnnotatedString { append("Código para "); withStyle(sp(C.text, bold = true)) { append(who) }; append(":") }, ts(11f, C.muted))
                    WalletBox(rc, big = true)
                    Row(Modifier.padding(bottom = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        GhostBtn("Copiar mensaje") { copy(ctx, so.resetMessage(who, rc)); d.toast("Mensaje copiado.") }
                        GhostBtn("Compartir") { share(ctx, so.resetMessage(who, rc)) }
                    }
                    T("Se usa una sola vez y caduca en 24 h.", ts(11f, C.muted))
                }
            }
            T("Todo es simulado: no se mueve dinero real.", ts(11f, C.muted), Modifier.fillMaxWidth(), align = TextAlign.Center)
        }
        if (dirty) SaveBar(Modifier.align(Alignment.BottomCenter).padding(bottom = 56.dp), "Guardar cambios", { so.resetDraft() }, { so.saveSettings() }, !so.saving)
    }
    askCode?.let { name ->
        ConfirmDialog("¿Crear un código para que $name ponga una contraseña nueva? Vale 24 h y una vez; el anterior deja de valer.",
            onYes = { askCode = null; so.createResetCode(name) }, onNo = { askCode = null })
    }
    if (askReset) ConfirmDialog("¿Reiniciar tu simulación con ${Fmt.f2(capTxt.replace(".", "").replace(",", ".").toDoubleOrNull() ?: 0.0)} $ ficticios? Se cerrará todo lo simulado y empezarás de cero.",
        onYes = { askReset = false; so.resetSim(capTxt, true) }, onNo = { askReset = false })
    if (editWallet) PromptDialog("Pega la dirección pública de Solana de la cartera del bot (nunca las palabras de recuperación):", u.o("wallet").s("address") ?: "",
        onOk = { editWallet = false; so.setWallet(it) }, onCancel = { editWallet = false })
}

@Composable
fun WalletBox(text: String, big: Boolean = false) {
    val sh = RoundedCornerShape(10.dp)
    Box(Modifier.fillMaxWidth().padding(bottom = 10.dp).clip(sh).background(C.panel2).border(1.dp, C.border2, sh).padding(12.dp)) {
        T(text, ts(if (big) 22f else 13f, C.text, mono = true, ls = if (big) 0.08f else 0f), Modifier.fillMaxWidth(), align = if (big) TextAlign.Center else null)
    }
}

@Composable
fun SaveBar(modifier: Modifier, label: String, onUndo: () -> Unit, onSave: () -> Unit, enabled: Boolean) {
    Row(modifier.fillMaxWidth().background(C.rgba(16, 21, 30, .96f)).drawTopBorder().padding(horizontal = 16.dp, vertical = 12.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        GhostBtn("Deshacer", onClick = onUndo); BigBtn(label, Modifier.weight(1f), enabled = enabled, onClick = onSave)
    }
}

fun Modifier.drawTopBorder(c: Color = C.border2): Modifier = this.drawBehind { drawRect(c, Offset.Zero, Size(size.width, 1.dp.toPx())) }

/** Interruptor de los avisos nativos de cada compra y cada venta. */
@Composable
fun NotifyToggle(d: Desk, compact: Boolean = false) {
    val ctx = LocalContext.current
    var on by remember { mutableStateOf(d.store.notifyTrades) }
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Column(Modifier.weight(1f)) {
            T("Avisar en este móvil de cada compra y cada venta", ts(if (compact) 12f else 15f, C.text, weight = FontWeight.SemiBold))
            T("Un aviso en cada compra y en cada venta (con la ganancia o la pérdida y el importe), aunque la app esté cerrada.", ts(if (compact) 11f else 13f, C.muted), Modifier.padding(top = 4.dp))
        }
        Sw(on, if (on) "Sí" else "No") { v -> on = v; d.store.notifyTrades = v; TradeWatch.sync(ctx) }
    }
}

// ---------------------------------------------------------------- Reglas por niveles
private val TIER_INFO = mapOf(
    "estricta" to ("Prioritaria · siempre encendida" to "La regla principal. El bot la mira primero en cada búsqueda. Es la más exigente y la que mejor salió en el análisis nocturno, pero aún no está probada en vivo."),
    "intermedia" to ("Segunda" to "Solo se mira si la estricta no ha llenado los huecos. Busca monedas que ya han subido mucho en 6 h sin estar en mitad de un pico. Se afina en el análisis nocturno."),
    "laxa" to ("Última" to "Las reglas de antes, solo volumen y liquidez. Se mira la última, con compras pequeñas. En el último mes perdieron dinero: mejor encenderla solo para que el bot no esté parado.")
)
private val TIER_GROUPS = listOf(
    "Compra" to listOf("allocPct", "maxOpenPositions"),
    "Cuándo compra" to listOf("minVolumeH1", "minLiquidityUsd", "minRise6hPct", "minRise1hPct", "maxTradeDensity60", "maxRise5mPct"),
    "Cuándo vende" to listOf("stopLossPct", "trailActivatePct", "trailRetracePct", "maxHoldMin", "maxHoldBelowPct")
)
private val TIER_LABEL_OVERRIDE = mapOf("maxOpenPositions" to "Compras abiertas de este nivel (máx.)", "allocPct" to "Tamaño de cada compra")
private val OFF_KEYS = setOf("minRise6hPct", "minRise1hPct", "maxTradeDensity60", "maxRise5mPct")

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ReglasSheet(d: Desk) {
    val so = d.socios
    val c = so.catalog() ?: return; val rd = so.rulesDraft ?: return; val saved = so.savedRules()
    val (closed, open) = so.tierStats()
    val fmtUsd = { x: Double -> "${if (x >= 0) "+" else ""}${Fmt.f2(x)} $" }
    val active = rd.b("active")
    Box(Modifier.fillMaxSize().background(C.bg)) {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(start = 16.dp, end = 16.dp, top = 18.dp, bottom = 140.dp)) {
            Row(Modifier.fillMaxWidth().padding(vertical = 8.dp).padding(bottom = 14.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Column { T("Reglas de compra de", ts(11f, C.muted)); T(so.user().s("username") ?: "", ts(24f, C.text, weight = FontWeight.Bold, ls = -0.01f, lh = 1.2f)) }
                GhostBtn("Cerrar") { so.closeAjustes() }
            }
            SetGroup {
                H3("Reglas por niveles") { Spacer(Modifier.weight(1f)); Sw(active, if (active) "Encendidas" else "Apagadas") { so.setRulesActive(it) } }
                T(buildAnnotatedString {
                    append("En cada búsqueda el bot mira primero la regla "); withStyle(sp(C.text, bold = true)) { append("estricta") }
                    append(". Si no encuentra nada o le quedan huecos, pasa a la "); withStyle(sp(C.text, bold = true)) { append("intermedia") }
                    append(" y luego a la "); withStyle(sp(C.text, bold = true)) { append("laxa") }
                    append(", si están encendidas. Cada regla tiene su tamaño de compra, su tope de compras abiertas y su stop y trailing. Una compra conserva siempre las ventas de la regla que la abrió.")
                }, ts(11f, C.text), Modifier.padding(bottom = 14.dp))
                val prev = closed["antes"]
                T("${if (active) "" else "Apagadas: el bot compra como hasta ahora, con los valores de ⚙ Ajustes. Enciéndelas y guarda para usar los niveles. "}El total de compras abiertas a la vez se fija en ⚙ Ajustes (${so.user().o("settings")?.get("maxOpenPositions")?.let { Fmt.f0(it.n()) } ?: "–"}).${prev?.let { " Compras de antes de los niveles: ${it.n} cerradas, ${fmtUsd(it.pnl)}." } ?: ""}",
                    ts(11f, C.muted))
            }
            Column(Modifier.alpha(if (active) 1f else .55f)) {
                rd.objs("tiers").forEachIndexed { i, t ->
                    val tid = t.s("id") ?: ""
                    val fixed = tid == "estricta"; val en = t.b("enabled")
                    var expanded by remember(tid) { mutableStateOf(fixed || en) }
                    SetGroup(Modifier.alpha(if (en) 1f else .6f)) {
                        androidx.compose.foundation.layout.FlowRow(Modifier.fillMaxWidth().padding(bottom = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Box(Modifier.size(22.dp).background(C.panel2, CircleShape).align(Alignment.CenterVertically), contentAlignment = Alignment.Center) { T("${i + 1}", ts(12f, C.text, lh = 1f)) }
                            T("REGLA ${(t.s("label") ?: "").uppercase(Fmt.ES)}", ts(13f, C.muted, weight = FontWeight.Bold, ls = 0.06f), Modifier.align(Alignment.CenterVertically))
                            Box(Modifier.align(Alignment.CenterVertically)) { TagPill(TIER_INFO[tid]?.first ?: "", amber = !fixed) }
                            if (!fixed) Box(Modifier.align(Alignment.CenterVertically)) { Sw(en, if (en) "Encendida" else "Apagada") { so.setTierEnabled(i, it) } }
                        }
                        T(TIER_INFO[tid]?.second ?: "", ts(11f, C.text), Modifier.padding(bottom = 14.dp))
                        val o = closed[tid]; val op = open[tid] ?: 0
                        T(if (o == null && op == 0) buildAnnotatedString { withStyle(sp(C.muted)) { append("Sin compras todavía.") } } else buildAnnotatedString {
                            if (o != null) { append("${o.n} cerradas · ${o.win} ganadas · "); withStyle(sp(C.pn(o.pnl >= 0), bold = true)) { append(fmtUsd(o.pnl)) } } else append("0 cerradas")
                            if (op > 0) append(" · $op abierta${if (op > 1) "s" else ""}")
                        }, ts(11f, C.text, mono = true), Modifier.padding(bottom = 14.dp))
                        T("${if (expanded) "▼" else "▶"}  Valores de esta regla", ts(13f, C.muted), Modifier.clickable { expanded = !expanded }.padding(vertical = 4.dp))
                        if (expanded) for ((gl, keys) in TIER_GROUPS) {
                            T(gl.uppercase(Fmt.ES), ts(12f, C.muted, ls = 0.06f), Modifier.padding(top = 14.dp))
                            keys.forEachIndexed { ki, k ->
                                val def = c.o("tiers").objs("settings").find { it.s("key") == k } ?: return@forEachIndexed
                                val v = t[k]
                                val changed = saved != null && !so.same(v, saved.objs("tiers").getOrNull(i)?.get(k))
                                val off = k in OFF_KEYS && !(v.n() > 0)
                                SettingRow(d, def, v, changed, TIER_LABEL_OVERRIDE[k], if (k == "maxHoldMin" && !(v.n() > 0)) "sin tope" else if (off) "no se mira" else null, enabled = en, showRange = false) { so.setTierValue(i, k, it) }
                                if (ki < keys.size - 1) Divider()
                            }
                        }
                    }
                }
            }
            T("Los cambios se aplican a las compras nuevas. Todo es simulado: no se mueve dinero real.", ts(11f, C.muted), Modifier.fillMaxWidth(), align = TextAlign.Center)
        }
        if (so.rulesDirty()) SaveBar(Modifier.align(Alignment.BottomCenter).padding(bottom = 56.dp), "Guardar reglas", { so.rulesDraft = so.savedRules() }, { so.saveRules() }, !so.saving)
    }
}

// ---------------------------------------------------------------- Configuración (modal)
@Composable
fun ConfigModal(d: Desk) {
    if (!d.rulesOpen) return
    val c = d.cfg(); val ctx = LocalContext.current; val uri = LocalUriHandler.current
    var token by remember { mutableStateOf(d.store.token) }
    var url by remember { mutableStateOf(d.store.url) }
    var ghRepo by remember { mutableStateOf(d.store.ghRepo) }
    var ghWf by remember { mutableStateOf(d.store.ghWorkflow) }
    var ghTok by remember { mutableStateOf(d.store.ghToken) }
    val storm = d.remote.o("stormMode")
    val rules = listOf(
        "Universo: tokens graduados de pump.fun en Solana (DexScreener + GeckoTerminal).",
        "Filtro: volumen 1h ≥ \$${Fmt.f0(c.n("minVolume1hUsd"))} y liquidez ≥ \$${Fmt.f0(c.n("minLiquidityUsd"))}.",
        "Tamaño: ${Fmt.f0(c.n("allocPct") * 100)} % del saldo por entrada · máximo ${Fmt.f0(c.n("maxOpenPositions"))} posiciones abiertas.",
        "Stop duro: −${Fmt.f0(c.n("stopLossPct") * 100)} % desde la entrada.",
        "Trailing: se arma a +${Fmt.f0(c.n("trailActivatePct") * 100)} % y cierra al retroceder ${Fmt.f0(c.n("trailRetracePct") * 100)} % desde el máximo.",
        "Costes simulados: comisión ${Fmt.f2(c.n("feePct") * 100)} % y slippage ${Fmt.f2(c.n("slippagePct") * 100)} % por lado.",
        if (storm.n("exitTrades") > 0) "Suelo: −${Fmt.f0(c.n("drawdownLimitPct") * 100)} % del capital de trabajo (con baúl, su tope es el capital inicial). Al perforarlo, Bot 7 (Tormenta) bloquea compras hasta que las últimas ${Fmt.f0(storm.n("exitTrades"))} compras ficticias vendidas sumen en positivo (o hasta pulsar «Salir de tormenta»)."
        else "Suelo: −${Fmt.f0(c.n("drawdownLimitPct") * 100)} % del capital de trabajo (con baúl, su tope es el capital inicial). Al perforarlo, Bot 7 (Tormenta) bloquea compras hasta ≥ ${Fmt.f0(c.n("stormExitWinRate") * 100)} % de acierto en ${Fmt.f0(c.n("stormWindowSize"))} operaciones ficticias.",
        "Refresco: estado del worker y precios en vivo cada ${POLL_MS / 1000} s; el worker decide entradas y salidas cada ~30 min."
    )
    val small = ts(11f, C.muted)
    val h4 = ts(13f, C.text, weight = FontWeight.Bold)
    Scrim({ d.rulesOpen = false }) {
        val sh = RoundedCornerShape(8.dp)
        BoxWithConstraints(Modifier.fillMaxSize().padding(16.dp), contentAlignment = Alignment.Center) {
            Column(Modifier.widthIn(max = 640.dp).fillMaxWidth().heightIn(max = maxHeight * 0.9f / 1f).clip(sh).background(C.panel).border(1.dp, C.border2, sh).noRipple { }
                .verticalScroll(rememberScrollState()).padding(16.dp)) {
                Row(Modifier.fillMaxWidth().padding(bottom = 10.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    T("Configuración", ts(17f, C.text, weight = FontWeight.SemiBold)); Btn("✕") { d.rulesOpen = false }
                }
                Column(Modifier.padding(start = 6.dp, top = 12.dp, bottom = 12.dp)) {
                    for (r in rules) Row { T("•", ts(12f, C.text, mono = true, lh = 1.7f), Modifier.width(12.dp)); T(r, ts(12f, C.text, mono = true, lh = 1.7f)) }
                }
                T("Bot en el PC de casa", h4, Modifier.padding(top = 16.dp, bottom = 4.dp))
                T("Cuando el PC está encendido, la app lee el estado directamente de él cada pocos segundos y los botones «Encender/Apagar bot», «Buscar ahora» y «Salir de tormenta» actúan sobre él. Apagado no compra nada, pero sigue vigilando lo abierto (stop y trailing) hasta venderlo. Para verlo en vivo y usar los botones, escribe la clave del PC (está en local\\config.json del bot). La dirección la encuentra sola; rellénala solo si quieres forzar otra. Se guarda solo en este móvil, cifrada con el almacén de claves de Android.", small)
                Column(Modifier.padding(vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Input(token, { token = it }, Modifier.weight(1f), "clave del PC", password = true, size = 15f, pad = PaddingValues(horizontal = 12.dp, vertical = 10.dp))
                        Input(url, { url = it }, Modifier.weight(1f), "https://….trycloudflare.com (automática)", size = 15f, pad = PaddingValues(horizontal = 12.dp, vertical = 10.dp))
                    }
                    Btn("Guardar", BtnKind.GREEN, Modifier.fillMaxWidth()) { d.savePc(token, url) }
                }
                T(d.pcFeedback, ts(11f, C.muted, mono = true))
                T("Avisos al móvil", h4, Modifier.padding(top = 16.dp, bottom = 4.dp))
                NotifyToggle(d, compact = true)
                val n = if (d.pcLive()) d.pc.info.o("notify") else null
                if (n?.s("topic") == null) T(if (d.pcLive()) "El bot del PC aún no tiene avisos ntfy (actualízalo)." else "Conecta con el PC (con su clave) para ver también el canal de avisos ntfy.", small, Modifier.padding(top = 8.dp))
                else {
                    T("El bot también avisa por la app ntfy cuando salta o termina el modo tormenta y cuando se enciende o apaga. Canal (no lo compartas):", small, Modifier.padding(top = 8.dp))
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        T(n.s("topic")!!, ts(11f, C.text, mono = true, weight = FontWeight.Bold), Modifier.weight(1f))
                        Btn("Copiar") { copy(ctx, n.s("topic")!!); d.toast("Canal copiado.") }
                    }
                }
                T("Lanzar el worker desde aquí (opcional)", h4, Modifier.padding(top = 16.dp, bottom = 4.dp))
                T("Con un Fine-grained PAT (Actions: Read and write) sobre el repo del worker, el botón «Ejecutar 1 ciclo» lanza el workflow sin esperar a los minutos :07 y :37. El token solo se guarda en este móvil.", small)
                Column(Modifier.padding(vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Input(ghRepo, { ghRepo = it }, Modifier.weight(1f), "usuario/repo", size = 15f, pad = PaddingValues(horizontal = 12.dp, vertical = 10.dp))
                        Input(ghWf, { ghWf = it }, Modifier.weight(1f), "worker-pipeline.yml", size = 15f, pad = PaddingValues(horizontal = 12.dp, vertical = 10.dp))
                    }
                    Input(ghTok, { ghTok = it }, Modifier.fillMaxWidth(), "github_pat_…", password = true, size = 11f)
                    Btn("Guardar", BtnKind.GREEN, Modifier.fillMaxWidth()) {
                        d.store.ghRepo = ghRepo.trim(); d.store.ghWorkflow = ghWf.trim(); d.store.ghToken = ghTok.trim(); d.ghFeedback = "Guardado en este móvil (cifrado)."
                    }
                }
                T(d.ghFeedback, ts(11f, C.muted, mono = true))
            }
        }
    }
}
