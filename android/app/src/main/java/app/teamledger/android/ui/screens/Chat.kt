@file:OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class, androidx.compose.material3.ExperimentalMaterial3Api::class)

package app.teamledger.android.ui.screens

import androidx.compose.foundation.background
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
import androidx.compose.material.icons.filled.Person
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Badge
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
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
import app.teamledger.android.data.Channel
import app.teamledger.android.data.Contact
import app.teamledger.android.data.Message
import app.teamledger.android.data.body
import app.teamledger.android.ui.AppViewModel
import app.teamledger.android.ui.ago
import app.teamledger.android.ui.components.BackBar
import app.teamledger.android.ui.components.ErrorText
import app.teamledger.android.ui.components.SectionLabel
import app.teamledger.android.ui.timeOf
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChatListScreen(vm: AppViewModel, onOpen: (String) -> Unit) {
    var channels by remember { mutableStateOf<List<Channel>>(emptyList()) }
    var error by remember { mutableStateOf<String?>(null) }
    var composing by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        while (true) {
            runCatching { vm.api.get<List<Channel>>("/channels") }
                .onSuccess { channels = it; vm.unreadChat = it.sumOf { c -> c.unread }; error = null }
                .onFailure { error = it.message }
            delay(10_000)
        }
    }
    Column(Modifier.fillMaxSize()) {
        TopAppBar(title = { Text("Chat", fontWeight = FontWeight.Bold) }, actions = {
            IconButton(onClick = { composing = true }) { Icon(Icons.Filled.Add, "New message") }
        })
        ErrorText(error)
        LazyColumn {
            channels.filter { it.kind != "direct" }.groupBy { it.teamName.orEmpty() }.forEach { (team, list) ->
                item(key = "t-$team") { SectionLabel(team) }
                items(list, key = { it.id }) { ChannelItem(it) { onOpen(it.id) } }
            }
            val direct = channels.filter { it.kind == "direct" }
            if (direct.isNotEmpty()) item(key = "dm") { SectionLabel("Direct messages") }
            items(direct, key = { it.id }) { ChannelItem(it) { onOpen(it.id) } }
        }
    }
    if (composing) NewMessageDialog(vm, onDismiss = { composing = false }) { composing = false; onOpen(it.id) }
}

@Composable
private fun ChannelItem(c: Channel, onClick: () -> Unit) {
    val icon = when (c.kind) { "parents" -> Icons.Filled.Person; "announcements" -> Icons.Filled.Notifications; "direct" -> Icons.Filled.Email; else -> null }
    ListItem(
        modifier = Modifier.clickable(onClick = onClick),
        leadingContent = { if (icon != null) Icon(icon, null, tint = MaterialTheme.colorScheme.onSurfaceVariant) else Text("#", fontFamily = app.teamledger.android.ui.Display, fontSize = 22.sp, color = MaterialTheme.colorScheme.onSurfaceVariant) },
        headlineContent = { Text(c.name, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis) },
        supportingContent = {
            Column {
                Text(
                    c.lastMessage?.let { m -> (m.senderName?.substringBefore(' ')?.let { "$it: " } ?: "") + m.body } ?: "No messages yet",
                    maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
                if (c.hasGuardianCopy) Text("Guardian copied", style = MaterialTheme.typography.labelSmall)
            }
        },
        trailingContent = {
            Column(horizontalAlignment = Alignment.End) {
                c.lastMessage?.let { Text(ago(it.createdAt), style = MaterialTheme.typography.labelSmall) }
                if (c.unread > 0) Badge { Text("${c.unread}") }
            }
        },
    )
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
        title = { Text("New message") },
        text = {
            Column {
                if (minor) Text("This includes a player under 18, so their parents or guardians will be copied automatically.",
                    color = Color(0xFFD97706), style = MaterialTheme.typography.bodySmall)
                ErrorText(error)
                LazyColumn(Modifier.fillMaxWidth()) {
                    items(contacts, key = { it.id }) { c ->
                        Row(Modifier.fillMaxWidth().clickable { chosen = if (c.id in chosen) chosen - c.id else chosen + c.id }, verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(c.id in chosen, null)
                            Column {
                                Text(c.name + if (c.tier == "teen") "  · under 18" else "")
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
                        .onSuccess(onCreated).onFailure { error = it.message }
                }
            }) { Text("Start") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}

@Composable
fun ConversationScreen(vm: AppViewModel, channelId: String, onBack: () -> Unit) {
    var channel by remember { mutableStateOf<Channel?>(null) }
    var messages by remember { mutableStateOf<List<Message>>(emptyList()) }
    var draft by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val list = rememberLazyListState()

    suspend fun markRead() { messages.lastOrNull()?.let { runCatching { vm.api.call("POST", "/channels/$channelId/read", body("seq" to it.seq)) } } }

    LaunchedEffect(channelId) {
        try {
            channel = vm.api.get("/channels/$channelId")
            messages = vm.api.get("/channels/$channelId/messages?limit=100")
            markRead()
        } catch (e: Exception) { error = e.message }
        // Poll for new messages while the conversation is open. (The web app uses SSE.)
        while (true) {
            delay(3000)
            val after = messages.lastOrNull()?.seq ?: 0
            val new = runCatching { vm.api.get<List<Message>>("/channels/$channelId/messages?after=$after") }.getOrDefault(emptyList())
            if (new.isNotEmpty()) {
                messages = messages + new.filter { n -> messages.none { it.id == n.id } }
                markRead()
            }
        }
    }
    LaunchedEffect(messages.size) { if (messages.isNotEmpty()) list.animateScrollToItem(messages.lastIndex) }

    Column(Modifier.fillMaxSize().imePadding()) {
        BackBar(channel?.title ?: "Chat", onBack)
        channel?.let { c ->
            val sub = when (c.kind) {
                "team" -> "Everyone on the team, including players 13+"
                "parents" -> "Parents, guardians and staff only"
                "announcements" -> "Only coaches and managers can post"
                else -> c.members?.joinToString { it.name.substringBefore(' ') + if (it.reason == "guardian_copy") " (guardian)" else "" }.orEmpty()
            }
            Text(sub, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(horizontal = 16.dp))
        }
        LazyColumn(Modifier.weight(1f).fillMaxWidth(), state = list, contentPadding = androidx.compose.foundation.layout.PaddingValues(12.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)) {
            items(messages, key = { it.id }) { m -> Bubble(m, mine = m.senderId == vm.user?.id) }
        }
        ErrorText(error)
        if (channel?.canPost == true) {
            Row(Modifier.padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(draft, { draft = it }, placeholder = { Text("Message") }, modifier = Modifier.weight(1f), maxLines = 5, shape = RoundedCornerShape(24.dp))
                IconButton(enabled = draft.isNotBlank(), onClick = {
                    val text = draft.trim()
                    draft = ""
                    scope.launch {
                        runCatching { vm.api.send<Message>("POST", "/channels/$channelId/messages", body("body" to text)) }
                            .onSuccess { m -> if (messages.none { it.id == m.id }) messages = messages + m; error = null }
                            .onFailure { draft = text; error = it.message }
                    }
                }) { Icon(Icons.AutoMirrored.Filled.Send, "Send") }
            }
        } else if (channel != null) {
            Text(
                if (channel?.kind == "announcements") "Only coaches and managers post here." else "Messaging isn't available on this account.",
                style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(16.dp),
            )
        }
    }
}

@Composable
private fun Bubble(m: Message, mine: Boolean) {
    if (m.system) {
        Text(m.body, textAlign = TextAlign.Center, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(10.dp)).padding(8.dp))
        return
    }
    Column(Modifier.fillMaxWidth(), horizontalAlignment = if (mine) Alignment.End else Alignment.Start) {
        if (!mine) m.senderName?.let { Text(it, style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold) }
        Text(
            m.body,
            color = if (mine) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface,
            modifier = Modifier.widthIn(max = 300.dp)
                .background(if (mine) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(18.dp))
                .padding(horizontal = 12.dp, vertical = 8.dp),
        )
        Text(timeOf(m.createdAt), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.outline)
    }
}
