package app.teamledger.android.ui

import app.teamledger.android.R
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.material3.Shapes
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.material3.LocalContentColor
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit

/*
 * TeamLedger's look, shared with the web and iOS apps: a match-day programme.
 * Paper and ink, pitch green as the club colour, cone orange for "needs you now",
 * Barlow for text and Barlow Semi Condensed for titles, times and labels (bundled in res/font, SIL OFL).
 * Brand colours on purpose: no dynamic (wallpaper) colour.
 */
val Brand = Color(0xFF1D5B3C)
val Cone = Color(0xFFF0521C)
val Going = Color(0xFF1D6B3C)
val Maybe = Color(0xFFA3530A)
val Out = Color(0xFFB42318)
val Display = FontFamily(
    Font(R.font.barlow_semicondensed_semibold, FontWeight.SemiBold),
    Font(R.font.barlow_semicondensed_bold, FontWeight.Bold),
    Font(R.font.barlow_semicondensed_extrabold, FontWeight.ExtraBold),
)
val Body = FontFamily(
    Font(R.font.barlow_regular, FontWeight.Normal),
    Font(R.font.barlow_italic, FontWeight.Normal, FontStyle.Italic),
    Font(R.font.barlow_medium, FontWeight.Medium),
    Font(R.font.barlow_semibold, FontWeight.SemiBold),
    Font(R.font.barlow_bold, FontWeight.Bold),
)

private val Light = lightColorScheme(
    primary = Brand, onPrimary = Color(0xFFFFFDF7), primaryContainer = Color(0xFFD9E6D5), onPrimaryContainer = Color(0xFF0F2E1E),
    secondary = Cone, onSecondary = Color(0xFF1B201D), secondaryContainer = Color(0xFFFDE1D2), onSecondaryContainer = Color(0xFF4A1A06),
    tertiary = Cone,
    background = Color(0xFFF2EEE4), onBackground = Color(0xFF1B201D),
    surface = Color(0xFFF2EEE4), onSurface = Color(0xFF1B201D), surfaceVariant = Color(0xFFE9E4D6), onSurfaceVariant = Color(0xFF5A5E55),
    surfaceContainerLowest = Color(0xFFFFFDF7), surfaceContainerLow = Color(0xFFFFFDF7), surfaceContainer = Color(0xFFF7F3EA),
    surfaceContainerHigh = Color(0xFFEFEADF), surfaceContainerHighest = Color(0xFFE9E4D6),
    outline = Color(0xFF1B201D), outlineVariant = Color(0xFFD9D2BF),
    error = Out, errorContainer = Color(0xFFFBE2DC),
)
private val Dark = darkColorScheme(
    primary = Color(0xFF7FC79C), onPrimary = Color(0xFF0F1311), primaryContainer = Color(0xFF1B3326), onPrimaryContainer = Color(0xFFD9E6D5),
    secondary = Color(0xFFFF7440), onSecondary = Color(0xFF0F1311), secondaryContainer = Color(0xFF3A1D10), onSecondaryContainer = Color(0xFFFDE1D2),
    tertiary = Color(0xFFFF7440),
    background = Color(0xFF0F1311), onBackground = Color(0xFFEFEADC),
    surface = Color(0xFF0F1311), onSurface = Color(0xFFEFEADC), surfaceVariant = Color(0xFF1F2621), onSurfaceVariant = Color(0xFFA6A99D),
    surfaceContainerLowest = Color(0xFF0A0D0B), surfaceContainerLow = Color(0xFF171C19), surfaceContainer = Color(0xFF1A201C),
    surfaceContainerHigh = Color(0xFF1F2621), surfaceContainerHighest = Color(0xFF2C352F),
    outline = Color(0xFFEFEADC), outlineVariant = Color(0xFF2C352F),
    error = Color(0xFFFF8A7A), errorContainer = Color(0xFF3B1714),
)

private val base = Typography()
private val Type = base.copy(
    displayLarge = base.displayLarge.copy(fontFamily = Display, fontWeight = FontWeight.Bold),
    displayMedium = base.displayMedium.copy(fontFamily = Display, fontWeight = FontWeight.Bold),
    displaySmall = base.displaySmall.copy(fontFamily = Display, fontWeight = FontWeight.Bold),
    headlineLarge = base.headlineLarge.copy(fontFamily = Display, fontWeight = FontWeight.ExtraBold),
    headlineMedium = base.headlineMedium.copy(fontFamily = Display, fontWeight = FontWeight.Bold),
    headlineSmall = base.headlineSmall.copy(fontFamily = Display, fontWeight = FontWeight.Bold),
    titleLarge = base.titleLarge.copy(fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = 24.sp),
    titleMedium = base.titleMedium.copy(fontFamily = Body, fontWeight = FontWeight.SemiBold, fontSize = 17.sp),
    titleSmall = base.titleSmall.copy(fontFamily = Body, fontWeight = FontWeight.SemiBold, fontSize = 15.sp),
    bodyLarge = base.bodyLarge.copy(fontFamily = Body, fontSize = 17.sp),
    bodyMedium = base.bodyMedium.copy(fontFamily = Body, fontSize = 15.sp),
    bodySmall = base.bodySmall.copy(fontFamily = Body, fontSize = 13.sp),
    labelLarge = base.labelLarge.copy(fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = 15.sp, letterSpacing = 0.6.sp),
    labelMedium = base.labelMedium.copy(fontFamily = Body, fontWeight = FontWeight.SemiBold, fontSize = 13.sp),
    labelSmall = base.labelSmall.copy(fontFamily = Body, fontWeight = FontWeight.SemiBold, fontSize = 12.sp),
)

@Composable
fun TeamLedgerTheme(content: @Composable () -> Unit) {
    val scheme = if (isSystemInDarkTheme()) Dark else Light
    MaterialTheme(
        colorScheme = scheme,
        typography = Type,
        shapes = Shapes(small = RoundedCornerShape(4.dp), medium = RoundedCornerShape(6.dp), large = RoundedCornerShape(8.dp)),
    ) {
        // Text drawn outside a Surface would otherwise default to black, invisible in dark mode.
        CompositionLocalProvider(LocalContentColor provides scheme.onBackground, content = content)
    }
}

/** Uppercase condensed label with tracking: "GAME", "ARRIVE BY", "TODAY". */
fun kicker(size: Int = 13) = TextStyle(fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = size.sp, letterSpacing = (size * 0.1).sp)

fun hex(s: String): Color = runCatching { Color(android.graphics.Color.parseColor(s)) }.getOrDefault(Brand)

private val zone get() = ZoneId.systemDefault()
fun instant(iso: String): Instant = Instant.parse(iso)
fun timeOf(iso: String): String = DateTimeFormatter.ofPattern("h:mm a", L10n.locale).withZone(zone).format(instant(iso))
fun dayOf(iso: String): String = DateTimeFormatter.ofPattern("EEEE, MMM d", L10n.locale).withZone(zone).format(instant(iso))
fun dateTimeOf(iso: String): String = DateTimeFormatter.ofPattern("EEE, MMM d · h:mm a", L10n.locale).withZone(zone).format(instant(iso))
fun dayKey(iso: String): String = instant(iso).atZone(zone).toLocalDate().toString()
fun ago(iso: String): String {
    val mins = ChronoUnit.MINUTES.between(instant(iso), Instant.now())
    return when {
        mins < 1 -> tr("just now")
        mins < 60 -> tr("{0}m ago", mins)
        mins < 1440 -> tr("{0}h ago", mins / 60)
        mins < 10080 -> tr("{0}d ago", mins / 1440)
        else -> DateTimeFormatter.ofPattern("MMM d", L10n.locale).withZone(zone).format(instant(iso))
    }
}

fun rsvpLabel(s: String?) = when (s) { "yes" -> tr("Going"); "no" -> tr("Can't go"); "maybe" -> tr("Maybe"); else -> tr("Reply") }
fun rsvpColor(s: String?) = when (s) { "yes" -> Going; "no" -> Out; "maybe" -> Maybe; else -> Cone }
/** "10:30" and "AM" apart, for scoreboard-style times. */
fun clockOf(iso: String): String = DateTimeFormatter.ofPattern("h:mm", L10n.locale).withZone(zone).format(instant(iso))
fun periodOf(iso: String): String = DateTimeFormatter.ofPattern("a", L10n.locale).withZone(zone).format(instant(iso))
