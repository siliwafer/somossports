package com.siliwafer.somossports.ui

import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager

/**
 * App icons a person can pick (same list as the web's lib/appicons.ts). Each is a launcher
 * alias of MainActivity in the manifest (".IconSoccer"…); exactly one is enabled. The choice
 * is saved to the account, so it follows them to every device and becomes the web favicon too.
 */
object AppIcons {
    val all = listOf(
        "classic" to "Classic", "night" to "Night", "soccer" to "Soccer", "basketball" to "Basketball",
        "baseball" to "Baseball", "softball" to "Softball", "football" to "Football", "volleyball" to "Volleyball",
        "hockey" to "Hockey", "tennis" to "Tennis", "golf" to "Golf", "swim" to "Swimming",
    )

    private fun alias(context: Context, id: String) =
        ComponentName(context.packageName, "com.siliwafer.somossports.Icon" + id.replaceFirstChar { it.uppercase() })

    /** Turn on the chosen icon's launcher entry and the others off (the launcher may take a moment). */
    fun apply(context: Context, id: String?) {
        val want = id?.takeIf { pick -> all.any { it.first == pick } } ?: "classic"
        val pm = context.packageManager
        val current = all.firstOrNull { (i, _) ->
            val s = pm.getComponentEnabledSetting(alias(context, i))
            s == PackageManager.COMPONENT_ENABLED_STATE_ENABLED || (i == "classic" && s == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT)
        }?.first
        if (current == want) return
        // Enable the new one first so there is never no launcher entry.
        pm.setComponentEnabledSetting(alias(context, want), PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP)
        for ((i, _) in all) if (i != want) {
            pm.setComponentEnabledSetting(alias(context, i), PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP)
        }
    }

    /** The picker's preview: the adaptive icon's two layers. */
    fun background(id: String) = "ic_icon_${id}_bg"
    fun foreground(id: String) = "ic_icon_${id}_fg"
}
