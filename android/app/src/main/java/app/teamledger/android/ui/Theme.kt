package app.teamledger.android.ui

import android.os.Build
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit

val Brand = Color(0xFF0F766E)

@Composable
fun TeamLedgerTheme(content: @Composable () -> Unit) {
    val dark = isSystemInDarkTheme()
    val ctx = LocalContext.current
    val scheme = when {
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.S -> if (dark) dynamicDarkColorScheme(ctx) else dynamicLightColorScheme(ctx)
        dark -> darkColorScheme(primary = Color(0xFF2DD4BF))
        else -> lightColorScheme(primary = Brand)
    }
    MaterialTheme(colorScheme = scheme, content = content)
}

fun hex(s: String): Color = runCatching { Color(android.graphics.Color.parseColor(s)) }.getOrDefault(Brand)

private val zone get() = ZoneId.systemDefault()
fun instant(iso: String): Instant = Instant.parse(iso)
fun timeOf(iso: String): String = DateTimeFormatter.ofPattern("h:mm a").withZone(zone).format(instant(iso))
fun dayOf(iso: String): String = DateTimeFormatter.ofPattern("EEEE, MMM d").withZone(zone).format(instant(iso))
fun dateTimeOf(iso: String): String = DateTimeFormatter.ofPattern("EEE, MMM d · h:mm a").withZone(zone).format(instant(iso))
fun dayKey(iso: String): String = instant(iso).atZone(zone).toLocalDate().toString()
fun ago(iso: String): String {
    val mins = ChronoUnit.MINUTES.between(instant(iso), Instant.now())
    return when {
        mins < 1 -> "just now"
        mins < 60 -> "${mins}m ago"
        mins < 1440 -> "${mins / 60}h ago"
        mins < 10080 -> "${mins / 1440}d ago"
        else -> DateTimeFormatter.ofPattern("MMM d").withZone(zone).format(instant(iso))
    }
}

fun rsvpLabel(s: String?) = when (s) { "yes" -> "Going"; "no" -> "Can't go"; "maybe" -> "Maybe"; else -> "RSVP" }
fun rsvpColor(s: String?) = when (s) { "yes" -> Color(0xFF16A34A); "no" -> Color(0xFFDC2626); "maybe" -> Color(0xFFD97706); else -> Brand }
