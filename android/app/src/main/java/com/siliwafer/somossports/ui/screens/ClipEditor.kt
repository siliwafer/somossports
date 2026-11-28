package com.siliwafer.somossports.ui.screens

import com.siliwafer.somossports.ui.tr

import android.media.MediaPlayer
import android.net.Uri
import android.widget.VideoView
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.siliwafer.somossports.data.StreamMarker
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

private val ClipYellow = Color(0xFFFACC15)
private val EditorBg = Color(0xFF0B0D0C)
private val Muted = Color(0xFF9CA39E)
private const val MAX_LEN = 180.0
private const val MIN_LEN = 1.0
private val PAD = 28.dp

/**
 * Full-screen clip trimmer: the video on top, a scrollable timeline below
 * with start and end handles to drag, and a check mark to make the clip.
 */
@Composable
fun ClipEditor(
    url: String,
    duration: Double,
    markers: List<StreamMarker>,
    startAt: Double,
    onCancel: () -> Unit,
    onSave: suspend (start: Double, end: Double, title: String?) -> Unit,
) {
    val scope = rememberCoroutineScope()
    val density = LocalDensity.current
    var start by remember { mutableDoubleStateOf(max(0.0, min(kotlin.math.floor(startAt) - 5, duration - 15))) }
    var end by remember { mutableDoubleStateOf(min(duration, start + 15)) }
    var now by remember { mutableDoubleStateOf(start) }
    var playing by remember { mutableStateOf(false) }
    var pps by remember { mutableDoubleStateOf(0.0) } // dp per second; set once the width is known
    var title by remember { mutableStateOf("") }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var video by remember { mutableStateOf<VideoView?>(null) }
    var media by remember { mutableStateOf<MediaPlayer?>(null) }
    val scroll = rememberScrollState()
    val len = end - start

    fun seek(t: Double, play: Boolean = false) {
        now = t
        val ms = (t * 1000).toLong()
        media?.seekTo(ms, MediaPlayer.SEEK_CLOSEST) ?: video?.seekTo(ms.toInt())
        if (play) video?.start() else video?.pause()
        playing = play
    }
    fun moveStart(s: Double) { start = (max(0.0, max(end - MAX_LEN, min(s, end - MIN_LEN))) * 10).roundToInt() / 10.0; seek(start) }
    fun moveEnd(e: Double) { end = (min(duration, min(start + MAX_LEN, max(e, start + MIN_LEN))) * 10).roundToInt() / 10.0; seek(end) }

    // Follow playback, and loop the preview inside the clip.
    LaunchedEffect(video) {
        while (true) {
            delay(50)
            val v = video ?: continue
            if (playing && v.isPlaying) {
                now = v.currentPosition / 1000.0
                if (now >= end) seek(start, play = true)
            }
        }
    }
    DisposableEffect(Unit) { onDispose { video?.stopPlayback() } }

    Dialog(onDismissRequest = onCancel, properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        Surface(Modifier.fillMaxSize(), color = EditorBg, contentColor = Color(0xFFF4F1EA)) {
            Column(Modifier.systemBarsPadding()) {
                Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = onCancel, colors = IconButtonDefaults.iconButtonColors(containerColor = Color(0xFF1F2421))) {
                        Icon(Icons.Default.Close, contentDescription = tr("Cancel"))
                    }
                    Text(tr("New clip").uppercase(), Modifier.weight(1f), fontWeight = FontWeight.Bold, letterSpacing = 1.5.sp, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
                    FilledIconButton(
                        onClick = {
                            saving = true; error = null
                            scope.launch {
                                try { onSave(kotlin.math.floor(start * 10) / 10, kotlin.math.ceil(end * 10) / 10, title.trim().ifEmpty { null }) }
                                catch (e: Exception) { error = e.userMessage(); saving = false }
                            }
                        },
                        enabled = !saving && len >= MIN_LEN,
                        colors = IconButtonDefaults.filledIconButtonColors(containerColor = ClipYellow, contentColor = Color.Black),
                    ) { Icon(Icons.Default.Check, contentDescription = tr("Make clip")) }
                }

                Box(Modifier.weight(1f).fillMaxWidth().background(Color.Black), contentAlignment = Alignment.Center) {
                    AndroidView(
                        modifier = Modifier.fillMaxWidth(),
                        factory = { ctx ->
                            VideoView(ctx).also { v ->
                                v.setOnPreparedListener { mp ->
                                    media = mp
                                    // A paused VideoView stays black until it has drawn a frame: play a moment silently, then park on the start.
                                    var primed = false
                                    mp.setVolume(0f, 0f)
                                    mp.setOnInfoListener { _, what, _ ->
                                        if (what == MediaPlayer.MEDIA_INFO_VIDEO_RENDERING_START && !primed) {
                                            primed = true
                                            mp.setVolume(1f, 1f)
                                            seek(start)
                                        }
                                        false
                                    }
                                    v.start()
                                }
                                v.setVideoURI(Uri.parse(url))
                                video = v
                            }
                        },
                    )
                }

                // Play, times, length, zoom
                Row(Modifier.fillMaxWidth().padding(start = 14.dp, end = 14.dp, top = 12.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    FilledIconButton(
                        onClick = { if (playing) { video?.pause(); playing = false } else seek(if (now >= start && now < end - 0.3) now else start, play = true) },
                        colors = IconButtonDefaults.filledIconButtonColors(containerColor = Color(0xFFF4F1EA), contentColor = Color.Black),
                    ) {
                        if (playing) Text("❚❚", fontWeight = FontWeight.Bold) else Icon(Icons.Default.PlayArrow, contentDescription = tr("Play clip"))
                    }
                    Nudge("‹", tr("Start earlier")) { moveStart(start - 1) }
                    Text(clipTime(start), fontWeight = FontWeight.Bold, maxLines = 1)
                    Nudge("›", tr("Start later")) { moveStart(start + 1) }
                    Text("–", color = Muted)
                    Nudge("‹", tr("End earlier")) { moveEnd(end - 1) }
                    Text(clipTime(end), fontWeight = FontWeight.Bold, maxLines = 1)
                    Nudge("›", tr("End later")) { moveEnd(end + 1) }
                    Spacer(Modifier.weight(1f))
                    Text("${len.roundToInt()}s", color = if (len >= MAX_LEN) Color(0xFFFB923C) else ClipYellow, fontWeight = FontWeight.Bold)
                }

                BoxWithConstraints(Modifier.fillMaxWidth()) {
                    val viewW = maxWidth.value.toDouble()
                    val minPps = (viewW - 2 * PAD.value) / max(duration, 1.0)
                    val maxPps = 80.0
                    if (pps == 0.0) pps = min(maxPps, max(minPps, viewW / 40))
                    val trackW = max(viewW - 2 * PAD.value, duration * pps)
                    val pxPerDp = density.density
                    fun xDp(t: Double): Dp = (PAD.value + t * pps).dp
                    fun center(t: Double) = scope.launch { scroll.scrollTo(((PAD.value + t * pps - viewW / 2) * pxPerDp).toInt().coerceAtLeast(0)) }
                    LaunchedEffect(Unit) { delay(50); center((start + end) / 2) }

                    // Keep the timeline moving while a handle is held near either edge; returns how far it moved, in seconds.
                    suspend fun edge(t: Double): Double {
                        val visible = (PAD.value + t * pps) * pxPerDp - scroll.value
                        val edgePx = 36 * pxPerDp
                        val d = when {
                            visible < edgePx -> -12f * pxPerDp
                            visible > viewW * pxPerDp - edgePx -> 12f * pxPerDp
                            else -> 0f
                        }
                        if (d == 0f) return 0.0
                        val moved = scroll.scrollBy(d)
                        return moved / pxPerDp / pps
                    }

                    Column {
                        Row(Modifier.fillMaxWidth().padding(horizontal = 14.dp), horizontalArrangement = Arrangement.End) {
                            ZoomButton("−", tr("Zoom out"), pps > minPps + 0.01) {
                                val mid = ((scroll.value / pxPerDp) + viewW / 2 - PAD.value) / pps
                                pps = max(minPps, pps / 1.6); center(mid)
                            }
                            Spacer(Modifier.width(6.dp))
                            ZoomButton("+", tr("Zoom in"), pps < maxPps) {
                                val mid = ((scroll.value / pxPerDp) + viewW / 2 - PAD.value) / pps
                                pps = min(maxPps, pps * 1.6); center(mid)
                            }
                        }
                        Box(Modifier.fillMaxWidth().height(108.dp).horizontalScroll(scroll)) {
                            Box(Modifier.width((trackW + 2 * PAD.value).dp).height(108.dp)) {
                                // Time labels every `step` seconds, at least 64dp apart
                                val step = listOf(1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800).firstOrNull { it * pps >= 64 } ?: 3600
                                var t = 0
                                while (t <= duration) {
                                    Box(Modifier.offset(x = xDp(t.toDouble())).width(1.dp).height(16.dp).background(Color(0xFF3A413D)))
                                    Text(clipTime(t.toDouble()), Modifier.offset(x = xDp(t.toDouble()) + 4.dp), fontSize = 10.sp, color = Muted)
                                    t += step
                                }
                                // The lane: tap to look at a moment in time
                                Box(
                                    Modifier.offset(x = PAD, y = 30.dp).width(trackW.dp).height(64.dp).clip(RoundedCornerShape(6.dp)).background(Color(0xFF1E2420))
                                        .pointerInput(pps) { detectTapGestures { o -> seek(min(duration, max(0.0, o.x / pxPerDp / pps))) } }
                                )
                                // Dim what's outside the clip
                                Box(Modifier.offset(x = PAD, y = 30.dp).width((start * pps).dp).height(64.dp).background(Color.Black.copy(alpha = 0.55f)))
                                Box(Modifier.offset(x = xDp(end), y = 30.dp).width(((duration - end) * pps).dp).height(64.dp).background(Color.Black.copy(alpha = 0.55f)))
                                // The clip: drag the middle to move it
                                Box(
                                    Modifier.offset(x = xDp(start), y = 30.dp).width(max(1.0, len * pps).dp).height(64.dp)
                                        .pointerInput(pps, duration) {
                                            var grabbed = 0.0
                                            detectHorizontalDragGestures(
                                                onDragStart = { video?.pause(); playing = false; grabbed = start },
                                                onHorizontalDrag = { change, dx ->
                                                    change.consume()
                                                    val length = end - start
                                                    grabbed += dx / pxPerDp / pps
                                                    val s = (min(duration - length, max(0.0, grabbed)) * 10).roundToInt() / 10.0
                                                    start = s; end = s + length; seek(start)
                                                },
                                            )
                                        }
                                ) {
                                    Box(Modifier.fillMaxWidth().height(4.dp).background(ClipYellow).align(Alignment.TopStart))
                                    Box(Modifier.fillMaxWidth().height(4.dp).background(ClipYellow).align(Alignment.BottomStart))
                                }
                                // Moments
                                markers.forEach { m ->
                                    Box(
                                        Modifier.offset(x = xDp(m.atSeconds) - 15.dp, y = 11.dp).size(30.dp)
                                            .clickable {
                                                start = max(0.0, m.atSeconds - 5); end = min(duration, start + 15)
                                                center((start + end) / 2); seek(start)
                                            }
                                            .semantics { contentDescription = tr("Clip around {0} at {1}", m.label ?: m.kind, clipTime(m.atSeconds)) },
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        Box(Modifier.size(12.dp).clip(CircleShape).background(if (m.visibility == "family") Color(0xFF34D399) else Color(0xFFF97316)))
                                    }
                                }
                                // Handles, with a wider invisible area for thumbs
                                listOf(true, false).forEach { isStart ->
                                    val at = if (isStart) start else end
                                    Box(
                                        Modifier.offset(x = if (isStart) xDp(at) - 22.dp - 11.dp else xDp(at) - 11.dp, y = 26.dp).width(44.dp).height(72.dp)
                                            .semantics { contentDescription = if (isStart) tr("Clip start {0}", clipTime(start)) else tr("Clip end {0}", clipTime(end)) }
                                            .pointerInput(pps, duration, isStart) {
                                                var grabbed = 0.0
                                                detectHorizontalDragGestures(
                                                    onDragStart = { video?.pause(); playing = false; grabbed = if (isStart) start else end },
                                                    onHorizontalDrag = { change, dx ->
                                                        change.consume()
                                                        grabbed += dx / pxPerDp / pps
                                                        if (isStart) moveStart(grabbed) else moveEnd(grabbed)
                                                        scope.launch { val moved = edge(grabbed); if (moved != 0.0) { grabbed += moved; if (isStart) moveStart(grabbed) else moveEnd(grabbed) } }
                                                    },
                                                )
                                            },
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        val shape = if (isStart) RoundedCornerShape(topStart = 8.dp, bottomStart = 8.dp) else RoundedCornerShape(topEnd = 8.dp, bottomEnd = 8.dp)
                                        Box(Modifier.width(22.dp).height(72.dp).clip(shape).background(ClipYellow), contentAlignment = Alignment.Center) {
                                            Box(Modifier.width(3.dp).height(24.dp).clip(RoundedCornerShape(2.dp)).background(Color.Black.copy(alpha = 0.45f)))
                                        }
                                    }
                                }
                                // Playhead
                                Box(Modifier.offset(x = xDp(now) - 1.dp, y = 22.dp).width(2.dp).height(80.dp).background(Color.White))
                            }
                        }
                    }
                }

                Column(Modifier.padding(horizontal = 14.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    error?.let { Text(it, color = Color(0xFFF87171), fontSize = 13.sp) }
                    OutlinedTextField(
                        title, { title = it.take(120) }, placeholder = { Text(tr("Name this clip (optional)")) }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                        colors = OutlinedTextFieldDefaults.colors(focusedTextColor = Color.White, unfocusedTextColor = Color.White, focusedBorderColor = ClipYellow, unfocusedBorderColor = Color(0xFF2D3430)),
                    )
                    Text(tr("Drag the yellow handles to set the start and end, or drag the middle to move the whole clip. Tap a dot to clip around a moment. Clips can be up to 3 minutes."), fontSize = 12.sp, color = Muted)
                }
            }
        }
    }
}

@Composable
private fun Nudge(symbol: String, label: String, onClick: () -> Unit) {
    Text(symbol, Modifier.clickable(onClick = onClick).padding(horizontal = 4.dp, vertical = 6.dp).semantics { contentDescription = label }, color = Muted, fontSize = 18.sp)
}

@Composable
private fun ZoomButton(symbol: String, label: String, enabled: Boolean, onClick: () -> Unit) {
    IconButton(
        onClick = onClick, enabled = enabled, modifier = Modifier.size(34.dp).semantics { contentDescription = label },
        colors = IconButtonDefaults.iconButtonColors(containerColor = Color(0xFF1F2421), contentColor = Color.White, disabledContainerColor = Color(0xFF1F2421), disabledContentColor = Color(0xFF555B57)),
    ) { Text(symbol, fontSize = 20.sp, fontWeight = FontWeight.Bold) }
}

private fun clipTime(s: Double): String {
    val t = s.toInt()
    return if (t >= 3600) "%d:%02d:%02d".format(t / 3600, t / 60 % 60, t % 60) else "%d:%02d".format(t / 60, t % 60)
}
