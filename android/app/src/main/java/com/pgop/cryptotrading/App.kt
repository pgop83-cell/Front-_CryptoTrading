package com.pgop.cryptotrading

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.ScrollState
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp

@Composable
fun App(d: Desk, scroll: ScrollState = rememberScrollState()) {
    @Suppress("UNUSED_VARIABLE") val rev = d.rev
    val so = d.socios
    val density = LocalDensity.current
    var headerH by remember { mutableIntStateOf(0) }
    // Otra pantalla u otra cartera: se empieza por arriba.
    LaunchedEffect(d.view, d.deskMode, d.strat) { scroll.scrollTo(0) }
    Box(Modifier.fillMaxSize().background(C.bg)) {
        // ---- contenido
        Column(Modifier.fillMaxSize().verticalScroll(scroll).padding(start = 8.dp, end = 8.dp, top = 8.dp, bottom = 72.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Spacer(Modifier.height(with(density) { headerH.toDp() }))
            val r = d.remote
            val v = d.lastView
            val lista = d.view == "carteras" && d.mesas.list().size > 1
            if (!lista && (d.view != "log" || d.ownMode())) DeskBar(d)
            if (lista) {
                CarterasScreen(d)
            } else if (d.blofinMode()) {
                BlofinScreen(d)
            } else if (d.invMode()) {
                InversionesScreen(d)
            } else if (d.scalpMode()) {
                Card { T("Cargando la mesa Scalping…", ts(15f, C.muted)) }
            } else if (r == null || v == null) {
                Card { T("Conectando con el estado del worker…", ts(15f, C.muted)) }
                if (d.view != "log") { FeedBar(d); EngineBar(d) }
            } else if (d.view == "log") {
                LogCard(d, fullView = true)
            } else {
                CapitalCard(d, v)
                EsperaCard(d)
                ChartCard(d, v)
                DexCard(d, v)
                OpsCard(d, v)
                CountersCard(d, v)
                AgentsCard(d, v)
                LogCard(d, fullView = false)
                SentinelCard(d, v)
                FeedBar(d)
                EngineBar(d)
            }
            Foot(d)
        }
        // ---- cabecera fija (sticky)
        val off = with(density) { maxOf(0, 8.dp.roundToPx() - scroll.value) }
        TopBar(d, Modifier.padding(horizontal = 8.dp).offset { IntOffset(0, off) }.onSizeChanged { headerH = it.height })

        if (so.sheet == Sheet.AJUSTES) AjustesSheet(d)
        if (so.sheet == Sheet.REGLAS) ReglasSheet(d)
        ConfigModal(d)
        d.toastMsg?.let { Toast(it, Modifier.align(Alignment.BottomCenter).padding(bottom = 80.dp)) }
        TabBar(d, Modifier.align(Alignment.BottomCenter))
        PosSheet(d)
        if (so.sheet == Sheet.AUTH) AuthSheet(d)
        if (so.sheet == Sheet.WIZARD) WizardSheet(d)
        if (so.confirmAdmin) ConfirmDialog("Crea tu cuenta de administrador: te quedas con la simulación que ya está en marcha y podrás invitar a los socios. ¿Seguimos?",
            onYes = { so.claimAdmin() }, onNo = { so.confirmAdmin = false; so.tab = d.view })
    }
}

@Composable
fun Toast(msg: String, modifier: Modifier) {
    val sh = RoundedCornerShape(6.dp)
    Box(modifier.padding(horizontal = 16.dp).clip(sh).background(androidx.compose.ui.graphics.Color(0xFF18202D)).border(1.dp, C.border2, sh).padding(horizontal = 14.dp, vertical = 8.dp)) {
        T(msg, ts(12f, C.text, mono = true), align = TextAlign.Center)
    }
}

@Composable
fun TabBar(d: Desk, modifier: Modifier) {
    val so = d.socios
    Row(modifier.fillMaxWidth().height(56.dp).background(C.rgba(16, 21, 30, .97f)).drawTopBorder()) {
        for ((k, icon, label) in listOf(Triple("carteras", "◧", if (d.mesas.list().size > 1) "Carteras" else "Resumen"), Triple("reglas", "☰", "Reglas"), Triple("ajustes", "⚙", "Ajustes"))) {
            val on = if (k == "carteras") so.tab != "reglas" && so.tab != "ajustes" else so.tab == k
            Column(Modifier.weight(1f).fillMaxHeight().clickable {
                so.tab = k
                when (k) {
                    "ajustes" -> so.openAjustes()
                    "reglas" -> so.openReglas()
                    else -> { so.show(Sheet.NONE); d.view = k; d.bump() }
                }
            }, horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
                Box(Modifier.height(24.dp), contentAlignment = Alignment.Center) { T(icon, ts(20f, if (on) C.green else C.muted, lh = 1f), maxLines = 1) }
                Box(Modifier.height(16.dp), contentAlignment = Alignment.Center) { T(label, ts(11f, if (on) C.green else C.muted, lh = 1.2f), maxLines = 1) }
            }
        }
    }
}
