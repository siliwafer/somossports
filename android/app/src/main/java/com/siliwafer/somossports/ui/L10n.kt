package com.siliwafer.somossports.ui

import android.content.Context
import org.json.JSONObject
import java.util.Locale

/**
 * Translations shared with the web and iOS apps (web/src/lib/i18n, es.json and zh.json,
 * copied to assets/i18n by `npm run i18n`). Keys are the English text; `{0}` marks a value.
 * The language is the one picked in Settings, else the device's.
 */
object L10n {
    val choices = listOf("en" to "English", "es" to "Español", "zh" to "中文")
    private const val PREFS = "somossports"
    private const val KEY = "appLanguage"

    private lateinit var appContext: Context
    @Volatile private var table: Map<String, String> = emptyMap()
    @Volatile private var loadedFor: String? = null

    /** What the device prefers, among the languages we have. */
    val deviceLanguage: String
        get() = when (Locale.getDefault().language) { "es" -> "es"; "zh" -> "zh"; else -> "en" }

    /** The language picked in Settings, or null to follow the device. */
    var chosen: String?
        get() = if (::appContext.isInitialized) appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null) else null
        set(value) {
            appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().apply { if (value == null) remove(KEY) else putString(KEY, value) }.apply()
            load()
        }

    /** en, es or zh. */
    val language: String get() = chosen ?: deviceLanguage

    /** For the API's Accept-Language, so the server writes errors and titles in it too. */
    val acceptLanguage: String get() = if (language == "zh") "zh-Hans" else language

    /** Dates in the app's language. */
    val locale: Locale get() = when (language) { "es" -> Locale("es", "MX"); "zh" -> Locale.SIMPLIFIED_CHINESE; else -> Locale.US }

    fun init(context: Context) {
        appContext = context.applicationContext
        load()
    }

    private fun load() {
        val lang = language
        if (loadedFor == lang) return
        table = if (lang == "en") emptyMap() else runCatching {
            val json = JSONObject(appContext.assets.open("i18n/$lang.json").bufferedReader().use { it.readText() })
            json.keys().asSequence().associateWith { json.getString(it) }
        }.getOrDefault(emptyMap())
        loadedFor = lang
    }

    fun lookup(key: String) = table[key] ?: key
}

/** Translate a UI string. tr("Opened {0} times", n) */
fun tr(key: String, vararg args: Any?): String {
    var s = L10n.lookup(key)
    args.forEachIndexed { i, a -> s = s.replace("{$i}", a?.toString() ?: "") }
    return s
}

/** A value from the server (a role, a status, a gender) shown as a word: trv("accepted") → "Aceptado". */
fun trv(v: String?): String = if (v.isNullOrEmpty()) "" else tr(v.replaceFirstChar(Char::uppercase).replace('_', ' '))

/** "Rivera family" → "Familia Rivera" / "Rivera 家". */
fun familyName(name: String): String = if (name.endsWith(" family")) tr("{0} family", name.removeSuffix(" family")) else name

/** "1 player" / "3 players": each form is its own key so every language gets a whole phrase. */
fun trn(n: Int, one: String, many: String, vararg args: Any?): String =
    if (n == 1) tr(one, *args) else tr(many, n, *args)
