package app.teamledger.android.ui

import android.content.Context
import org.json.JSONObject
import java.util.Locale

/**
 * Translations shared with the web and iOS apps (web/src/lib/i18n, es.json and zh.json, copied to
 * assets/i18n by `npm run i18n`). Keys are the English text; `{0}` marks a value.
 * The language follows the device (or the per-app language in Android settings).
 */
object L10n {
    /** en, es or zh. */
    val language: String
        get() = when (Locale.getDefault().language) { "es" -> "es"; "zh" -> "zh"; else -> "en" }

    /** For the API's Accept-Language, so the server writes errors and titles in it too. */
    val acceptLanguage: String get() = if (language == "zh") "zh-Hans" else language

    @Volatile private var table: Map<String, String> = emptyMap()
    @Volatile private var loadedFor: String? = null

    fun init(context: Context) {
        val lang = language
        if (loadedFor == lang) return
        table = if (lang == "en") emptyMap() else runCatching {
            val json = JSONObject(context.assets.open("i18n/$lang.json").bufferedReader().use { it.readText() })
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
