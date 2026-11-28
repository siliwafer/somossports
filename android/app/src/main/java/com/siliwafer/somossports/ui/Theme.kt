package com.siliwafer.somossports.ui

import com.siliwafer.somossports.R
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
 * Somos Sports's look, shared with the web and iOS apps: "Midnight Sport".
 * Navy-black (or white) with electric blue for whatever needs you, each kid in their own colour.
 * Barlow Condensed italic for anything shouted from the touchline (titles, times, team names),
 * Barlow Condensed caps for labels and buttons, Barlow for reading (all bundled in res/font, SIL OFL).
 * Brand colours on purpose: no dynamic (wallpaper) colour.
 */
val Brand = Color(0xFF2745EF)
val Cone = Color(0xFF2745EF)
val Going = Color(0xFF15803D)
val Maybe = Color(0xFFB45309)
val Out = Color(0xFFDC2626)
/** Barlow Condensed: labels, buttons, kickers (upright) and titles, times, team names (italic). */
val Display = FontFamily(
    Font(R.font.barlow_condensed_semi_bold, FontWeight.SemiBold),
    Font(R.font.barlow_condensed_bold, FontWeight.Bold),
    Font(R.font.barlow_condensed_bold_italic, FontWeight.Bold, FontStyle.Italic),
    Font(R.font.barlow_condensed_extra_bold_italic, FontWeight.ExtraBold, FontStyle.Italic),
)
val Body = FontFamily(
    Font(R.font.barlow_regular, FontWeight.Normal),
    Font(R.font.barlow_italic, FontWeight.Normal, FontStyle.Italic),
    Font(R.font.barlow_medium, FontWeight.Medium),
    Font(R.font.barlow_semibold, FontWeight.SemiBold),
    Font(R.font.barlow_bold, FontWeight.Bold),
)

/** The Midnight Sport colours that Material's scheme has no slot for. Read with [Tl]. */
data class Palette(
    val bg: Color, val card: Color, val raised: Color, val line: Color, val text: Color, val muted: Color, val label: Color,
    val accent: Color, val accentText: Color, val tile: Color, val tabBar: Color, val tabOn: Color, val tabOnText: Color,
    val stripe: Color, val inverse: Color, val onInverse: Color, val going: Color, val maybe: Color, val out: Color,
)
private val LightPalette = Palette(
    bg = Color(0xFFFFFFFF), card = Color(0xFFF3F5F9), raised = Color(0xFFE7EAF2), line = Color(0xFFE3E7EE), text = Color(0xFF0A0D15),
    muted = Color(0xFF5B6375), label = Color(0xFF4B5466), accent = Color(0xFF2745EF), accentText = Color(0xFF2745EF), tile = Color(0xFF0A0D15),
    tabBar = Color(0xFF0A0D15), tabOn = Color(0xFFE8EDF5), tabOnText = Color(0xFF2745EF), stripe = Color(0xFFE3EAF8),
    inverse = Color(0xFF0A0B12), onInverse = Color.White, going = Going, maybe = Maybe, out = Out,
)
private val DarkPalette = Palette(
    bg = Color(0xFF0A0D15), card = Color(0xFF141923), raised = Color(0xFF1E2532), line = Color(0xFF1D2330), text = Color.White,
    muted = Color(0xFF8B93A5), label = Color(0xFF8B93A5), accent = Color(0xFF3E5AFD), accentText = Color(0xFF8296FF), tile = Color(0xFF0A0D15),
    tabBar = Color(0xFF131821), tabOn = Color(0xFF1E2532), tabOnText = Color(0xFF8296FF), stripe = Color(0xFF191F32),
    inverse = Color(0xFFF4F6FA), onInverse = Color(0xFF0A0D15), going = Color(0xFF4ADE80), maybe = Color(0xFFFBBF24), out = Color(0xFFF87171),
)
val LocalPalette = androidx.compose.runtime.staticCompositionLocalOf { LightPalette }
/** The current Midnight Sport colours: `Tl.accent`, `Tl.card`… */
val Tl: Palette @Composable get() = LocalPalette.current

private val Light = lightColorScheme(
    primary = Brand, onPrimary = Color.White, primaryContainer = Color(0xFFE8EDFF), onPrimaryContainer = Color(0xFF0B1A6B),
    secondary = Brand, onSecondary = Color.White, secondaryContainer = Color(0xFFE8EDFF), onSecondaryContainer = Color(0xFF0B1A6B),
    tertiary = Brand,
    background = Color.White, onBackground = Color(0xFF0A0D15),
    surface = Color.White, onSurface = Color(0xFF0A0D15), surfaceVariant = Color(0xFFE7EAF2), onSurfaceVariant = Color(0xFF5B6375),
    surfaceContainerLowest = Color.White, surfaceContainerLow = Color(0xFFF3F5F9), surfaceContainer = Color(0xFFF3F5F9),
    surfaceContainerHigh = Color(0xFFEDF0F5), surfaceContainerHighest = Color(0xFFE7EAF2),
    outline = Color(0xFFCFD5DF), outlineVariant = Color(0xFFE3E7EE),
    error = Out, errorContainer = Color(0xFFFDE4E4),
)
private val Dark = darkColorScheme(
    primary = Color(0xFF5B74FF), onPrimary = Color.White, primaryContainer = Color(0xFF1A2140), onPrimaryContainer = Color(0xFFD6DDFF),
    secondary = Color(0xFF5B74FF), onSecondary = Color.White, secondaryContainer = Color(0xFF1A2140), onSecondaryContainer = Color(0xFFD6DDFF),
    tertiary = Color(0xFF5B74FF),
    background = Color(0xFF0A0D15), onBackground = Color.White,
    surface = Color(0xFF0A0D15), onSurface = Color.White, surfaceVariant = Color(0xFF1E2532), onSurfaceVariant = Color(0xFF8B93A5),
    surfaceContainerLowest = Color(0xFF0A0D15), surfaceContainerLow = Color(0xFF141923), surfaceContainer = Color(0xFF141923),
    surfaceContainerHigh = Color(0xFF1A202B), surfaceContainerHighest = Color(0xFF1E2532),
    outline = Color(0xFF2B3242), outlineVariant = Color(0xFF1D2330),
    error = Color(0xFFF87171), errorContainer = Color(0xFF3A1518),
)

private val base = Typography()
private val Type = base.copy(
    displayLarge = base.displayLarge.copy(fontFamily = Display, fontWeight = FontWeight.ExtraBold, fontStyle = FontStyle.Italic),
    displayMedium = base.displayMedium.copy(fontFamily = Display, fontWeight = FontWeight.ExtraBold, fontStyle = FontStyle.Italic),
    displaySmall = base.displaySmall.copy(fontFamily = Display, fontWeight = FontWeight.ExtraBold, fontStyle = FontStyle.Italic),
    headlineLarge = base.headlineLarge.copy(fontFamily = Display, fontWeight = FontWeight.ExtraBold, fontStyle = FontStyle.Italic),
    headlineMedium = base.headlineMedium.copy(fontFamily = Display, fontWeight = FontWeight.Bold, fontStyle = FontStyle.Italic),
    headlineSmall = base.headlineSmall.copy(fontFamily = Display, fontWeight = FontWeight.Bold, fontStyle = FontStyle.Italic),
    titleLarge = base.titleLarge.copy(fontFamily = Display, fontWeight = FontWeight.Bold, fontStyle = FontStyle.Italic, fontSize = 25.sp),
    titleMedium = base.titleMedium.copy(fontFamily = Body, fontWeight = FontWeight.SemiBold, fontSize = 17.sp),
    titleSmall = base.titleSmall.copy(fontFamily = Body, fontWeight = FontWeight.SemiBold, fontSize = 15.sp),
    bodyLarge = base.bodyLarge.copy(fontFamily = Body, fontSize = 17.sp),
    bodyMedium = base.bodyMedium.copy(fontFamily = Body, fontSize = 15.sp),
    bodySmall = base.bodySmall.copy(fontFamily = Body, fontSize = 13.sp),
    labelLarge = base.labelLarge.copy(fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = 16.sp, letterSpacing = 1.sp),
    labelMedium = base.labelMedium.copy(fontFamily = Body, fontWeight = FontWeight.SemiBold, fontSize = 13.sp),
    labelSmall = base.labelSmall.copy(fontFamily = Body, fontWeight = FontWeight.SemiBold, fontSize = 12.sp),
)

@Composable
fun SomosSportsTheme(content: @Composable () -> Unit) {
    val dark = isSystemInDarkTheme()
    val scheme = if (dark) Dark else Light
    MaterialTheme(
        colorScheme = scheme,
        typography = Type,
        shapes = Shapes(small = RoundedCornerShape(10.dp), medium = RoundedCornerShape(12.dp), large = RoundedCornerShape(16.dp)),
    ) {
        // Text drawn outside a Surface would otherwise default to black, invisible in dark mode.
        CompositionLocalProvider(LocalContentColor provides scheme.onBackground, LocalPalette provides if (dark) DarkPalette else LightPalette, content = content)
    }
}

/** Uppercase condensed label with tracking: "GAME", "ARRIVE BY", "TODAY". */
fun kicker(size: Int = 13) = TextStyle(fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = size.sp, letterSpacing = (size * 0.12).sp)
/** Barlow Condensed ExtraBold Italic: page titles, scoreboard times, team names. */
fun heavy(size: Int) = TextStyle(fontFamily = Display, fontWeight = FontWeight.ExtraBold, fontStyle = FontStyle.Italic, fontSize = size.sp, letterSpacing = (-0.01 * size).sp)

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
