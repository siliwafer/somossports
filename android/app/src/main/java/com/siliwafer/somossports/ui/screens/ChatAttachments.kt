@file:OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)

package com.siliwafer.somossports.ui.screens

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.provider.OpenableColumns
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withLink
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.siliwafer.somossports.data.Attachment
import com.siliwafer.somossports.data.ChannelInfo
import com.siliwafer.somossports.data.LocalCache
import com.siliwafer.somossports.ui.AppViewModel
import com.siliwafer.somossports.ui.Display
import com.siliwafer.somossports.ui.components.BackBar
import com.siliwafer.somossports.ui.components.ErrorText
import com.siliwafer.somossports.ui.components.SectionLabel
import com.siliwafer.somossports.ui.dayOf
import com.siliwafer.somossports.ui.tr
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream

// ---------- Loading, with an on-device copy ----------

/** A chat photo or document's bytes: from the phone if seen before, else downloaded once and kept. */
suspend fun attachmentBytes(vm: AppViewModel, a: Attachment): ByteArray? = withContext(Dispatchers.IO) {
    LocalCache.file(a.id) ?: runCatching { java.net.URL(vm.absolute(a.url)).openStream().use { it.readBytes() } }.getOrNull()?.also { LocalCache.saveFile(a.id, it) }
}

private fun decode(bytes: ByteArray, maxSide: Int): Bitmap? {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
    var sample = 1
    while (maxOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= maxSide) sample *= 2
    return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
}

/** A chat photo, drawn from the phone straight away when it's been seen before. */
@Composable
fun ChatImage(vm: AppViewModel, a: Attachment, modifier: Modifier = Modifier, maxSide: Int = 800, scale: ContentScale = ContentScale.Crop) {
    var bmp by remember(a.id) { mutableStateOf(LocalCache.file(a.id)?.let { decode(it, maxSide) }) }
    var failed by remember(a.id) { mutableStateOf(false) }
    LaunchedEffect(a.id) {
        if (bmp == null) {
            val bytes = attachmentBytes(vm, a)
            bmp = bytes?.let { withContext(Dispatchers.Default) { decode(it, maxSide) } }
            failed = bmp == null
        }
    }
    Box(modifier.background(MaterialTheme.colorScheme.surfaceVariant), contentAlignment = Alignment.Center) {
        val b = bmp
        if (b != null) Image(b.asImageBitmap(), tr("Photo"), contentScale = scale, modifier = Modifier.fillMaxSize())
        else Text(if (failed) "⚠︎" else "🖼", color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** Photos in a message: one large, or two to a row. */
@Composable
fun MessagePhotos(vm: AppViewModel, photos: List<Attachment>, onOpen: (Attachment) -> Unit) {
    if (photos.size == 1) {
        ChatImage(vm, photos[0], Modifier.size(240.dp, 200.dp).clip(RoundedCornerShape(16.dp)).clickable { onOpen(photos[0]) })
    } else {
        FlowRow(Modifier.widthIn(max = 242.dp).clip(RoundedCornerShape(16.dp)), horizontalArrangement = Arrangement.spacedBy(3.dp), verticalArrangement = Arrangement.spacedBy(3.dp), maxItemsInEachRow = 2) {
            photos.forEach { p -> ChatImage(vm, p, Modifier.size(119.dp).clickable { onOpen(p) }) }
        }
    }
}

fun fileSize(bytes: Long): String = when {
    bytes < 1024 -> "$bytes B"
    bytes < 1024 * 1024 -> "${bytes / 1024} KB"
    else -> String.format(com.siliwafer.somossports.ui.L10n.locale, "%.1f MB", bytes / 1024.0 / 1024.0)
}

private fun fileEmoji(name: String) = when (name.substringAfterLast('.', "").lowercase()) {
    "pdf" -> "📄"; "xls", "xlsx", "numbers", "csv" -> "📊"; "ppt", "pptx", "key" -> "📽"; "zip" -> "🗜"; else -> "📝"
}

/** A document in a message: its name and size; tap to save it to Downloads. */
@Composable
fun FileChip(f: Attachment, mine: Boolean, onOpen: (Attachment) -> Unit) {
    val fg = if (mine) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface
    Row(
        Modifier.widthIn(max = 260.dp).clip(RoundedCornerShape(14.dp))
            .background(if (mine) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceContainerLow)
            .then(if (mine) Modifier else Modifier.border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(14.dp)))
            .clickable { onOpen(f) }.padding(horizontal = 12.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(fileEmoji(f.name), style = MaterialTheme.typography.titleMedium)
        Column(Modifier.padding(start = 10.dp)) {
            Text(f.name, color = fg, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodyMedium)
            Text(fileSize(f.size), color = fg.copy(alpha = 0.7f), style = MaterialTheme.typography.labelSmall)
        }
    }
}

/**
 * The app screen for a page of this app: /events/ID, /teams/ID, /forms/ID?player=P, /payments,
 * /chat/ID, /discover, /today, /me. Null for anything else (it opens in the browser).
 */
fun routeForPath(path: String): String? {
    val u = runCatching { Uri.parse(path) }.getOrNull() ?: return null
    val parts = u.pathSegments
    return when (parts.firstOrNull()) {
        "events" -> parts.getOrNull(1)?.let { "event/$it" }
        "teams" -> parts.getOrNull(1)?.let { if (parts.getOrNull(2) == "families") "families/$it" else "team/$it" }
        "link" -> parts.getOrNull(1)?.let { "link/$it" }
        "forms" -> parts.getOrNull(1)?.let { "form/$it?player=${u.getQueryParameter("player").orEmpty()}" }
        "chat" -> parts.getOrNull(1)?.let { if (it == "reports") "reports" else "chat/$it" }
        "orgs" -> parts.getOrNull(1)?.let { "org/$it" }
        "import" -> parts.getOrNull(1)?.let { "import/$it" }
        "payments" -> "payments"
        "discover" -> "discover"
        "today", null -> "today"
        "me" -> "me"
        else -> null
    }
}

/** The public site, whose links (app links) open in the app. */
val SITE_HOSTS = setOf("somossports.com", "www.somossports.com")

/** The app screen for a full link on this app's server or the public site, or null to open it in the browser. */
fun inAppRoute(url: String, server: String): String? {
    val u = runCatching { Uri.parse(url) }.getOrNull() ?: return null
    if (u.host != Uri.parse(server).host && u.host !in SITE_HOSTS) return null
    return routeForPath((u.path ?: "/") + (u.query?.let { "?$it" } ?: ""))
}

private val LINK = Regex("""\bhttps?://[^\s<>"'`]+""", RegexOption.IGNORE_CASE)

/** Message text with tappable links; links to events and teams open in the app. */
fun linkedText(body: String, server: String, linkColor: Color, onRoute: (String) -> Unit): AnnotatedString = buildAnnotatedString {
    var last = 0
    val style = TextLinkStyles(SpanStyle(color = linkColor, textDecoration = TextDecoration.Underline))
    for (m in LINK.findAll(body)) {
        val raw = m.value.trimEnd('.', ',', '!', '?', ';', ':', ')', ']', '}')
        append(body.substring(last, m.range.first))
        val route = inAppRoute(raw, server)
        val link = if (route != null) LinkAnnotation.Clickable(raw, style) { onRoute(route) } else LinkAnnotation.Url(raw, style)
        withLink(link) { append(raw) }
        last = m.range.first + raw.length
    }
    append(body.substring(last))
}

/** A photo full screen; tap to close. Save puts it in Downloads. */
@Composable
fun PhotoViewer(vm: AppViewModel, a: Attachment, onDismiss: () -> Unit) {
    val ctx = LocalContext.current
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Box(Modifier.fillMaxSize().background(Color.Black).clickable(onClick = onDismiss)) {
            ChatImage(vm, a, Modifier.fillMaxSize(), maxSide = 2048, scale = ContentScale.Fit)
            Row(Modifier.align(Alignment.TopEnd).padding(12.dp)) {
                TextButton(onClick = { vm.downloadAttachment(ctx, a) }) { Text(tr("Save"), color = Color.White) }
                TextButton(onClick = onDismiss) { Text(tr("Done"), color = Color.White) }
            }
        }
    }
}

// ---------- Sending ----------

/** A photo or document picked to send, read and ready. */
class PendingAttachment(val name: String, val bytes: ByteArray, val preview: Bitmap?)

/** Photos are scaled to 1600 px and sent as JPEG. */
suspend fun readPhoto(ctx: Context, uri: Uri): PendingAttachment? = withContext(Dispatchers.IO) {
    runCatching {
        val bytes = ctx.contentResolver.openInputStream(uri)!!.use { it.readBytes() }
        val src = decode(bytes, 1600) ?: return@runCatching null
        val scale = minOf(1f, 1600f / maxOf(src.width, src.height))
        val img = if (scale < 1f) Bitmap.createScaledBitmap(src, (src.width * scale).toInt(), (src.height * scale).toInt(), true) else src
        val out = ByteArrayOutputStream().also { img.compress(Bitmap.CompressFormat.JPEG, 82, it) }.toByteArray()
        PendingAttachment("photo.jpg", out, img)
    }.getOrNull()
}

suspend fun readFile(ctx: Context, uri: Uri): PendingAttachment? = withContext(Dispatchers.IO) {
    runCatching {
        val name = ctx.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c -> if (c.moveToFirst()) c.getString(0) else null } ?: "file"
        PendingAttachment(name, ctx.contentResolver.openInputStream(uri)!!.use { it.readBytes() }, null)
    }.getOrNull()
}

/** Documents the server accepts, for the file picker. */
val DOCUMENT_TYPES = arrayOf(
    "application/pdf", "text/plain", "text/csv", "application/rtf", "application/zip",
    "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.ms-powerpoint", "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "application/octet-stream",
)

/** What's been picked, above the message box, each with a remove button. */
@Composable
fun PendingStrip(items: List<PendingAttachment>, onRemove: (PendingAttachment) -> Unit) {
    LazyRow(Modifier.fillMaxWidth().padding(start = 8.dp, end = 8.dp, top = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        items(items) { p ->
            Box {
                val b = p.preview
                if (b != null) Image(b.asImageBitmap(), null, contentScale = ContentScale.Crop, modifier = Modifier.size(64.dp).clip(RoundedCornerShape(10.dp)))
                else Column(Modifier.size(96.dp, 64.dp).background(MaterialTheme.colorScheme.surfaceContainerLow, RoundedCornerShape(10.dp))
                    .border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(10.dp)).padding(6.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(fileEmoji(p.name))
                    Text(p.name, style = MaterialTheme.typography.labelSmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
                Text("✕", color = Color.White, style = MaterialTheme.typography.labelMedium,
                    modifier = Modifier.align(Alignment.TopEnd).padding(2.dp).size(20.dp).background(Color.Black.copy(alpha = 0.6f), CircleShape)
                        .clickable { onRemove(p) }.padding(start = 6.dp))
            }
        }
    }
}

// ---------- Info screen ----------

/** Opened from the top corner of a conversation: photos, documents and links people shared, then who's in it. */
@Composable
fun ChatInfoScreen(vm: AppViewModel, channelId: String, title: String, onBack: () -> Unit, onRoute: (String) -> Unit) {
    val ctx = LocalContext.current
    val uri = androidx.compose.ui.platform.LocalUriHandler.current
    var info by remember { mutableStateOf<ChannelInfo?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var tab by remember { mutableStateOf(0) }
    var viewing by remember { mutableStateOf<Attachment?>(null) }
    LaunchedEffect(channelId) {
        runCatching { vm.api.get<ChannelInfo>("/channels/$channelId/info") }
            .onSuccess { i -> info = i; tab = when { i.photos.isNotEmpty() -> 0; i.files.isNotEmpty() -> 1; i.links.isNotEmpty() -> 2; else -> 0 } }
            .onFailure { error = it.userMessage() }
    }
    Column(Modifier.fillMaxSize()) {
        BackBar(title, onBack)
        ErrorText(error)
        val i = info
        LazyColumn(Modifier.fillMaxSize(), contentPadding = androidx.compose.foundation.layout.PaddingValues(start = 16.dp, end = 16.dp, bottom = 24.dp)) {
            item {
                SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().padding(vertical = 8.dp)) {
                    listOf(tr("Photos"), tr("Documents"), tr("Links")).forEachIndexed { n, label ->
                        SegmentedButton(tab == n, { tab = n }, SegmentedButtonDefaults.itemShape(n, 3)) { Text(label, style = MaterialTheme.typography.labelMedium) }
                    }
                }
            }
            if (i == null) return@LazyColumn
            when (tab) {
                0 -> if (i.photos.isEmpty()) item { Muted(tr("No photos yet.")) } else item {
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(3.dp), verticalArrangement = Arrangement.spacedBy(3.dp), maxItemsInEachRow = 3) {
                        i.photos.forEach { p -> ChatImage(vm, p.attachment, Modifier.weight(1f).aspectRatio(1f).clickable { viewing = p.attachment }) }
                        repeat((3 - i.photos.size % 3) % 3) { Box(Modifier.weight(1f)) }
                    }
                }
                1 -> if (i.files.isEmpty()) item { Muted(tr("No documents yet.")) } else items(i.files, key = { it.id }) { f ->
                    InfoRow(fileEmoji(f.name), f.name, "${fileSize(f.size)} · ${f.senderName.orEmpty()} · ${dayOf(f.createdAt)}") { vm.downloadAttachment(ctx, f.attachment) }
                }
                else -> if (i.links.isEmpty()) item { Muted(tr("No links yet.")) } else items(i.links, key = { it.url }) { l ->
                    InfoRow(if (l.path != null) "↗" else "🔗", l.title, "${l.path ?: l.url}\n${l.senderName.orEmpty()} · ${dayOf(l.createdAt)}") {
                        inAppRoute(l.url, vm.server)?.let(onRoute) ?: uri.openUri(l.url)
                    }
                }
            }
            item { Box(Modifier.padding(top = 20.dp, bottom = 6.dp)) { SectionLabel("${tr("Members")} · ${i.members.size}") } }
            items(i.members, key = { it.id }) { m ->
                Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(36.dp).background(MaterialTheme.colorScheme.primary, CircleShape), contentAlignment = Alignment.Center) {
                        Text(m.name.split(' ').take(2).mapNotNull { it.firstOrNull()?.toString() }.joinToString(""), color = MaterialTheme.colorScheme.onPrimary, fontFamily = Display, fontWeight = FontWeight.Bold)
                    }
                    Column(Modifier.padding(start = 12.dp)) {
                        Text(if (m.you) tr("{0} (you)", m.name) else m.name)
                        if (m.role.isNotEmpty()) Text(m.role, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            }
        }
    }
    viewing?.let { PhotoViewer(vm, it) { viewing = null } }
}

@Composable
private fun Muted(text: String) = Text(text, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(vertical = 16.dp))

@Composable
private fun InfoRow(icon: String, title: String, sub: String, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(icon, style = MaterialTheme.typography.titleMedium, modifier = Modifier.size(30.dp))
        Column(Modifier.padding(start = 8.dp)) {
            Text(title, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(sub, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 3, overflow = TextOverflow.Ellipsis)
        }
    }
    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
}
