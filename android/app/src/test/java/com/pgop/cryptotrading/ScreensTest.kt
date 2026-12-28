package com.pgop.cryptotrading

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.ScrollState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.*
import androidx.compose.ui.geometry.Offset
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
        d.view = "resumen"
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
    @Config(qualifiers = TALL) @Test fun s31_blofin_capital() { val d = bfDesk(); sec("31-blofin-capital") { Column(verticalArrangement = Arrangement.spacedBy(10.dp)) { DeskBar(d, open = true); BlofinScreen(d) } } }
    private fun bf8Desk(): Desk { val d = desk(); d.deskMode = "blofin8"; d.hasBlofin = true; d.hasBlofin8 = true
        d.blofin = parseObj(res("blofin8.json")); d.blofinSource = "foto"; return d }
    @Config(qualifiers = TALL) @Test fun s60_blofin8_pantalla() { val d = bf8Desk(); org.junit.Assert.assertEquals("blofin8", d.deskId()); sec("60-blofin8-pantalla") { Column(verticalArrangement = Arrangement.spacedBy(10.dp)) { DeskBar(d, open = true); BlofinScreen(d) } } }
    @Test fun s61_barra_cuatro_mesas() { val d = desk(); d.hasBlofin = true; d.hasBlofin8 = true; sec("61-barra-cuatro-mesas") { DeskBar(d) } }
    /** Mesa Inversiones con una foto generada por el motor del bot (precios inventados). */
    private fun invDesk(): Desk { val d = desk(); d.hasBlofin = true; d.hasBlofin8 = true; d.hasFer = true; d.hasInv = true; d.deskMode = "inversiones"
        d.blofin = parseObj(res("inversiones.json")); d.blofinSource = "pc"; return d }
    @Test fun s70_inversiones_pantalla() { val d = invDesk(); shot("70-inversiones-pantalla") { App(d) } }
    @Config(qualifiers = "w412dp-h5200dp-xhdpi") @Test fun s71_inversiones() { val d = invDesk(); org.junit.Assert.assertEquals("inversiones", d.deskId()); sec("71-inversiones") { Column(verticalArrangement = Arrangement.spacedBy(10.dp)) { DeskBar(d, open = true); InversionesScreen(d) } } }
    @Test fun s72_fer_pantalla() { val d = desk(); d.hasBlofin = true; d.hasBlofin8 = true; d.hasInv = true; d.deskMode = "fer"
        d.noteShadow(parseObj("""{"fer":{"id":"fer","capital":100,"since":"2026-12-24T17:00:00Z","paused":false,"reviewedAt":null,"reviewTrades":30,"open":1,"compare":{"principal":{"pnl":-0.89,"pct":-0.89,"closed":4,"meanPct":-1.2},"fer":{"pnl":0.52,"pct":0.52,"closed":1,"meanPct":5.2}}}}""")!!)
        org.junit.Assert.assertEquals("fer", d.deskId()); org.junit.Assert.assertFalse(d.canAct()); shot("72-fer-pantalla") { App(d) } }
    @Test fun s73_barra_seis_mesas() { val d = desk(); d.hasBlofin = true; d.hasBlofin8 = true; d.hasFer = true; d.hasInv = true; sec("73-barra-seis-mesas") { DeskBar(d) } }
    /** Prueba «¿Comprar ya o esperar?» con datos inventados que cubren todos los estados. */
    @Config(qualifiers = TALL) @Test fun s74_espera() { val d = desk(); d.remote = d.remote!!.with("espera" to parseObj(res("espera.json"))); sec("74-espera") { EsperaCard(d) } }
    private fun waitDesk(mode: String) = desk().also { d -> d.hasBlofin = true; d.hasBlofin8 = true; d.hasFer = true; d.hasInv = true; d.setDesk(mode)
        val j = parseObj(res("mesa-espera.json"))!!; d.noteShadow(j); d.applyRemote(merge(parseObj(res("state.json")), j)) }
    @Test fun s75_espera2_pantalla() { val d = waitDesk("espera2"); org.junit.Assert.assertEquals("espera2", d.deskId()); org.junit.Assert.assertFalse(d.canAct())
        org.junit.Assert.assertNotNull("las esperas llegan a la pantalla", d.remote.o("waits")); shot("75-espera2-pantalla") { App(d) } }
    @Test fun s76_rebote_barra() { val d = waitDesk("rebote"); org.junit.Assert.assertEquals("rebote", d.deskId()); sec("76-rebote-barra") { DeskBar(d, open = true) } }
    @Test fun s77_sin_mesas_de_espera() { val d = desk(); org.junit.Assert.assertTrue("con un bot sin ellas no salen", WAIT_DESKS.none { d.hasWait(it) }) }
    @Test fun s78_tendencia() { val d = desk()
        d.noteShadow(parseObj("""{"waitDesks":{"capital":100,"sides":[{"id":"main"},{"id":"espera2"},{"id":"rebote"}]}}""")!!)
        org.junit.Assert.assertFalse("un bot sin ella no la enseña", d.hasWait("tendencia"))
        d.setDesk("tendencia")
        d.noteShadow(parseObj("""{"waitDesks":{"since":"2026-12-28T22:30:00Z","capital":100,"sides":[{"id":"main","label":"Comprar ya","pnl":-1.28,"pct":-1.2,"closed":6},{"id":"tendencia","label":"Tendencia 3 h","pnl":2.35,"pct":2.35,"closed":4}]}}""")!!)
        org.junit.Assert.assertEquals("tendencia", d.deskId()); org.junit.Assert.assertFalse(d.canAct())
        org.junit.Assert.assertEquals("no pisa la comparación de las que esperan", 3, d.waitDesks.objs("sides").size)
        sec("78-tendencia") { DeskBar(d, open = true) } }
    @Test fun s32_barra_tres_mesas() { val d = desk(); d.hasBlofin = true; sec("32-barra-tres-mesas") { DeskBar(d) } }

    /** Velas inventadas con la forma de la respuesta de GeckoTerminal (horas en s) o BloFin (en ms). */
    private fun fakeRows(now: Long, step: Long, n: Int, price: Double, ms: Boolean): String = (0 until n).joinToString(",", "[", "]") { i ->
        val t = now / step * step - i * step
        fun f(x: Long) = price * (1 + .12 * Math.sin((now - x) / 7e6) + .04 * Math.sin((now - x) / 1.1e6))
        val o = f(t); val c = f(minOf(now, t + step))
        "[${if (ms) t else t / 1000},$o,${maxOf(o, c) * 1.004},${minOf(o, c) * .996},$c,1]"
    }
    private fun seed(d: Desk, src: Src, rows: List<Candle>) {
        // Sin red en las pruebas: se dejan las velas ya guardadas (d.scope es null y no se pide nada).
        val e = d.velas.get(src, 5, 0); e.rows = rows; e.state = "ok"
    }
    private fun gtRows(price: Double) = Velas.parseRows(parseObj("""{"data":{"attributes":{"ohlcv_list":${fakeRows(NOW, 300_000, 1000, price, false)}}}}""")!!, listOf("data", "attributes", "ohlcv_list"), 1000)
    private fun posDesk(): Desk {
        val d = desk(); val p = d.lastView!!.pos[0]
        seed(d, Src("gt", p.p.s("pairAddress")!!), gtRows(p.livePrice)); d.openPos(p.id)
        return d
    }

    @Test fun s40_posicion() { val d = posDesk(); shot("40-posicion") { App(d) } }
    @Config(qualifiers = TALL) @Test fun s41_posicion_entera() { val d = posDesk(); d.pm.tf = 15; d.pm.zoom.showAll(); shot("41-posicion-entera") { App(d) } }
    @Config(qualifiers = TALL) @Test fun s42_blofin_posicion() {
        val d = bfDesk(); val p = d.blofin.objs("positions")[0]
        seed(d, Src("blofin", "BTC-USDT"), Velas.parseRows(parseObj("""{"data":${fakeRows(NOW, 300_000, 1000, p.n("markPrice"), true)}}""")!!, listOf("data"), 1))
        d.openPos(p.s("id")!!, "blofin"); shot("42-blofin-posicion") { App(d) }
    }
    @Test fun s43_gestos() {
        val d = posDesk(); val z = d.pm.zoom
        rule.setContent { App(d) }; rule.waitForIdle()
        val span0 = z.span; val back0 = z.back
        org.junit.Assert.assertEquals(0.0, back0, 0.0)
        val chart = rule.onNodeWithTag("candles", useUnmergedTree = true)
        chart.performTouchInput { swipe(Offset(width * .4f, height * .5f), Offset(width * .8f, height * .5f), 200) }
        rule.waitForIdle()
        org.junit.Assert.assertTrue("arrastrar va al pasado: ${z.back}", z.back > 10)
        chart.performTouchInput { pinch(Offset(width * .45f, height * .5f), Offset(width * .2f, height * .5f), Offset(width * .55f, height * .5f), Offset(width * .8f, height * .5f), 300) }
        rule.waitForIdle()
        org.junit.Assert.assertTrue("abrir los dedos acerca: ${z.span} < $span0", z.span < span0 * .7)
        rule.onNodeWithTag("minimapa", useUnmergedTree = true).performTouchInput { click(Offset(width * .3f, height * .5f)) }
        rule.waitForIdle()
        org.junit.Assert.assertTrue("la tira lleva al pasado: ${z.back}", z.back > 150)
        chart.performTouchInput { doubleClick() }
        rule.waitForIdle()
        org.junit.Assert.assertEquals(0.0, z.back, 0.0)
        org.junit.Assert.assertEquals(span0, z.span, 1.0)
    }
    @Test fun s44_vendida() {
        val d = posDesk(); val id = d.pm.id!!
        rule.setContent { App(d) }; rule.waitForIdle()
        val s = d.remote!!; val t = s.objs("trades")[0].with("id" to "$id-m1")
        d.applyRemote(s.with("positions" to s.objs("positions").drop(1), "trades" to listOf(t) + s.objs("trades"), "meta" to s.o("meta")!!.with("updatedAt" to "2026-12-17T09:30:00Z")))
        rule.waitForIdle()
        org.junit.Assert.assertEquals("trade", d.pm.kind); org.junit.Assert.assertEquals("$id-m1", d.pm.id)
    }
    @Test fun s45_velas() {
        // Huecos rellenos, 24 h justas y tendencia calculada.
        val rows = gtRows(1.0).filterIndexed { i, _ -> i % 7 != 3 }
        val ks = Velas.build(rows, emptyList(), 5, NOW - Velas.DAY, NOW)
        org.junit.Assert.assertEquals(289, ks.size)
        org.junit.Assert.assertTrue(ks.zipWithNext().all { (a, b) -> b.t - a.t == 300_000L })
        org.junit.Assert.assertTrue(Velas.trends(ks, 1.0, NOW).all { it.pct != null })
    }

    /** Memecoins grandes, dentro de la de 500. */
    private fun bigDesk(extra: String): Desk {
        val d = desk(); d.hasBlofin = true; d.shadowCap = 500.0; d.deskMode = "sim"; d.strat = "big"
        d.big = parseObj("""{"id":"grandes","capital":500,"open":0,"closed":0,$extra}""")
        return d
    }
    @Test fun s33_grandes_apagada() { val d = bigDesk(""""paused":true,"since":null,"total":500"""); org.junit.Assert.assertEquals("grandes", d.deskId()); sec("33-grandes-apagada") { DeskBar(d, open = true) } }
    @Test fun s34_grandes_en_marcha() { val d = bigDesk(""""paused":false,"since":"2026-12-16T10:00:00Z","total":512.5"""); sec("34-grandes-en-marcha") { DeskBar(d, open = true) } }
    @Test fun s35_quinientos_mismas_reglas() { val d = bigDesk(""""paused":true,"since":null,"total":500"""); d.strat = "same"; org.junit.Assert.assertEquals("sombra", d.deskId()); sec("35-500-mismas-reglas") { DeskBar(d, open = true) } }

    /** Lista de carteras con las fotos publicadas el 28/12 (y las dos nuevas, recién empezadas). */
    private fun carteras(): Desk {
        val now = Instant.parse("2026-12-28T21:31:00Z").toEpochMilli()
        desk()
        val d = Desk(Store.plain(ApplicationProvider.getApplicationContext()), clock = { now })
        val all = parseObj(res("carteras.json"))!!
        d.nowTick = now; d.shadowCap = 500.0
        d.noteShadow(parseObj("""{"waitDesks":{"capital":100},"fer":{"id":"fer"},"blofin":{},"blofin8":{},"inversiones":{},"shadow":{"capital":500,"big":{"id":"grandes"}}}""")!!)
        for (m in MESAS) all.o(m.id)?.let { d.mesas.data[m.id] = it }
        d.mesas.lastAt = now
        return d
    }
    @Test fun s80_carteras() { val d = carteras(); shot("80-carteras") { App(d) } }
    @Test fun s81_carteras_cuentas() {
        val d = carteras(); val by = { id: String -> d.mesas.ranking().first { it.mesa.id == id } }
        org.junit.Assert.assertEquals("scalping no sale hasta que exista", 9, d.mesas.list().size)
        org.junit.Assert.assertEquals("con el baúl", 6.88, by("main").pct, 0.01)
        org.junit.Assert.assertEquals("main", d.mesas.ranking()[0].mesa.id); org.junit.Assert.assertEquals("grandes", d.mesas.ranking().last().mesa.id)
        d.mesas.period = "day"
        org.junit.Assert.assertEquals("hoy: lo vendido hoy", 0.22, by("main").pnl, 0.01)
        org.junit.Assert.assertEquals("la de blofin sale de su curva", 0.0, by("blofin").pnl, 0.05)
        org.junit.Assert.assertEquals(0.0, by("espera2").pnl, 0.0)
        d.mesas.period = "7d"
        org.junit.Assert.assertEquals("empezó hace menos de 7 días: desde el inicio", -1.89, by("fer").pct, 0.01)
    }
    @Test fun s82_carteras_abrir_y_volver() {
        val d = carteras(); rule.setContent { App(d) }; rule.waitForIdle()
        rule.onNodeWithText("Memecoins grandes").performClick(); rule.waitForIdle()
        org.junit.Assert.assertEquals("grandes", d.deskId()); org.junit.Assert.assertEquals("resumen", d.view)
        rule.onNodeWithText("‹ Carteras").performClick(); rule.waitForIdle()
        org.junit.Assert.assertEquals("carteras", d.view); rule.onNodeWithText("Caída y rebote").assertExists()
    }
    /** Mesa Scalping con datos inventados, generados por el motor del bot sobre un paseo aleatorio. */
    private fun scDesk(): Desk { val d = desk(); d.hasScalp = true; d.deskMode = "scalping"; d.blofin = parseObj(res("scalping.json")); d.blofinSource = "pc"; return d }
    @Test fun s84_scalping_pantalla() { val d = scDesk(); org.junit.Assert.assertEquals("scalping", d.deskId()); shot("84-scalping-pantalla") { App(d) } }
    @Config(qualifiers = "w412dp-h5200dp-xhdpi") @Test fun s85_scalping() { val d = scDesk(); sec("85-scalping") { Column(verticalArrangement = Arrangement.spacedBy(10.dp)) { ScalpingScreen(d) } } }
    @Test fun s83_detalle() { val d = desk(); d.hasFer = true; d.hasBlofin = true; shot("83-detalle") { App(d) } }
}
