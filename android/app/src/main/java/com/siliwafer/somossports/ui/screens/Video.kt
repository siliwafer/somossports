@file:OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class, androidx.compose.material3.ExperimentalMaterial3Api::class)

package com.siliwafer.somossports.ui.screens

import com.siliwafer.somossports.ui.trv
import com.siliwafer.somossports.ui.familyName

import com.siliwafer.somossports.ui.tr

import android.Manifest
import android.annotation.SuppressLint
import android.content.pm.PackageManager
import android.net.Uri
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.widget.MediaController
import android.widget.VideoView
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import com.siliwafer.somossports.data.Clip
import com.siliwafer.somossports.data.GameStream
import com.siliwafer.somossports.data.GameVideo
import com.siliwafer.somossports.data.Profile
import com.siliwafer.somossports.data.body
import com.siliwafer.somossports.ui.AppViewModel
import com.siliwafer.somossports.ui.ago
import com.siliwafer.somossports.ui.components.BackBar
import com.siliwafer.somossports.ui.components.ErrorText
import com.siliwafer.somossports.ui.components.SectionLabel
import com.siliwafer.somossports.ui.timeOf
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private fun fmt(s: Double) = "%d:%02d".format(s.toInt() / 60, s.toInt() % 60)

/** Game video: go live, watch live and recorded streams, tags and moments, clips. */
@Composable
fun GameVideoScreen(vm: AppViewModel, eventId: String, onBack: () -> Unit) {
    var video by remember { mutableStateOf<GameVideo?>(null) }
    var selectedId by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var now by remember { mutableDoubleStateOf(0.0) }
    var seekTo by remember { mutableStateOf<Double?>(null) }
    var playOverride by remember { mutableStateOf<String?>(null) }
    var markKind by remember { mutableStateOf("moment") }
    var markLabel by remember { mutableStateOf("") }
    var markPlayer by remember { mutableStateOf<String?>(null) }
    var editing by remember { mutableStateOf(false) }
    var posting by remember { mutableStateOf<Clip?>(null) }
    var cameraStatus by remember { mutableStateOf("") }
    /** (stream id, name) being reported. */
    var reporting by remember { mutableStateOf<Pair<String, String>?>(null) }
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current

    suspend fun load() { try { video = vm.api.get("/events/$eventId/video"); error = null } catch (e: Exception) { error = e.userMessage() } }
    fun act(op: suspend () -> Unit) = scope.launch { busy = true; try { op(); load() } catch (e: Exception) { error = e.userMessage() } finally { busy = false } }
    LaunchedEffect(eventId) {
        load()
        while (true) {
            delay(5000)
            if (video?.streams?.any { it.status == "live" || it.status == "processing" || it.clips.any { c -> c.status == "pending" } } == true) load()
        }
    }
    val askCamera = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { granted ->
        if (granted.values.all { it }) act { vm.api.call("POST", "/events/$eventId/streams", body("simulate" to false)) } else error = tr("Allow camera and microphone to go live.")
    }

    Column(Modifier.fillMaxSize()) {
        BackBar(tr("Game video"), onBack)
        val v = video ?: run { ErrorText(error); return@Column }
        val selected: GameStream? = v.streams.firstOrNull { it.id == selectedId } ?: v.streams.firstOrNull { it.status == "live" } ?: v.streams.firstOrNull { it.status == "ready" } ?: v.streams.firstOrNull()
        // Stay on the stream being watched when it ends, rather than jumping to another.
        LaunchedEffect(selected?.id) { if (selectedId == null) selectedId = selected?.id }
        val myLive = v.streams.firstOrNull { it.mine && it.status == "live" }
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            GameScore(vm, eventId, compact = true)
            ErrorText(error)
            if (myLive != null) {
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(tr("● You're live"), color = Color(0xFFE11D48), fontWeight = FontWeight.Bold)
                        val whip = myLive.ingest?.whipUrl
                        val rtmp = myLive.ingest?.rtmpUrl
                        when {
                            whip != null -> LiveCamera(whip) { cameraStatus = it }
                            rtmp != null -> Text(tr("Publish from any RTMP camera app:\n{0}/{1}", rtmp, myLive.ingest.streamKey), style = MaterialTheme.typography.bodySmall)
                            else -> Text(tr("Streaming a test pattern (development server)"), style = MaterialTheme.typography.bodySmall)
                        }
                        if (cameraStatus.isNotEmpty()) Text(cameraStatus, style = MaterialTheme.typography.labelSmall)
                        Button(enabled = !busy, onClick = { act { vm.api.call("DELETE", "/streams/${myLive.id}") } }) { Text(tr("End stream")) }
                    }
                }
            } else if (v.canGoLive) {
                SectionLabel(tr("Go live"))
                Text(tr("Everyone on the team can watch while you stream, and it's recorded for families who can't be there."), style = MaterialTheme.typography.bodySmall)
                if (v.provider == "cloud") Button(enabled = !busy, onClick = {
                    val perms = arrayOf(Manifest.permission.CAMERA, Manifest.permission.RECORD_AUDIO)
                    if (perms.all { ContextCompat.checkSelfPermission(ctx, it) == PackageManager.PERMISSION_GRANTED }) act { vm.api.call("POST", "/events/$eventId/streams", body("simulate" to false)) }
                    else askCamera.launch(perms)
                }) { Text(tr("Go live with this camera")) }
                if (v.provider == "local") {
                    Button(enabled = !busy, onClick = { act { vm.api.call("POST", "/events/$eventId/streams", body("simulate" to true)) } }) { Text(tr("Test pattern (development)")) }
                    OutlinedButton(enabled = !busy, onClick = { act { vm.api.call("POST", "/events/$eventId/streams", body("simulate" to false)) } }) { Text(tr("Go live from an RTMP camera app")) }
                }
            } else v.goLiveReason?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }

            if (v.streams.size > 1) FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                v.streams.forEach { s -> FilterChip(selected?.id == s.id, { selectedId = s.id; playOverride = null }, label = { Text("${if (s.status == "live") "● " else ""}${s.startedBy ?: tr("Stream")} ${timeOf(s.startedAt)}") }) }
            }
            if (selected == null) {
                if (!v.canGoLive) Text(tr("No one has streamed this game."), color = MaterialTheme.colorScheme.onSurfaceVariant)
                return@Column
            }
            val url = playOverride ?: selected.playbackUrl
            if (url != null) {
                HlsPlayer(vm.absolute(url), seekTo, onTime = { now = it })
            } else Text(if (selected.status == "processing") tr("The recording is being processed. It'll be ready in a few minutes.") else tr("Waiting for video…"), color = MaterialTheme.colorScheme.onSurfaceVariant)
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(if (selected.status == "live") tr("Live · {0}", selected.startedBy ?: "") else tr("Recorded by {0} · {1}", selected.startedBy ?: tr("a parent"), fmt(selected.durationSeconds ?: 0.0)), style = MaterialTheme.typography.labelMedium, modifier = Modifier.weight(1f))
                if (!selected.mine && (selected.status == "live" || selected.status == "ready")) {
                    val what = if (selected.status == "live") tr("this live stream") else tr("this game video")
                    TextButton(onClick = { reporting = selected.id to what }) { Text(tr("Report"), style = MaterialTheme.typography.labelMedium) }
                }
            }
            if (playOverride != null) TextButton(onClick = { playOverride = null }) { Text(tr("Back to full game")) }

            if (selected.status == "ready") {
                SectionLabel(tr("Moments · {0}", selected.markers.size))
                selected.markers.forEach { m ->
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        TextButton(onClick = { playOverride = null; seekTo = maxOf(0.0, m.atSeconds - 5) }) { Text(fmt(m.atSeconds), fontWeight = FontWeight.Bold) }
                        Text((if (m.kind == "moment") tr("Family") else m.kind).uppercase(), style = MaterialTheme.typography.labelSmall, color = if (m.visibility == "family") MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.secondary)
                        Text(listOfNotNull(m.label, m.playerName).joinToString(" · "), modifier = Modifier.weight(1f))
                        if (m.mine || (v.canTag && m.visibility == "team")) TextButton(onClick = { act { vm.api.call("DELETE", "/markers/${m.id}") } }) { Text("×") }
                    }
                }
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    FilterChip(markKind == "moment", { markKind = "moment" }, label = { Text(tr("My family's moment")) })
                    if (v.canTag) listOf("score", "save", "penalty", "foul", "substitution", "highlight", "note").forEach { k -> FilterChip(markKind == k, { markKind = k }, label = { Text(trv(k)) }) }
                }
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    v.players.filter { v.canTag || it.mine }.forEach { p -> FilterChip(markPlayer == p.id, { markPlayer = if (markPlayer == p.id) null else p.id }, label = { Text(p.firstName) }) }
                }
                OutlinedTextField(markLabel, { markLabel = it }, label = { Text(tr("What happened?")) }, modifier = Modifier.fillMaxWidth())
                OutlinedButton(enabled = !busy, onClick = {
                    act { vm.api.call("POST", "/streams/${selected.id}/markers", body("atSeconds" to now.toInt(), "kind" to markKind, "label" to markLabel, "playerId" to markPlayer)); markLabel = "" }
                }) { Text(tr("Mark at {0}", fmt(now))) }
                Text(tr("Coaches tag the game for everyone. Your family's moments are only for your family."), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)

                SectionLabel(tr("Clips · {0}", selected.clips.size))
                if (selected.playbackUrl != null) Button(onClick = { playOverride = null; editing = true }) { Text("✂  " + tr("Make a clip")) }
                if (editing && selected.playbackUrl != null) {
                    ClipEditor(
                        url = vm.absolute(selected.playbackUrl),
                        duration = selected.durationSeconds ?: 0.0,
                        markers = selected.markers,
                        startAt = now,
                        onCancel = { editing = false },
                        onSave = { s, e, t ->
                            vm.api.call("POST", "/streams/${selected.id}/clips", body("startSeconds" to s, "endSeconds" to e, "title" to t))
                            editing = false
                            load()
                        },
                    )
                }
                selected.clips.forEach { c ->
                    ClipItem(c,
                        onPlay = { c.playbackUrl?.let { playOverride = it } },
                        onSave = { if (vm.downloadClip(ctx, c)) error = null },
                        onPost = { posting = c })
                }
            }
        }
    }
    posting?.let { c -> PostClipDialog(vm, c) { posting = null } }
    reporting?.let { (id, what) -> ReportDialog(vm, "stream", id, what) { reporting = null } }
}

@Composable
fun ClipItem(c: Clip, onPlay: () -> Unit, onSave: () -> Unit, onPost: (() -> Unit)?) {
    Column(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(c.title ?: tr("Clip"), fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            Text("${fmt(c.startSeconds)}–${fmt(c.endSeconds)}", style = MaterialTheme.typography.labelSmall)
            if (c.status == "pending") Text("  " + tr("Cutting…"), color = MaterialTheme.colorScheme.tertiary, style = MaterialTheme.typography.labelSmall)
            if (c.status == "failed") Text("  " + tr("Failed"), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.labelSmall)
        }
        if (c.status == "ready") Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            OutlinedButton(onClick = onPlay) { Text(tr("Play")) }
            OutlinedButton(onClick = onSave) { Text(tr("Save")) }
            if (onPost != null) OutlinedButton(onClick = onPost) { Text(tr("Post")) }
        }
    }
}

@Composable
private fun PostClipDialog(vm: AppViewModel, clip: Clip, onDone: () -> Unit) {
    var caption by remember { mutableStateOf("") }
    var visibility by remember { mutableStateOf("family") }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    androidx.compose.material3.AlertDialog(
        onDismissRequest = onDone,
        title = { Text(tr("Post to profile")) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(caption, { caption = it }, label = { Text(tr("Caption")) })
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    FilterChip(visibility == "family", { visibility = "family" }, label = { Text(tr("My family")) })
                    if (vm.user?.tier == "adult") FilterChip(visibility == "public", { visibility = "public" }, label = { Text(tr("Public")) })
                }
                Text(tr("Public posts can be seen by anyone on Somos Sports. Only adults can post publicly."), style = MaterialTheme.typography.bodySmall)
                ErrorText(error)
            }
        },
        confirmButton = { TextButton(onClick = { scope.launch { try { vm.api.call("POST", "/posts", body("clipId" to clip.id, "caption" to caption, "visibility" to visibility)); onDone() } catch (e: Exception) { error = e.userMessage() } } }) { Text(tr("Post")) } },
        dismissButton = { TextButton(onClick = onDone) { Text(tr("Cancel")) } },
    )
}

/** HLS or MP4 with Android's built-in player, reporting the play position. */
@Composable
fun HlsPlayer(url: String, seekTo: Double? = null, onTime: (Double) -> Unit = {}) {
    var view by remember { mutableStateOf<VideoView?>(null) }
    AndroidView(
        modifier = Modifier.fillMaxWidth().aspectRatio(16f / 9f),
        factory = { ctx ->
            VideoView(ctx).also { v ->
                v.setMediaController(MediaController(ctx).also { it.setAnchorView(v) })
                v.setOnPreparedListener { it.start() }
                view = v
            }
        },
        // The same video with a fresh access token isn't a new video: don't restart it.
        update = { v -> val bare = url.substringBefore('?'); if (v.tag != bare) { v.tag = bare; v.setVideoURI(Uri.parse(url)) } },
    )
    LaunchedEffect(seekTo) { seekTo?.let { view?.seekTo((it * 1000).toInt()); view?.start() } }
    LaunchedEffect(view) { while (true) { view?.let { if (it.isPlaying) onTime(it.currentPosition / 1000.0) }; delay(500) } }
}

/**
 * The phone camera published over WebRTC (WHIP) to the stream server, the same
 * way the web app does it, so the app needs no streaming library.
 */
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun LiveCamera(whipUrl: String, onStatus: (String) -> Unit) {
    var web by remember { mutableStateOf<WebView?>(null) }
    AndroidView(
        modifier = Modifier.fillMaxWidth().height(240.dp),
        factory = { ctx ->
            WebView(ctx).apply {
                settings.javaScriptEnabled = true
                settings.mediaPlaybackRequiresUserGesture = false
                addJavascriptInterface(object { @JavascriptInterface fun status(s: String) { post { onStatus(s) } } }, tr("Status"))
                webChromeClient = object : WebChromeClient() {
                    override fun onPermissionRequest(request: PermissionRequest) = request.grant(request.resources)
                }
                loadDataWithBaseURL("https://camera.somossports.com/", livePage(whipUrl), "text/html", "utf-8", null)
                web = this
            }
        },
    )
    DisposableEffect(Unit) { onDispose { web?.evaluateJavascript("window.stopLive && window.stopLive()", null); web?.destroy() } }
}

private fun livePage(whip: String): String {
    val url = whip.replace("\\", "").replace("'", "")
    return """
    <!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
    <style>html,body{margin:0;height:100%;background:#000}video{width:100%;height:100%;object-fit:cover}</style></head>
    <body><video id="v" autoplay muted playsinline></video><script>
    const say = (s) => window.Status && Status.status(s);
    let pc, cam;
    window.stopLive = () => { pc && pc.close(); cam && cam.getTracks().forEach(t => t.stop()); };
    (async () => {
      try {
        cam = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: 1280, height: 720 }, audio: true });
        document.getElementById('v').srcObject = cam;
        pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }], bundlePolicy: 'max-bundle' });
        cam.getTracks().forEach(t => pc.addTransceiver(t, { direction: 'sendonly' }));
        await pc.setLocalDescription(await pc.createOffer());
        await new Promise(r => { if (pc.iceGatheringState === 'complete') r(); pc.onicegatheringstatechange = () => pc.iceGatheringState === 'complete' && r(); setTimeout(r, 3000); });
        const res = await fetch('$url', { method: 'POST', headers: { 'content-type': 'application/sdp' }, body: pc.localDescription.sdp });
        if (!res.ok) throw new Error('The stream server said ' + res.status);
        await pc.setRemoteDescription({ type: 'answer', sdp: await res.text() });
        pc.onconnectionstatechange = () => say(pc.connectionState);
        say('sending');
      } catch (e) { say('error: ' + e.message); }
    })();
    </script></body></html>
    """.trimIndent()
}

/** Someone's posted clips. */
@Composable
fun ProfileScreen(vm: AppViewModel, userId: String, onBack: () -> Unit) {
    var profile by remember { mutableStateOf<Profile?>(null) }
    var playing by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    /** (targetKind, targetId) being reported. */
    var reporting by remember { mutableStateOf<Pair<String, String>?>(null) }
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    suspend fun load() { try { profile = vm.api.get("/profiles/$userId") } catch (e: Exception) { error = e.userMessage() } }
    LaunchedEffect(userId) { load() }
    Column(Modifier.fillMaxSize()) {
        BackBar(profile?.name ?: tr("Profile"), onBack) {
            profile?.let { p -> if (vm.user != null && p.userId != vm.user?.id) TextButton(onClick = { reporting = "user" to p.userId }) { Text(tr("Report")) } }
        }
        reporting?.let { (kind, id) -> ReportDialog(vm, kind, id, if (kind == "user") profile?.name else null) { reporting = null } }
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            ErrorText(error)
            val p = profile ?: return@Column
            Text(listOfNotNull(p.householdName?.let(::familyName), if (p.isRef) tr("Referee") else null).joinToString(" · "), color = MaterialTheme.colorScheme.onSurfaceVariant)
            playing?.let { HlsPlayer(vm.absolute(it)) }
            p.posts.forEach { post ->
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text("${post.eventTitle} · ${ago(post.createdAt)} · ${if (post.visibility == "public") tr("Public") else tr("Family")}", style = MaterialTheme.typography.labelSmall)
                        post.caption?.let { Text(it) }
                        ClipItem(post.clip, onPlay = { playing = post.clip.playbackUrl }, onSave = { vm.downloadClip(ctx, post.clip) }, onPost = null)
                        if (post.mine) Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            TextButton(onClick = { scope.launch { runCatching { vm.api.call("PATCH", "/posts/${post.id}", body("visibility" to if (post.visibility == "public") "family" else "public")) }.onFailure { error = it.userMessage() }; load() } }) {
                                Text(if (post.visibility == "public") tr("Share with family only") else tr("Make public"))
                            }
                            TextButton(onClick = { scope.launch { runCatching { vm.api.call("DELETE", "/posts/${post.id}") }; load() } }) { Text(tr("Remove")) }
                        } else Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            if (post.canRemove) TextButton(onClick = { scope.launch { runCatching { vm.api.call("DELETE", "/posts/${post.id}") }.onFailure { error = it.userMessage() }; load() } }) { Text(tr("Take down")) }
                            if (vm.user != null) TextButton(onClick = { reporting = "post" to post.id }) { Text(tr("Report")) }
                        }
                    }
                }
            }
            if (p.posts.isEmpty()) Text(tr("No clips posted yet. Make a clip from a game video and post it here."), color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}
