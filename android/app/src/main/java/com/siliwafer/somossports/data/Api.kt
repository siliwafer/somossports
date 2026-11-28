package com.siliwafer.somossports.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.concurrent.TimeUnit

class ApiException(val status: Int, val code: String, message: String) : Exception(message)

/** JSON client for the Somos Sports REST API (docs/API.md). Bearer-token auth. */
class Api(private val baseUrl: String, private val token: String?) {
    companion object {
        val json = Json { ignoreUnknownKeys = true; explicitNulls = false; encodeDefaults = true }
        private val http = OkHttpClient.Builder().connectTimeout(15, TimeUnit.SECONDS).readTimeout(30, TimeUnit.SECONDS).build()
        private val JSON_TYPE = "application/json".toMediaType()
    }

    suspend fun raw(method: String, path: String, body: JsonElement? = null): String = withContext(Dispatchers.IO) {
        val req = Request.Builder()
            .url(baseUrl.trimEnd('/') + "/api/v1" + path)
            .header("x-client", "android")
            .header("accept", "application/json")
            .header("accept-language", com.siliwafer.somossports.ui.L10n.acceptLanguage)
            .apply { token?.let { header("authorization", "Bearer $it") } }
            .method(
                method,
                when {
                    body != null -> body.toString().toRequestBody(JSON_TYPE)
                    method == "GET" || method == "DELETE" -> null
                    else -> "{}".toRequestBody(JSON_TYPE)
                },
            )
            .build()
        http.newCall(req).execute().use { res ->
            val text = res.body.string()
            if (!res.isSuccessful) {
                val err = runCatching { json.parseToJsonElement(text).jsonObject["error"]!!.jsonObject }.getOrNull()
                throw ApiException(
                    res.code,
                    err?.get("code")?.jsonPrimitive?.content ?: "http_${res.code}",
                    err?.get("message")?.jsonPrimitive?.content ?: "Server error (${res.code})",
                )
            }
            text
        }
    }

    /** Raw bytes, e.g. a PDF. */
    suspend fun bytes(path: String): ByteArray = withContext(Dispatchers.IO) {
        val req = Request.Builder().url(baseUrl.trimEnd('/') + "/api/v1" + path).header("x-client", "android")
            .apply { token?.let { header("authorization", "Bearer $it") } }.build()
        http.newCall(req).execute().use { res ->
            if (!res.isSuccessful) throw ApiException(res.code, "http_${res.code}", "Server error (${res.code})")
            res.body.bytes()
        }
    }

    suspend inline fun <reified T> get(path: String): T = json.decodeFromString(raw("GET", path))
    suspend inline fun <reified T> send(method: String, path: String, body: JsonElement? = null): T =
        json.decodeFromString(raw(method, path, body))
    suspend fun call(method: String, path: String, body: JsonElement? = null) { raw(method, path, body) }
}

/** Tiny builder for JSON request bodies: body("status" to "yes", "seats" to 3). */
fun body(vararg pairs: Pair<String, Any?>): JsonObject = JsonObject(pairs.associate { (k, v) -> k to v.toJson() })

private fun Any?.toJson(): JsonElement = when (this) {
    null -> JsonNull
    is JsonElement -> this
    is String -> if (isEmpty()) JsonNull else JsonPrimitive(this)
    is Number -> JsonPrimitive(this)
    is Boolean -> JsonPrimitive(this)
    is Collection<*> -> JsonArray(map { it.toJson() })
    is Map<*, *> -> JsonObject(entries.associate { (k, v) -> k.toString() to v.toJson() })
    else -> JsonPrimitive(toString())
}
