package com.pgop.cryptotrading

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.ScrollState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onRoot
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

    @Composable
    private fun Section(content: @Composable () -> Unit) {
        Box(Modifier.background(C.bg).padding(8.dp).fillMaxWidth()) { content() }
    }

    @Test fun s00_pantalla() { val d = desk(); shot("00-pantalla") { App(d) } }
    @Test fun s01_cabecera() { val d = desk(); shot("01-cabecera") { Section { TopBar(d) } } }
    @Test fun s02_capital() { val d = desk(); shot("02-capital") { Section { CapitalCard(d, d.lastView!!) } } }
    @Test fun s03_curva() { val d = desk(); shot("03-curva") { Section { ChartCard(d, d.lastView!!) } } }
    @Test fun s04_dex() { val d = desk(); shot("04-dex") { Section { DexCard(d, d.lastView!!) } } }
    @Test fun s05_operaciones() { val d = desk(); shot("05-operaciones") { Section { OpsCard(d, d.lastView!!) } } }
    @Test fun s06_analitica() { val d = desk(); shot("06-analitica") { Section { CountersCard(d, d.lastView!!) } } }
    @Test fun s07_agentes() { val d = desk(); shot("07-agentes") { Section { AgentsCard(d, d.lastView!!) } } }
    @Test fun s08_log() { val d = desk(); shot("08-log") { Section { LogCard(d, false) } } }
    @Test fun s09_bot7() { val d = desk(); shot("09-bot7") { Section { SentinelCard(d, d.lastView!!) } } }
    @Test fun s10_controles() { val d = desk(); shot("10-controles") { Section { FeedBar(d) } } }
    @Test fun s11_motor() { val d = desk(); shot("11-motor") { Section { EngineBar(d) } } }
    @Test fun s12_ficha() { val d = desk(); d.openPos(d.lastView!!.pos[0].id); shot("12-ficha") { App(d) } }
    @Test fun s13_configuracion() { val d = desk(); d.openRules(); shot("13-configuracion") { App(d) } }
    @Test fun s14_ajustes() {
        val d = desk(); d.socios.resetDraft(); d.socios.users = listOf(parseObj("""{"username":"pablo","role":"admin","setupDone":true,"walletSet":true,"desk":{"current":101,"open":2,"storm":false,"paused":false}}""")!!,
            parseObj("""{"username":"socio1","role":"user","setupDone":false,"walletSet":false}""")!!)
        d.socios.tab = "ajustes"; d.socios.show(Sheet.AJUSTES); shot("14-ajustes") { App(d) }
    }
    @Test fun s15_reglas() { val d = desk(); d.socios.rulesDraft = d.socios.savedRules(); d.socios.tab = "reglas"; d.socios.show(Sheet.REGLAS); shot("15-reglas") { App(d) } }
    @Test fun s16_vistalog() { val d = desk(); d.view = "log"; d.socios.tab = "log"; shot("16-vista-log") { App(d) } }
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
}
