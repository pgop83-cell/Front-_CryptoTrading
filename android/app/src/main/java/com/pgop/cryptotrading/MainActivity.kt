package com.pgop.cryptotrading

import android.Manifest
import android.app.Application
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.core.content.ContextCompat
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.launch
import androidx.lifecycle.viewModelScope

class DeskVM(app: Application) : AndroidViewModel(app) {
    val desk = Desk(Store.get(app)).also { it.start(viewModelScope) }
}

class MainActivity : ComponentActivity() {
    companion object { @Volatile var visible = false }
    private val vm: DeskVM by viewModels()

    private val askNotif = registerForActivityResult(ActivityResultContracts.RequestPermission()) { TradeWatch.sync(this) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        BuildInfo.version = try { packageManager.getPackageInfo(packageName, 0).versionName ?: "1.0" } catch (_: Exception) { "1.0" }
        val d = vm.desk
        setContent {
            BackHandler(enabled = d.pm.id != null || d.salesOpen || d.rulesOpen || d.socios.sheet == Sheet.AJUSTES || d.socios.sheet == Sheet.REGLAS || d.view == "log" || (d.view == "resumen" && d.mesas.list().size > 1)) {
                when {
                    d.pm.id != null -> d.closePos()
                    d.salesOpen -> d.salesOpen = false
                    d.rulesOpen -> { d.rulesOpen = false }
                    d.socios.sheet == Sheet.AJUSTES || d.socios.sheet == Sheet.REGLAS -> d.socios.closeAjustes()
                    d.view == "log" -> d.view = "resumen"
                    else -> d.view = "carteras"
                }
                Unit
            }
            App(d)
        }
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            askNotif.launch(Manifest.permission.POST_NOTIFICATIONS)
        } else TradeWatch.sync(this)
    }

    override fun onStart() {
        super.onStart(); visible = true; vm.desk.visible = true; vm.desk.refreshNow()
        // Actualización automática: si hay una build nueva en main, se baja y se instala sola.
        Updater.showPendingConfirm(this)
        lifecycleScope.launch { val m = Updater.check(this@MainActivity); if (m.startsWith("Instalando")) vm.desk.toast(m) }
    }
    override fun onStop() { super.onStop(); visible = false; vm.desk.visible = false }
}
