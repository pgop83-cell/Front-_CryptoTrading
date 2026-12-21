package com.pgop.cryptotrading

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** La app solo se instala sola una release de main («android-build-N», no prerelease) con el APK adjunto. */
class UpdaterTest {
    private fun rel(tag: String, pre: Boolean = false, asset: String = "CryptoTrading.apk") = parseObj(
        """{"tag_name":"$tag","name":"App Android · build 12","prerelease":$pre,"draft":false,
           "assets":[{"name":"screens.zip","browser_download_url":"https://x/screens.zip"},
                     {"name":"$asset","browser_download_url":"https://x/$asset"}]}"""
    )!!

    @Test fun leeLaBuildYElApk() {
        val r = Updater.parseRelease(rel("android-build-12"))!!
        assertEquals(12L, r.code)
        assertEquals("https://x/CryptoTrading.apk", r.apkUrl)
    }

    @Test fun ignoraPrereleasesEtiquetasRarasYSinApk() {
        assertNull(Updater.parseRelease(rel("android-build-12", pre = true)))
        assertNull(Updater.parseRelease(rel("v1.2")))
        assertNull(Updater.parseRelease(rel("android-build-12", asset = "otra.apk")))
    }
}
