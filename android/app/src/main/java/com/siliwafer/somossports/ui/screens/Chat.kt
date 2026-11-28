@file:OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class, androidx.compose.material3.ExperimentalMaterial3Api::class, androidx.compose.foundation.ExperimentalFoundationApi::class)

package com.siliwafer.somossports.ui.screens

import com.siliwafer.somossports.ui.components.*
import com.siliwafer.somossports.ui.Tl
import com.siliwafer.somossports.ui.heavy
import androidx.compose.ui.draw.drawBehind
import androidx.compose.foundation.layout.Spacer
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics

import com.siliwafer.somossports.ui.tr

import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem

import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.ExperimentalFoundationApi

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material.icons.filled.Create
import androidx.compose.material.icons.filled.Home
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.ui.graphics.luminance
import com.siliwafer.somossports.ui.Display
import com.siliwafer.somossports.ui.dayKey
import com.siliwafer.somossports.ui.dayOf
import com.siliwafer.somossports.ui.hex
import com.siliwafer.somossports.ui.kicker
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.Add
import androidx.compose.ui.unit.sp
import androidx.compose.material.icons.filled.Email
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.siliwafer.somossports.data.Channel
import com.siliwafer.somossports.data.Contact
import com.siliwafer.somossports.data.Message
import com.siliwafer.somossports.data.body
import com.siliwafer.somossports.ui.AppViewModel
import com.siliwafer.somossports.ui.ago
import com.siliwafer.somossports.ui.components.BackBar
import com.siliwafer.somossports.ui.components.ErrorText
import com.siliwafer.somossports.ui.timeOf
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.material.icons.filled.Info
import androidx.compose.ui.platform.LocalContext
import com.siliwafer.somossports.data.Attachment
import com.siliwafer.somossports.data.LocalCache
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

private data class TeamGroup(val id: String, val name: String, val color: String, val channels: List<Channel>) {
    val unread get() = channels.sumOf { it.unread }
    val latest get() = channels.mapNotNull { it.lastMessage?.createdAt }.maxOrNull().orEmpty()
}

private val Channel.order get() = when (kind) { "org" -> -1; "announcements" -> 0; "team" -> 1; "parents" -> 2; else -> 3 }

/** Who is in a room and who posts: the thing the room name alone doesn't tell you. */
private val Channel.audience get() = when (kind) {
    "announcements" -> tr("Coaches post · everyone reads")
    "team" -> tr("Players 13+, parents and coaches")
    "parents" -> tr("Parents and coaches only")
    "org" -> tr("Coaches and league staff")
    else -> tr("Private")
}

@Composable
private fun kindTint(kind: String): Color = when (kind) {
    "announcements" -> MaterialTheme.colorScheme.secondary
    "parents" -> if (MaterialTheme.colorScheme.background.luminance() < 0.5f) Color(0xFF8FA8E8) else Color(0xFF3B5BA5)
    else -> MaterialTheme.colorScheme.primary
}

/**
 * Chat is organised by team. Every team has the same three rooms with different audiences, so each
 * row says who is in it. Private messages sit on their own tab so they don't get lost under the teams.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChatListScreen(vm: AppViewModel, onOpen: (String) -> Unit, onReports: () -> Unit = {}) {
    // Last saved list first, so the tab opens instantly and works offline.
    val cached = remember { LocalCache.channels() }
    var channels by remember { mutableStateOf(cached.orEmpty()) }
    var loaded by remember { mutableStateOf(cached != null) }
    var error by remember { mutableStateOf<String?>(null) }
    var composing by remember { mutableStateOf(false) }
    var privateTab by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        while (true) {
            runCatching { vm.api.get<List<Channel>>("/channels") }
                .onSuccess { channels = it; loaded = true; vm.unreadChat = it.sumOf { c -> c.unread }; error = null; LocalCache.saveChannels(it) }
                .onFailure { if (channels.isEmpty()) error = it.userMessage() }
            delay(10_000)
        }
    }
    // Team channels by team; an organization's coaches' channel is its own group.
    val groups = channels.filter { it.kind != "direct" }.groupBy { it.teamId ?: "org:${it.teamName}" }.map { (id, list) ->
        TeamGroup(id, list.first().teamName.orEmpty(), vm.teams.firstOrNull { it.id == id }?.color ?: "#1D5B3C", list.sortedBy { it.order })
    }.sortedWith(compareByDescending<TeamGroup> { it.unread > 0 }.thenByDescending { it.latest })
    val direct = channels.filter { it.kind == "direct" }.sortedByDescending { it.lastMessage?.createdAt.orEmpty() }
    val teamUnread = groups.sumOf { it.unread }
    val directUnread = direct.sumOf { it.unread }

    val kicker = (if (groups.size == 1) tr("1 team") else tr("{0} teams", groups.size)) + if (teamUnread + directUnread > 0) " · " + tr("{0} new", teamUnread + directUnread) else ""
    fun kidsOn(teamId: String) = vm.teams.firstOrNull { it.id == teamId }?.let { t -> vm.household?.players.orEmpty().filter { it.id in t.myPlayerIds } }.orEmpty()

    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
        item {
            PageHeader(tr("Chat"), kicker) {
                HeaderButton("shieldcheck", tr("Reports"), onClick = onReports)
                HeaderButton("pen", tr("New private message"), filled = true) { composing = true }
            }
        }
        item {
            Segments(listOf(Triple(tr("Teams"), teamUnread, !privateTab), Triple(tr("Private"), directUnread, privateTab)), { privateTab = it == 1 },
                Modifier.padding(horizontal = 16.dp).padding(top = 14.dp, bottom = 4.dp))
        }
        item { ErrorText(error) }
        if (!privateTab) {
            groups.forEach { g ->
                item(key = "h-${g.id}") { TeamHeader(g.name, kidsOn(g.id), g.unread) }
                item(key = "c-${g.id}") {
                    CardStack(Modifier.padding(horizontal = 16.dp)) { g.channels.forEachIndexed { i, c -> if (i > 0) CardDivider(); ChannelItem(c) { onOpen(c.id) } } }
                }
            }
            if (loaded && groups.isEmpty()) item {
                Text(tr("No team rooms yet. Join a team on the Me tab and its chat rooms appear here."),
                    color = Tl.muted, modifier = Modifier.padding(horizontal = 16.dp, vertical = 32.dp))
            }
        } else {
            item(key = "dm") {
                Column(Modifier.padding(horizontal = 16.dp).padding(top = 18.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    if (direct.isNotEmpty()) CardStack { direct.forEachIndexed { i, c -> if (i > 0) CardDivider(); ChannelItem(c) { onOpen(c.id) } } }
                    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).dashedBorder(Tl.muted.copy(alpha = 0.5f)).clickable { composing = true }.padding(16.dp),
                        horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                        LineIcon("plus", null, size = 18.dp, tint = Tl.accentText, stroke = 2.2f)
                        Text(tr("New private message").uppercase(), style = kicker(17), color = Tl.accentText, modifier = Modifier.padding(start = 8.dp))
                    }
                    Text(tr("Messages between you and people on your teams. When a player under 18 is in a conversation, their parents or guardians are always included."),
                        style = MaterialTheme.typography.bodySmall, color = Tl.muted, modifier = Modifier.padding(horizontal = 4.dp))
                }
            }
        }
    }
    if (composing) NewMessageDialog(vm, onDismiss = { composing = false }) { composing = false; privateTab = true; onOpen(it.id) }
}

/** A team's name in italic caps over its rooms, with your kids on it and how many unread messages it has. */
@Composable
private fun TeamHeader(name: String, kids: List<com.siliwafer.somossports.data.Player>, unread: Int) {
    Row(Modifier.fillMaxWidth().padding(start = 18.dp, end = 18.dp, top = 22.dp, bottom = 10.dp).semantics(mergeDescendants = true) { heading() },
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(name.uppercase(), style = heavy(23), color = Tl.text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
            kids.forEach { SlantTag(it.firstName, hex(it.color)) }
        }
        if (unread > 0) Text(tr("{0} new", unread).uppercase(), style = kicker(15), color = Tl.accentText)
    }
}

/** A dashed rounded outline, for "add" buttons. */
private fun Modifier.dashedBorder(color: Color) = drawBehind {
    drawRoundRect(color, style = androidx.compose.ui.graphics.drawscope.Stroke(width = 1.5.dp.toPx(), pathEffect = androidx.compose.ui.graphics.PathEffect.dashPathEffect(floatArrayOf(4.dp.toPx(), 4.dp.toPx()))),
        cornerRadius = androidx.compose.ui.geometry.CornerRadius(16.dp.toPx()))
}

@Composable
private fun KindIcon(kind: String, size: Int = 44) {
    Box(Modifier.size(size.dp).background(Tl.raised, RoundedCornerShape(12.dp)), contentAlignment = Alignment.Center) {
        LineIcon(when (kind) { "announcements" -> "megaphone"; "parents" -> "parents"; "team" -> "teams"; "org" -> "trophy"; else -> "chat" }, null,
            size = 21.dp, tint = if (kind == "announcements") Tl.accentText else Tl.text.copy(alpha = 0.8f))
    }
}

/** Compact age for lists: "now", "5m", "3h", "2d", then the date. */
fun shortAge(iso: String): String {
    val mins = java.time.temporal.ChronoUnit.MINUTES.between(com.siliwafer.somossports.ui.instant(iso), java.time.Instant.now())
    return when {
        mins < 1 -> tr("now")
        mins < 60 -> tr("{0}m", mins)
        mins < 1440 -> tr("{0}h", mins / 60)
        mins < 10080 -> tr("{0}d", mins / 1440)
        else -> java.time.format.DateTimeFormatter.ofPattern("MMM d", com.siliwafer.somossports.ui.L10n.locale).withZone(java.time.ZoneId.systemDefault()).format(com.siliwafer.somossports.ui.instant(iso))
    }
}

@Composable
private fun ChannelItem(c: Channel, onClick: () -> Unit) {
    val hot = c.unread > 0
    val preview = c.lastMessage?.let { m -> (m.senderName?.substringBefore(' ')?.let { "$it: " } ?: "") + m.body } ?: tr("No messages yet")
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(14.dp), verticalAlignment = Alignment.Top) {
        KindIcon(c.kind)
        Column(Modifier.weight(1f).padding(start = 14.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(c.name, style = MaterialTheme.typography.titleMedium, color = Tl.text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                c.lastMessage?.let { Text(shortAge(it.createdAt), style = MaterialTheme.typography.bodyMedium, fontWeight = if (hot) FontWeight.Bold else FontWeight.Normal,
                    color = if (hot) Tl.accentText else Tl.muted) }
            }
            if (c.kind != "direct") Text(c.audience, style = MaterialTheme.typography.bodyMedium, color = Tl.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
            else if (c.hasGuardianCopy) Text(tr("Guardian included"), style = MaterialTheme.typography.bodyMedium, color = Tl.maybe)
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(preview, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
                    style = MaterialTheme.typography.bodyMedium, fontWeight = if (hot) FontWeight.SemiBold else FontWeight.Normal,
                    color = when { hot -> Tl.text; c.lastMessage == null -> Tl.muted.copy(alpha = 0.7f); else -> Tl.muted })
                if (hot) CountBadge(c.unread, Modifier.padding(start = 8.dp))
            }
        }
    }
}

@Composable
private fun NewMessageDialog(vm: AppViewModel, onDismiss: () -> Unit, onCreated: (Channel) -> Unit) {
    var contacts by remember { mutableStateOf<List<Contact>>(emptyList()) }
    var chosen by remember { mutableStateOf(setOf<String>()) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    LaunchedEffect(Unit) { contacts = runCatching { vm.api.get<List<Contact>>("/contacts") }.getOrDefault(emptyList()) }
    val minor = contacts.any { it.id in chosen && it.tier != "adult" }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(tr("New message")) },
        text = {
            Column {
                if (minor) Text(tr("This includes a player under 18, so their parents or guardians will be copied automatically."),
                    color = Color(0xFFD97706), style = MaterialTheme.typography.bodySmall)
                ErrorText(error)
                LazyColumn(Modifier.fillMaxWidth()) {
                    items(contacts, key = { it.id }) { c ->
                        Row(Modifier.fillMaxWidth().clickable { chosen = if (c.id in chosen) chosen - c.id else chosen + c.id }, verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(c.id in chosen, null)
                            Column {
                                Text(c.name + if (c.tier == "teen") "  · " + tr("Under 18") else "")
                                Text(c.relation, style = MaterialTheme.typography.bodySmall)
                            }
                        }
                    }
                }
            }
        },
        confirmButton = {
            TextButton(enabled = chosen.isNotEmpty(), onClick = {
                scope.launch {
                    runCatching { vm.api.send<Channel>("POST", "/channels/direct", body("userIds" to chosen.toList())) }
                        .onSuccess(onCreated).onFailure { error = it.userMessage() }
                }
            }) { Text(tr("Start")) }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text(tr("Cancel")) } },
    )
}

@Composable
fun ConversationScreen(vm: AppViewModel, channelId: String, onBack: () -> Unit, onInfo: (String) -> Unit = {}, onRoute: (String) -> Unit = {}) {
    // The room and messages saved last time, drawn immediately; new ones arrive on top of them.
    var channel by remember { mutableStateOf(LocalCache.channels()?.firstOrNull { it.id == channelId }) }
    var messages by remember { mutableStateOf(LocalCache.messages(channelId)) }
    var draft by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val list = rememberLazyListState(initialFirstVisibleItemIndex = messages.size)
    var reporting by remember { mutableStateOf<Message?>(null) }
    var reason by remember { mutableStateOf("") }
    val ctx = LocalContext.current
    var pending by remember { mutableStateOf<List<PendingAttachment>>(emptyList()) }
    var sending by remember { mutableStateOf(false) }
    var attachMenu by remember { mutableStateOf(false) }
    var viewing by remember { mutableStateOf<Attachment?>(null) }
    val photoPicker = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(10)) { uris ->
        scope.launch { pending = (pending + uris.mapNotNull { readPhoto(ctx, it) }).take(10) }
    }
    val filePicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        scope.launch { pending = (pending + uris.mapNotNull { readFile(ctx, it) }).take(10) }
    }
    val open: (Attachment) -> Unit = { a -> if (a.kind == "photo") viewing = a else vm.downloadAttachment(ctx, a) }

    var loadingOlder by remember { mutableStateOf(false) }
    var noOlder by remember { mutableStateOf(false) }
    suspend fun markRead() { messages.lastOrNull()?.let { runCatching { vm.api.call("POST", "/channels/$channelId/read", body("seq" to it.seq)) } } }
    fun save() = LocalCache.saveMessages(channelId, messages)

    LaunchedEffect(channelId) {
        try {
            channel = vm.api.get("/channels/$channelId")
            messages = vm.api.get("/channels/$channelId/messages?limit=100")
            save()
            markRead()
        } catch (e: Exception) {
            // Offline: the saved messages stay on screen.
            if (messages.isEmpty()) error = e.userMessage()
        }
        // Poll for new messages while the conversation is open. (The web app uses SSE.)
        while (true) {
            delay(3000)
            val after = messages.lastOrNull()?.seq ?: 0
            val new = runCatching { vm.api.get<List<Message>>("/channels/$channelId/messages?after=$after") }.getOrDefault(emptyList())
            if (new.isNotEmpty()) {
                messages = messages + new.filter { n -> messages.none { it.id == n.id } }
                save()
                markRead()
            }
        }
    }
    LaunchedEffect(messages.size) { if (messages.isNotEmpty()) list.animateScrollToItem(messages.size) }

    Column(Modifier.fillMaxSize().imePadding()) {
        BackBar(channel?.name ?: tr("Chat"), onBack) {
            IconButton(onClick = { onInfo(channel?.title ?: tr("Chat")) }) { Icon(Icons.Filled.Info, tr("Chat info")) }
        }
        LazyColumn(Modifier.weight(1f).fillMaxWidth(), state = list, contentPadding = androidx.compose.foundation.layout.PaddingValues(12.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)) {
            channel?.let { c -> item(key = "intro") { RoomIntro(c) } }
            // Only the latest 100 load at first; older ones on request.
            if (!noOlder && messages.size >= 100) item(key = "older") {
                TextButton(enabled = !loadingOlder, onClick = {
                    scope.launch {
                        loadingOlder = true
                        runCatching { vm.api.get<List<Message>>("/channels/$channelId/messages?before=${messages.first().seq}&limit=50") }.onSuccess { list ->
                            if (list.size < 50) noOlder = true
                            messages = list.filter { m -> messages.none { it.id == m.id } } + messages
                        }
                        loadingOlder = false
                    }
                }) { Text(if (loadingOlder) tr("Loading earlier messages…") else tr("Show earlier messages")) }
            }
            itemsIndexed(messages, key = { _, m -> m.id }) { i, m ->
                val prev = messages.getOrNull(i - 1)
                if (prev == null || dayKey(prev.createdAt) != dayKey(m.createdAt)) DayDivider(m.createdAt)
                val mine = m.senderId == vm.user?.id
                var menu by remember { mutableStateOf(false) }
                Box {
                    Box(Modifier.combinedClickable(onClick = {}, onLongClick = { if (!m.system && !m.deleted) menu = true })) {
                        Bubble(vm, m, mine = mine, continued = prev != null && !prev.system && prev.senderId == m.senderId && dayKey(prev.createdAt) == dayKey(m.createdAt), onOpen = open, onRoute = onRoute)
                    }
                    DropdownMenu(menu, { menu = false }) {
                        if (mine && channel?.minors != true) DropdownMenuItem(text = { Text(tr("Remove")) }, onClick = {
                            menu = false
                            scope.launch {
                                runCatching { vm.api.call("DELETE", "/messages/${m.id}") }
                                    .onSuccess { messages = messages.map { x -> if (x.id == m.id) x.copy(body = "", deleted = true) else x }; save() }
                                    .onFailure { error = it.userMessage() }
                            }
                        })
                        if (mine && channel?.minors == true) DropdownMenuItem(text = { Text(tr("Messages can't be removed where players under 18 are in the conversation.")) }, onClick = { menu = false })
                        if (!mine) DropdownMenuItem(text = { Text(tr("Report")) }, onClick = { menu = false; reporting = m })
                    }
                }
            }
        }
        ErrorText(error)
        if (channel?.canPost == true) {
            if (pending.isNotEmpty()) PendingStrip(pending) { p -> pending = pending - p }
            Row(Modifier.padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
                Box {
                    IconButton(onClick = { attachMenu = true }) { Icon(Icons.Filled.Add, tr("Attach a photo or file")) }
                    DropdownMenu(attachMenu, { attachMenu = false }) {
                        DropdownMenuItem(text = { Text(tr("Photos")) }, onClick = { attachMenu = false; photoPicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) })
                        DropdownMenuItem(text = { Text(tr("Document")) }, onClick = { attachMenu = false; filePicker.launch(DOCUMENT_TYPES) })
                    }
                }
                OutlinedTextField(draft, { draft = it }, placeholder = { Text(tr("Message")) }, modifier = Modifier.weight(1f), maxLines = 5, shape = RoundedCornerShape(24.dp))
                IconButton(enabled = !sending && (draft.isNotBlank() || pending.isNotEmpty()), onClick = {
                    val text = draft.trim()
                    val files = pending
                    draft = ""
                    pending = emptyList()
                    sending = true
                    scope.launch {
                        val attachments = JsonArray(files.map { f ->
                            JsonObject(mapOf("name" to JsonPrimitive(f.name), "data" to JsonPrimitive(android.util.Base64.encodeToString(f.bytes, android.util.Base64.NO_WRAP))))
                        })
                        runCatching { vm.api.send<Message>("POST", "/channels/$channelId/messages", JsonObject(mapOf("body" to JsonPrimitive(text), "attachments" to attachments))) }
                            .onSuccess { m ->
                                // What we just sent is already on the phone; keep it so it shows offline without downloading.
                                m.attachments.zip(files).forEach { (a, f) -> LocalCache.saveFile(a.id, f.bytes) }
                                if (messages.none { it.id == m.id }) messages = messages + m
                                save()
                                error = null
                            }
                            .onFailure { draft = text; pending = files; error = it.userMessage() }
                        sending = false
                    }
                }) { Icon(Icons.AutoMirrored.Filled.Send, tr("Send")) }
            }
        } else if (channel != null) {
            Text(
                if (channel?.kind == "announcements") tr("Only coaches and managers post here.") else tr("Messaging isn't available on this account."),
                style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(16.dp),
            )
        }
    }
    viewing?.let { PhotoViewer(vm, it) { viewing = null } }
    reporting?.let { m ->
        AlertDialog(
            onDismissRequest = { reporting = null },
            title = { Text(tr("Report this message")) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(tr("It goes to the people responsible for this conversation: the team's coaches, the league, or a player's parents."), style = MaterialTheme.typography.bodySmall)
                    OutlinedTextField(reason, { reason = it }, label = { Text(tr("What's wrong?")) })
                }
            },
            confirmButton = {
                TextButton(enabled = reason.isNotBlank(), onClick = {
                    scope.launch { runCatching { vm.api.call("POST", "/messages/${m.id}/report", body("reason" to reason)) }.onFailure { error = it.userMessage() }; reporting = null; reason = "" }
                }) { Text(tr("Report")) }
            },
            dismissButton = { TextButton(onClick = { reporting = null }) { Text(tr("Cancel")) } },
        )
    }
}

/** The first thing in every room: who can read it and who can post, so nobody has to guess. */
@Composable
private fun RoomIntro(c: Channel) {
    val who = when (c.kind) {
        "team" -> tr("Everyone on the team, including players 13+")
        "parents" -> tr("Parents, guardians and coaches. No players.")
        "announcements" -> tr("Everyone on the team, including players 13+. Coaches and managers post.")
        "org" -> tr("Coaches and staff across the organization's leagues")
        else -> c.members?.joinToString { it.name.substringBefore(' ') + if (it.reason == "guardian_copy") tr(" (guardian)") else "" }.orEmpty()
    }
    Row(Modifier.fillMaxWidth().padding(bottom = 8.dp).background(MaterialTheme.colorScheme.surfaceContainerLow, RoundedCornerShape(10.dp))
        .border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(10.dp)).padding(12.dp)) {
        KindIcon(c.kind, size = 34)
        Column(Modifier.padding(start = 12.dp)) {
            Text((if (c.kind == "direct") tr("Private conversation") else tr("Who's in this room")).uppercase(), style = kicker(13), color = kindTint(c.kind))
            c.teamName?.let { Text(it, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
            Text(who, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium, modifier = Modifier.padding(top = 2.dp))
            if (c.kind != "direct") Text(if (c.canPost) tr("You can post here.") else tr("You can read this room but not post in it."),
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            c.notice?.let { Text("🛡 $it", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 4.dp)) }
        }
    }
}

@Composable
private fun DayDivider(iso: String) {
    val d = java.time.Instant.parse(iso).atZone(java.time.ZoneId.systemDefault()).toLocalDate()
    val today = java.time.LocalDate.now()
    val label = when (d) { today -> tr("Today"); today.minusDays(1) -> tr("Yesterday"); else -> dayOf(iso) }
    Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        HorizontalDivider(Modifier.weight(1f), color = MaterialTheme.colorScheme.outlineVariant)
        Text(label.uppercase(), style = kicker(13), color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(horizontal = 10.dp))
        HorizontalDivider(Modifier.weight(1f), color = MaterialTheme.colorScheme.outlineVariant)
    }
}

@Composable
private fun Bubble(vm: AppViewModel, m: Message, mine: Boolean, continued: Boolean, onOpen: (Attachment) -> Unit, onRoute: (String) -> Unit) {
    if (m.system) {
        Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
            Text(m.body, textAlign = TextAlign.Center, style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.Medium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(50)).padding(horizontal = 12.dp, vertical = 5.dp))
        }
        return
    }
    Column(Modifier.fillMaxWidth().padding(top = if (continued) 0.dp else 6.dp), horizontalAlignment = if (mine) Alignment.End else Alignment.Start) {
        if (!mine && !continued) m.senderName?.let {
            Text(it, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(start = 4.dp, bottom = 2.dp))
        }
        if (!m.deleted) {
            if (m.photos.isNotEmpty()) Box(Modifier.padding(bottom = 3.dp)) { MessagePhotos(vm, m.photos, onOpen) }
            m.files.forEach { Box(Modifier.padding(bottom = 3.dp)) { FileChip(it, mine, onOpen) } }
        }
        val fg = if (mine) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface
        if (m.deleted || m.body.isNotEmpty()) Text(
            if (m.deleted) androidx.compose.ui.text.AnnotatedString(tr("Message removed")) else linkedText(m.body, vm.server, if (mine) fg else MaterialTheme.colorScheme.primary, onRoute),
            fontStyle = if (m.deleted) androidx.compose.ui.text.font.FontStyle.Italic else null,
            style = MaterialTheme.typography.bodyLarge,
            color = fg,
            modifier = Modifier.widthIn(max = 300.dp)
                .background(if (mine) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceContainerLow, RoundedCornerShape(16.dp))
                .then(if (mine) Modifier else Modifier.border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(16.dp)))
                .padding(horizontal = 13.dp, vertical = 9.dp),
        )
        Text(timeOf(m.createdAt), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.7f),
            modifier = Modifier.padding(horizontal = 4.dp, vertical = 2.dp))
    }
}
