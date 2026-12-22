package com.pgop.cryptotrading

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.ScrollState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.test.core.app.ApplicationProvider
import com.github.takahirom.roborazzi.captureRoboImage
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.time.Instant
import java.time.ZoneId

/**
 * Capturas de la app con los mismos datos fijos que las capturas de la web
 * (state.json y me.json), para compararlas pantalla a pantalla.
 */
const val TALL = "w412dp-h2400dp-xhdpi"

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w412dp-h915dp-xhdpi")
class ScreensTest {
    @get:Rule val rule = createComposeRule()
    private val NOW = Instant.parse("2026-12-17T09:29:05Z").toEpochMilli()
    private val out = "build/outputs/roborazzi"

    private fun res(name: String) = javaClass.classLoader!!.getResource(name).readText()

    private fun desk(login: Boolean = true): Desk {
        Shots.active = true
        Fmt.zone = ZoneId.of("Europe/Madrid")
        java.util.TimeZone.setDefault(java.util.TimeZone.getTimeZone("Europe/Madrid"))
        val st = Store.plain(ApplicationProvider.getApplicationContext())
        st.token = if (login) "t" else ""; st.user = if (login) "pablo" else ""
        val d = Desk(st, clock = { NOW })
        val s = parseObj(res("state.json"))!!
        d.pc.url = "https://fakepc.test"; d.pc.host = "Pablo-PC"
        if (login) {
            d.pc.info = s.o("live"); d.pc.lastOk = NOW; d.pc.skew = 0
            d.netState.syncs = 2; d.netState.latency = 9; d.netState.lastOk = NOW
            d.socios.me = parseObj(res("me.json"))
            d.socios.health = parseObj("""{"ok":true,"accounts":true}""")
        }
        d.applyRemote(s)
        d.nowTick = NOW
        return d
    }

    private fun shot(name: String, content: @Composable () -> Unit) {
        rule.setContent { content() }
        rule.waitForIdle()
        rule.onRoot().captureRoboImage("$out/$name.png")
    }

    /** Una tarjeta suelta: ventana alta para que no se corte y captura solo la tarjeta. */
    private fun sec(name: String, content: @Composable () -> Unit) {
        rule.setContent { Box(Modifier.background(C.bg).padding(8.dp).fillMaxWidth().wrapContentHeight().testTag("sec")) { content() } }
        rule.waitForIdle()
        rule.onNodeWithTag("sec").captureRoboImage("$out/$name.png")
    }

    @Composable
    private fun Section(content: @Composable () -> Unit) {
        Box(Modifier.background(C.bg).padding(8.dp).fillMaxWidth()) { content() }
    }

    @Test fun s00_pantalla() { val d = desk(); shot("00-pantalla") { App(d) } }
    @Config(qualifiers = TALL) @Test fun s01_cabecera() { val d = desk(); sec("01-cabecera") { TopBar(d) } }
    @Config(qualifiers = TALL) @Test fun s02_capital() { val d = desk(); sec("02-capital") { CapitalCard(d, d.lastView!!) } }
    @Config(qualifiers = TALL) @Test fun s03_curva() { val d = desk(); sec("03-curva") { ChartCard(d, d.lastView!!) } }
    @Config(qualifiers = TALL) @Test fun s04_dex() { val d = desk(); sec("04-dex") { DexCard(d, d.lastView!!) } }
    @Config(qualifiers = TALL) @Test fun s05_operaciones() { val d = desk(); sec("05-operaciones") { OpsCard(d, d.lastView!!) } }
    @Config(qualifiers = TALL) @Test fun s20_estricta() { val d = desk(); d.opsFilter = "star"; sec("20-estricta") { OpsCard(d, d.lastView!!) } }
    @Config(qualifiers = TALL) @Test fun s06_analitica() { val d = desk(); sec("06-analitica") { CountersCard(d, d.lastView!!) } }
    @Config(qualifiers = TALL) @Test fun s07_agentes() { val d = desk(); sec("07-agentes") { AgentsCard(d, d.lastView!!) } }
    @Config(qualifiers = TALL) @Test fun s08_log() { val d = desk(); sec("08-log") { LogCard(d, false) } }
    @Config(qualifiers = TALL) @Test fun s09_bot7() { val d = desk(); sec("09-bot7") { SentinelCard(d, d.lastView!!) } }
    @Config(qualifiers = TALL) @Test fun s10_controles() { val d = desk(); sec("10-controles") { FeedBar(d) } }
    @Config(qualifiers = TALL) @Test fun s11_motor() { val d = desk(); d.netPrice.total = 2; sec("11-motor") { EngineBar(d) } }
    @Test fun s12_ficha() { val d = desk(); d.openPos(d.lastView!!.pos[0].id); shot("12-ficha") { App(d) } }
    @Test fun s13_configuracion() { val d = desk(); d.openRules(); shot("13-configuracion") { App(d) } }
    @Test fun s14_ajustes() {
        val d = desk(); d.socios.resetDraft(); d.socios.users = listOf(parseObj("""{"username":"pablo","role":"admin","setupDone":true,"walletSet":true,"desk":{"current":101,"open":2,"storm":false,"paused":false}}""")!!,
            parseObj("""{"username":"socio1","role":"user","setupDone":false,"walletSet":false}""")!!)
        d.socios.tab = "ajustes"; d.socios.show(Sheet.AJUSTES); shot("14-ajustes") { App(d) }
    }
    @Test fun s15_reglas() { val d = desk(); d.socios.rulesDraft = d.socios.savedRules(); d.socios.tab = "reglas"; d.socios.show(Sheet.REGLAS); shot("15-reglas") { App(d) } }
    @Test fun s16_vistalog() { val d = desk(); d.view = "log"; d.socios.tab = "log"; shot("16-vista-log") { App(d) } }
    @Test fun s21_contrasena() { val d = desk(login = false); d.socios.health = parseObj("""{"ok":true,"accounts":true}"""); d.socios.renderAuth("reset"); shot("21-contrasena") { App(d) } }
    @Test fun s17_entrar() { val d = desk(login = false); d.socios.health = parseObj("""{"ok":true,"accounts":true}"""); d.socios.renderAuth("login"); shot("17-entrar") { App(d) } }
    @Test fun s18_wizard() {
        val d = desk(); val me = parseObj(res("me.json"))!!
        d.socios.me = me.with("user" to me.o("user")!!.with("legacy" to false, "setupDone" to false))
        d.socios.afterLogin(); d.socios.wizard!!.step = 2; shot("18-bienvenida-capital") { App(d) }
    }
    @Test fun s19_aviso() {
        // El texto del aviso de operación cerrada, como imagen para revisarlo.
        val d = desk(); val t = d.remote!!.objs("trades")[0]
        shot("19-aviso-texto") { Section { Card { T("Aviso:", ts(12f, C.muted)); T(TradeWatchPreview.title(t), ts(15f, C.text)); T(TradeWatchPreview.text(t), ts(13f, C.muted)) } } }
    }
    @Test fun s20_aviso_compra() {
        // El texto del aviso de compra nueva.
        val d = desk(); val p = d.remote!!.objs("positions")[0]
        shot("20-aviso-compra") { Section { Card { T("Aviso:", ts(12f, C.muted)); T(TradeWatchPreview.openTitle(p), ts(15f, C.text)); T(TradeWatchPreview.openText(p), ts(13f, C.muted)) } } }
    }

    /** Mesa BloFin (simulada) con una foto generada por el motor del bot con datos reales de BloFin. */
    private fun bfDesk(): Desk {
        val d = desk()
        d.deskMode = "blofin"; d.hasBlofin = true
        d.blofin = parseObj(res("blofin.json")); d.blofinSource = "foto"
        return d
    }
    @Test fun s30_blofin_pantalla() { val d = bfDesk(); shot("30-blofin-pantalla") { App(d) } }
    @Config(qualifiers = TALL) @Test fun s31_blofin_capital() { val d = bfDesk(); sec("31-blofin-capital") { Column(verticalArrangement = Arrangement.spacedBy(10.dp)) { DeskBar(d); BlofinScreen(d) } } }
    @Test fun s32_barra_tres_mesas() { val d = desk(); d.hasBlofin = true; sec("32-barra-tres-mesas") { DeskBar(d) } }

    /** Memecoins grandes, dentro de la de 500. */
    private fun bigDesk(extra: String): Desk {
        val d = desk(); d.hasBlofin = true; d.shadowCap = 500.0; d.deskMode = "sim"; d.strat = "big"
        d.big = parseObj("""{"id":"grandes","capital":500,"open":0,"closed":0,$extra}""")
        return d
    }
    @Test fun s33_grandes_apagada() { val d = bigDesk(""""paused":true,"since":null,"total":500"""); org.junit.Assert.assertEquals("grandes", d.deskId()); sec("33-grandes-apagada") { DeskBar(d) } }
    @Test fun s34_grandes_en_marcha() { val d = bigDesk(""""paused":false,"since":"2026-12-16T10:00:00Z","total":512.5"""); sec("34-grandes-en-marcha") { DeskBar(d) } }
    @Test fun s35_quinientos_mismas_reglas() { val d = bigDesk(""""paused":true,"since":null,"total":500"""); d.strat = "same"; org.junit.Assert.assertEquals("sombra", d.deskId()); sec("35-500-mismas-reglas") { DeskBar(d) } }
}
