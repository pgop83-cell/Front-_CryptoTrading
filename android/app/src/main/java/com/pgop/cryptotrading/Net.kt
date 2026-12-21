package com.pgop.cryptotrading

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonObject
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.concurrent.TimeUnit

/** Dónde publica la web (GitHub Pages): el estado del worker y la dirección del PC. */
const val PAGES = "https://pgop83-cell.github.io/Front-_CryptoTrading/"
const val DEX_API = "https://api.dexscreener.com/latest/dex/pairs/solana/"

class Resp(val status: Int, val body: JsonObject, val etag: String?, val text: String) {
    val ok get() = status in 200..299
    fun err() = body.s("error") ?: "HTTP $status"
}

object Net {
    val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(9, TimeUnit.SECONDS)
        .readTimeout(9, TimeUnit.SECONDS)
        .callTimeout(9, TimeUnit.SECONDS)
        .build()
    private val JSON = "application/json".toMediaType()

    suspend fun call(
        method: String, url: String, body: Any? = null, token: String? = null,
        headers: Map<String, String> = emptyMap(), timeoutMs: Long = 9000
    ): Resp = withContext(Dispatchers.IO) {
        val c = if (timeoutMs == 9000L) client else client.newBuilder()
            .readTimeout(timeoutMs, TimeUnit.MILLISECONDS).callTimeout(timeoutMs, TimeUnit.MILLISECONDS).build()
        val rb = Request.Builder().url(url).header("Cache-Control", "no-store")
        if (!token.isNullOrEmpty()) rb.header("Authorization", "Bearer $token")
        for ((k, v) in headers) rb.header(k, v)
        val payload = body?.let { toJson(it).toString().toRequestBody(JSON) }
        when (method) {
            "GET" -> rb.get()
            "POST" -> rb.post(payload ?: "{}".toRequestBody(JSON))
            else -> rb.method(method, payload)
        }
        c.newCall(rb.build()).execute().use { r ->
            val text = r.body?.string() ?: ""
            Resp(r.code, parseObj(text) ?: EMPTY, r.header("ETag"), text)
        }
    }
}
