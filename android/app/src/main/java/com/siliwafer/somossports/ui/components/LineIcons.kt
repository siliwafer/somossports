package com.siliwafer.somossports.ui.components

import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.layout.size

/*
 * The app's line icons: the same 24px paths as the web app (web/src/lib/components/Icon.svelte),
 * drawn as one stroke style. Keep the two lists in step.
 */
private val paths = mapOf(
    "schedule" to "M4 7h16M4 7v12h16V7M4 7V5h16v2M8 3v4M16 3v4M8 12h3M8 16h3M13 12h3",
    "chat" to "M4 5h16v11H9l-5 4z",
    "teams" to "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 5.2a3 3 0 0 1 0 5.6M18 14.4c1.8.9 3 2.9 3 5.6",
    "family" to "M3 11l9-7 9 7M5 9.5V20h14V9.5M10 20v-5h4v5",
    "sync" to "M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3M18 3v4h-4M6 21v-4h4",
    "club" to "M4 20V8l8-4 8 4v12M4 20h16M9 20v-5h6v5M8 10h.01M12 10h.01M16 10h.01",
    "bell" to "M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4",
    "settings" to "M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4",
    "out" to "M14 4h6v16h-6M10 8l-4 4 4 4M6 12h10",
    "car" to "M3 16v-4l2.5-5h13l2.5 5v4zM3 16v2h3v-2M18 16v2h3v-2M7 12.5h.01M17 12.5h.01M5 12h14",
    "note" to "M5 3h10l4 4v14H5zM14 3v5h5M8 13h8M8 17h5",
    "alert" to "M12 3l10 18H2zM12 10v5M12 18h.01",
    "plus" to "M12 5v14M5 12h14",
    "minus" to "M5 12h14",
    "money" to "M12 3v18M16.5 7H10a3 3 0 0 0 0 6h4a3 3 0 0 1 0 6H7",
    "ticket" to "M3 8a2 2 0 0 0 0 4v0a2 2 0 0 1 0 4v1a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1v-1a2 2 0 0 1 0-4a2 2 0 0 1 0-4V7a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1zM14 6v2M14 11v2M14 16v2",
    "lock" to "M6 11h12v10H6zM8.5 11V7.5a3.5 3.5 0 0 1 7 0V11",
    "play" to "M7 4l13 8-13 8z",
    "pause" to "M7 4h3v16H7zM14 4h3v16h-3z",
    "check" to "M4 12.5l5 5L20 6.5",
    "x" to "M6 6l12 12M18 6L6 18",
    "storm" to "M7 15a5 5 0 1 1 1.5-9.8A6 6 0 0 1 19 9a4 4 0 0 1-1 7.9M12 13l-2 4h4l-2 4",
    "pin" to "M12 21s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12zM12 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
    "clock" to "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
    "megaphone" to "M3 10v4h4l9 5V5L7 10zM19 9a4 4 0 0 1 0 6",
    "hash" to "M5 9h15M4 15h15M10 3L8 21M16 3l-2 18",
    "shield" to "M12 3l8 3v6c0 4.5-3.4 8.2-8 9-4.6-.8-8-4.5-8-9V6z",
    "edit" to "M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4",
    "bolt" to "M13 2L4 14h7l-1 8 9-12h-7z",
    "phone" to "M7 2h10v20H7zM11 18h2",
    "arrow" to "M5 12h14M13 6l6 6-6 6",
    "back" to "M19 12H5M11 6l-6 6 6 6",
    "whistle" to "M3 10a5 5 0 0 0 9.6 2H21V8h-9.6A5 5 0 0 0 3 10zM8 10h.01M15 5v3",
    "search" to "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l5 5",
    "today" to "M12 3v2M12 19v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M3 12h2M19 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z",
    "video" to "M3 6h12v12H3zM15 10l6-3v10l-6-3",
    "live" to "M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM8.5 8.5a5 5 0 0 0 0 7M15.5 15.5a5 5 0 0 0 0-7M5.6 5.6a9 9 0 0 0 0 12.8M18.4 18.4a9 9 0 0 0 0-12.8",
    "flag" to "M5 21V4h11l-1.5 4L16 12H5",
    "download" to "M12 4v11M7 10l5 5 5-5M5 20h14",
    "upload" to "M12 20V9M7 14l5-5 5 5M5 4h14",
    "clip" to "M20 11.5l-8.2 8.2a5 5 0 0 1-7.1-7.1l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8",
    "info" to "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v6M12 7.5h.01",
    "link" to "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
    "image" to "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9h.01",
    "scissors" to "M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8.1 7.9L20 18M8.1 16.1L20 6",
    "trophy" to "M8 4h8v5a4 4 0 0 1-8 0zM8 6H4v1a4 4 0 0 0 4 4M16 6h4v1a4 4 0 0 1-4 4M12 13v4M8 21h8M10 17h4v4h-4z",
    "me" to "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.6-7 8-7s8 3 8 7",
    "hand" to "M8 13V5.5a1.5 1.5 0 0 1 3 0V12M11 11V4.5a1.5 1.5 0 0 1 3 0V12M14 11.5V6a1.5 1.5 0 0 1 3 0v8c0 4-2.5 7-6.5 7S5 18.5 4 16l-1.6-3.2a1.4 1.4 0 0 1 2.4-1.4L8 15",
    "inbox" to "M3 13h5l1.5 2.5h5L16 13h5M5.5 5.5L3 13v5a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5l-2.5-7.5a2 2 0 0 0-1.9-1.5H7.4a2 2 0 0 0-1.9 1.5z",
    "navigate" to "M3 11l18-8-8 18-2-8z",
    "chevron" to "M9 6l6 6-6 6",
    "shieldcheck" to "M12 3l8 3v6c0 4.5-3.4 8.2-8 9-4.6-.8-8-4.5-8-9V6zM8.5 12l2.5 2.5 4.5-4.5",
    "pen" to "M13 20h8M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z",
    "parents" to "M8.5 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20c0-3.3 2.5-6 5.5-6s5.5 2.7 5.5 6M17 12a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6zM15.5 20c0-2.6.4-4.6 2-4.6s3.5 1 3.5 4.6",
    "alertcircle" to "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7.5v5.5M12 16.5h.01",
)

private val cache = HashMap<Pair<String, Float>, ImageVector>()

/** A line icon by its web name ("today", "chat", "inbox"…). */
fun lineIcon(name: String, stroke: Float = 1.8f): ImageVector = cache.getOrPut(name to stroke) {
    ImageVector.Builder(name = name, defaultWidth = 24.dp, defaultHeight = 24.dp, viewportWidth = 24f, viewportHeight = 24f)
        .addPath(
            pathData = PathParser().parsePathString(paths[name] ?: paths.getValue("info")).toNodes(),
            fill = null, stroke = SolidColor(Color.Black), strokeLineWidth = stroke,
            strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round,
        )
        .build()
}

@Composable
fun LineIcon(name: String, contentDescription: String? = null, modifier: Modifier = Modifier, size: Dp = 22.dp, tint: Color = androidx.compose.material3.LocalContentColor.current, stroke: Float = 1.8f) =
    Icon(lineIcon(name, stroke), contentDescription, modifier.size(size), tint = tint)
