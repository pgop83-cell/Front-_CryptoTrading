package com.pgop.cryptotrading

import kotlinx.serialization.json.*

/** Acceso "a lo JavaScript" a JSON dinámico: lo que falta vale 0, null o vacío. */
typealias JO = JsonObject

val EMPTY = JsonObject(emptyMap())

fun JsonElement?.prim(): JsonPrimitive? = this as? JsonPrimitive

/** Number(v) || 0 */
fun JsonElement?.n(): Double {
    val p = this.prim() ?: return 0.0
    if (p is JsonNull) return 0.0
    if (p.isString) return p.content.trim().toDoubleOrNull()?.takeIf { !it.isNaN() } ?: 0.0
    p.booleanOrNull?.let { return if (it) 1.0 else 0.0 }
    return p.doubleOrNull?.takeIf { !it.isNaN() } ?: 0.0
}

fun JsonElement?.isNullish(): Boolean = this == null || this is JsonNull

fun JsonElement?.s(): String? {
    val p = this.prim() ?: return null
    if (p is JsonNull) return null
    return p.content
}

fun JsonElement?.truthy(): Boolean {
    val p = this ?: return false
    if (p is JsonNull) return false
    if (p is JsonPrimitive) {
        if (p.isString) return p.content.isNotEmpty()
        p.booleanOrNull?.let { return it }
        p.doubleOrNull?.let { return it != 0.0 && !it.isNaN() }
        return true
    }
    return true
}

fun JsonElement?.o(): JsonObject? = this as? JsonObject
fun JsonElement?.a(): List<JsonElement> = (this as? JsonArray) ?: emptyList()
fun JsonElement?.objs(): List<JsonObject> = a().mapNotNull { it as? JsonObject }

fun JsonObject?.n(k: String): Double = this?.get(k).n()
fun JsonObject?.s(k: String): String? = this?.get(k).s()
fun JsonObject?.o(k: String): JsonObject? = this?.get(k).o()
fun JsonObject?.a(k: String): List<JsonElement> = this?.get(k).a()
fun JsonObject?.objs(k: String): List<JsonObject> = this?.get(k).objs()
fun JsonObject?.b(k: String): Boolean = this?.get(k).truthy()
fun JsonObject?.has(k: String): Boolean = this != null && this.containsKey(k) && this[k] !is JsonNull
fun JsonObject?.t(k: String): Long? = this?.get(k)?.let { e ->
    val p = e.prim() ?: return@let null
    if (p is JsonNull) null else if (p.isString) Fmt.parseTime(p.content) else p.doubleOrNull?.toLong()
}

/** Object.assign({}, a, b) superficial. */
fun merge(vararg parts: JsonObject?): JsonObject {
    val m = LinkedHashMap<String, JsonElement>()
    for (p in parts) if (p != null) m.putAll(p)
    return JsonObject(m)
}

fun JsonObject.with(vararg kv: Pair<String, Any?>): JsonObject {
    val m = LinkedHashMap<String, JsonElement>(this)
    for ((k, v) in kv) m[k] = toJson(v)
    return JsonObject(m)
}

fun toJson(v: Any?): JsonElement = when (v) {
    null -> JsonNull
    is JsonElement -> v
    is String -> JsonPrimitive(v)
    is Number -> JsonPrimitive(v)
    is Boolean -> JsonPrimitive(v)
    is Map<*, *> -> JsonObject(v.entries.associate { it.key.toString() to toJson(it.value) })
    is List<*> -> JsonArray(v.map { toJson(it) })
    else -> JsonPrimitive(v.toString())
}

val json = Json { ignoreUnknownKeys = true; isLenient = true }
fun parseObj(text: String): JsonObject? = try { json.parseToJsonElement(text) as? JsonObject } catch (_: Exception) { null }
