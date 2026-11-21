@file:OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class, androidx.compose.material3.ExperimentalMaterial3Api::class)

package app.teamledger.android.ui.screens

import android.Manifest
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.material3.OutlinedTextField
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import app.teamledger.android.data.AppNotification
import app.teamledger.android.data.CalendarFeed
import app.teamledger.android.data.NotificationsResponse
import app.teamledger.android.data.body
import app.teamledger.android.sync.PhoneCalendar
import app.teamledger.android.ui.AppViewModel
import app.teamledger.android.ui.ago
import app.teamledger.android.ui.components.BackBar
import app.teamledger.android.ui.components.ErrorText
import app.teamledger.android.ui.components.SectionLabel
import kotlinx.coroutines.launch

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SettingsScreen(vm: AppViewModel, onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    val uriHandler = LocalUriHandler.current
    var verificationSent by remember { mutableStateOf(false) }
    var changingPassword by remember { mutableStateOf(false) }
    var deleting by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val u = vm.user ?: return
    Column(Modifier.fillMaxSize()) {
        BackBar("Settings", onBack)
        Column(Modifier.verticalScroll(rememberScrollState())) {
            if (!u.emailVerified) {
                ListItem(
                    headlineContent = { Text("Email not confirmed", color = MaterialTheme.colorScheme.tertiary) },
                    trailingContent = {
                        TextButton(enabled = !verificationSent, onClick = {
                            scope.launch { runCatching { vm.resendVerification() }.onSuccess { verificationSent = true }.onFailure { error = it.message } }
                        }) { Text(if (verificationSent) "Sent" else "Resend email") }
                    },
                )
            }
            SectionLabel("Notify me about")
            listOf(
                Triple("Schedule changes", u.preferences.notifyChanges, "notifyChanges"),
                Triple("Chat messages", u.preferences.notifyChat, "notifyChat"),
                Triple("RSVP reminders", u.preferences.notifyReminders, "notifyReminders"),
            ).forEach { (label, on, key) ->
                ListItem(headlineContent = { Text(label) }, trailingContent = {
                    Switch(on, { v -> scope.launch { runCatching { vm.updatePreferences(key to v) } } })
                })
            }
            Text("Cancellations and weather alerts are always sent.", style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(horizontal = 16.dp))
            SectionLabel("Drive times")
            var home by remember { mutableStateOf(vm.roles?.homeAddress ?: "") }
            var homeMsg by remember { mutableStateOf<String?>(null) }
            Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("\"When to leave\" uses your phone's location when you allow it. If you don't, it starts from this address, which is looked up once on a map service and isn't shown to anyone.", style = MaterialTheme.typography.bodySmall)
                OutlinedTextField(home, { home = it }, Modifier.fillMaxWidth(), label = { Text("Home address (optional)") }, singleLine = true)
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = { scope.launch { homeMsg = runCatching { vm.api.call("PUT", "/me/home", app.teamledger.android.data.body("address" to home)); vm.refreshRoles(); if (home.isBlank()) "Removed." else "Saved." }.getOrElse { it.message } } }) { Text("Save address") }
                    homeMsg?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
                }
            }
            SectionLabel("Account")
            ListItem(modifier = Modifier.clickable { changingPassword = true }, headlineContent = { Text("Change password") })
            ListItem(modifier = Modifier.clickable { uriHandler.openUri(vm.webUrl("settings")) }, headlineContent = { Text("Download my data") },
                supportingContent = { Text("Opens TeamLedger on the web") })
            ListItem(modifier = Modifier.clickable { deleting = true }, headlineContent = { Text("Delete account…", color = MaterialTheme.colorScheme.error) })
            ListItem(modifier = Modifier.clickable { uriHandler.openUri(vm.webUrl("privacy")) }, headlineContent = { Text("Privacy policy") })
            ListItem(modifier = Modifier.clickable { uriHandler.openUri(vm.webUrl("terms")) }, headlineContent = { Text("Terms of service") })
            ErrorText(error)
            ListItem(headlineContent = { Text("Server") }, supportingContent = { Text(vm.server) })
            TextButton(onClick = { vm.signOut() }, modifier = Modifier.padding(8.dp)) { Text("Sign out", color = MaterialTheme.colorScheme.error) }
        }
    }
    if (changingPassword) ChangePasswordDialog(vm) { changingPassword = false }
    if (deleting) DeleteAccountDialog(vm) { deleting = false }
}

@Composable
private fun ChangePasswordDialog(vm: AppViewModel, onClose: () -> Unit) {
    val scope = rememberCoroutineScope()
    var current by remember { mutableStateOf("") }
    var new by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("Change password") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(current, { current = it }, label = { Text("Current password") }, visualTransformation = PasswordVisualTransformation())
                OutlinedTextField(new, { new = it }, label = { Text("New password (8+)") }, visualTransformation = PasswordVisualTransformation())
                OutlinedTextField(confirm, { confirm = it }, label = { Text("Confirm new password") }, visualTransformation = PasswordVisualTransformation())
                Text("Your other devices will be signed out.", style = MaterialTheme.typography.bodySmall)
                ErrorText(error)
            }
        },
        confirmButton = {
            TextButton(enabled = current.isNotEmpty() && new.length >= 8 && new == confirm, onClick = {
                scope.launch { runCatching { vm.changePassword(current, new) }.onSuccess { onClose() }.onFailure { error = it.message } }
            }) { Text("Change") }
        },
        dismissButton = { TextButton(onClick = onClose) { Text("Cancel") } },
    )
}

@Composable
private fun DeleteAccountDialog(vm: AppViewModel, onClose: () -> Unit) {
    val scope = rememberCoroutineScope()
    var password by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("Delete account") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("This can't be undone. Your account is deleted straight away." +
                    (if (vm.user?.isGuardian == true) " If you're the last guardian in your household, your children's profiles and logins are deleted too." else "") +
                    " Messages you posted in team chats stay, without your name.", style = MaterialTheme.typography.bodySmall)
                OutlinedTextField(password, { password = it }, label = { Text("Your password") }, visualTransformation = PasswordVisualTransformation())
                ErrorText(error)
            }
        },
        confirmButton = {
            TextButton(enabled = password.isNotEmpty(), onClick = {
                scope.launch { runCatching { vm.deleteAccount(password) }.onSuccess { onClose() }.onFailure { error = it.message } }
            }) { Text("Delete", color = MaterialTheme.colorScheme.error) }
        },
        dismissButton = { TextButton(onClick = onClose) { Text("Cancel") } },
    )
}

@Composable
fun NotificationsScreen(vm: AppViewModel, onBack: () -> Unit, onEvent: (String) -> Unit) {
    var items by remember { mutableStateOf<List<AppNotification>>(emptyList()) }
    val scope = rememberCoroutineScope()
    suspend fun load() {
        runCatching { vm.api.get<NotificationsResponse>("/notifications") }.onSuccess { items = it.items; vm.unreadNotifications = it.unread }
    }
    LaunchedEffect(Unit) { load() }
    Column(Modifier.fillMaxSize()) {
        BackBar("Notifications", onBack) {
            TextButton(onClick = { scope.launch { runCatching { vm.api.call("POST", "/notifications/read") }; load() } }) { Text("Mark all read") }
        }
        if (items.isEmpty()) Text("You're all caught up.", modifier = Modifier.padding(24.dp))
        LazyColumn {
            items(items, key = { it.id }) { n ->
                ListItem(
                    modifier = Modifier.clickable(enabled = n.eventId != null) { n.eventId?.let(onEvent) },
                    headlineContent = { Text(n.title, fontWeight = if (n.read) FontWeight.Normal else FontWeight.Bold) },
                    supportingContent = { Text(n.body) },
                    trailingContent = { Text(ago(n.createdAt), style = MaterialTheme.typography.labelSmall) },
                )
            }
        }
    }
}

/** Subscribed calendar feeds (Google/Outlook/any app) plus Instant sync into the phone's calendar. */
@Composable
fun CalendarSyncScreen(vm: AppViewModel, onBack: () -> Unit) {
    val ctx = LocalContext.current
    val sync = vm.instantSync
    val scope = rememberCoroutineScope()
    var feeds by remember { mutableStateOf<List<CalendarFeed>>(emptyList()) }
    var error by remember { mutableStateOf<String?>(null) }
    var pickCalendar by remember { mutableStateOf<List<PhoneCalendar>?>(null) }

    suspend fun load() { runCatching { vm.api.get<List<CalendarFeed>>("/calendar/feeds") }.onSuccess { feeds = it }.onFailure { error = it.message } }
    LaunchedEffect(Unit) { load() }

    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { granted ->
        if (granted.values.all { it }) pickCalendar = sync.writableCalendars() else error = "Calendar permission is needed for Instant sync."
    }

    data class Option(val scope: String, val scopeId: String?, val label: String)
    val options = buildList {
        if (!vm.household?.players.isNullOrEmpty()) {
            add(Option("household", null, "Whole family"))
            vm.household!!.players.forEach { add(Option("player", it.id, it.firstName)) }
        }
        vm.teams.forEach { add(Option("team", it.id, it.name)) }
        add(Option("mine", null, "My days"))
    }

    fun open(url: String) = runCatching { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }

    Column(Modifier.fillMaxSize()) {
        BackBar("Calendar sync", onBack)
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            ErrorText(error)
            Card(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text("⚡ Instant sync", fontWeight = FontWeight.Bold)
                            Text("Writes events straight into your phone's calendar, so changes show up in seconds instead of hours.",
                                style = MaterialTheme.typography.bodySmall)
                        }
                        Switch(sync.enabled, { on ->
                            if (on) permission.launch(arrayOf(Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR))
                            else sync.disable()
                        })
                    }
                    if (sync.enabled) {
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            options.forEach { o ->
                                FilterChip(sync.scope == o.scope && sync.scopeId == o.scopeId, {
                                    sync.setScope(o.scope, o.scopeId); scope.launch { vm.syncCalendar() }
                                }, label = { Text(o.label) })
                            }
                        }
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(if (sync.syncing) "Syncing…" else sync.lastSync?.let { "Last synced ${ago(it.toString())}" } ?: "Not synced yet",
                                style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f))
                            TextButton(onClick = { scope.launch { vm.syncCalendar() } }) { Text("Sync now") }
                        }
                        sync.lastError?.let { ErrorText(it) }
                    }
                }
            }

            SectionLabel("Subscribed calendars")
            feeds.forEach { f ->
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(f.name, fontWeight = FontWeight.Bold)
                        Text(f.lastFetchedAt?.let { "Checked by a calendar app ${ago(it)}" } ?: "Not subscribed anywhere yet", style = MaterialTheme.typography.bodySmall)
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(onClick = { open(f.googleUrl) }) { Text("Google Calendar") }
                            OutlinedButton(onClick = { open(f.outlookUrl) }) { Text("Outlook") }
                            OutlinedButton(onClick = {
                                ctx.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, f.httpsUrl), "Share calendar link"))
                            }) { Text("Share link") }
                        }
                        Row {
                            TextButton(onClick = { scope.launch { runCatching { vm.api.call("POST", "/calendar/feeds/${f.id}/rotate") }; load() } }) { Text("New link") }
                            TextButton(onClick = { scope.launch { runCatching { vm.api.call("DELETE", "/calendar/feeds/${f.id}") }; load() } }) { Text("Delete") }
                        }
                    }
                }
            }
            val missing = options.filter { o -> feeds.none { it.scope == o.scope && it.scopeId == o.scopeId } }
            if (missing.isNotEmpty()) {
                Text("Add a calendar", style = MaterialTheme.typography.labelLarge)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    missing.forEach { o ->
                        OutlinedButton(onClick = {
                            scope.launch {
                                runCatching { vm.api.call("POST", "/calendar/feeds", body("scope" to o.scope, "scopeId" to o.scopeId)) }
                                    .onFailure { error = it.message }
                                load()
                            }
                        }) { Text("+ ${o.label}") }
                    }
                }
            }
            Text("Subscribe once: new teams, seasons, time changes and cancellations show up on their own. Each link is private to you.",
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }

    pickCalendar?.let { cals ->
        AlertDialog(
            onDismissRequest = { pickCalendar = null },
            title = { Text("Sync into which calendar?") },
            text = {
                LazyColumn {
                    items(cals, key = { it.id }) { c ->
                        ListItem(modifier = Modifier.clickable {
                            sync.enable(c); pickCalendar = null; scope.launch { vm.syncCalendar() }
                        }, headlineContent = { Text(c.name) }, supportingContent = { Text(c.account) })
                    }
                    if (cals.isEmpty()) item { Text("No writable calendars found. Add a Google account in Android settings.") }
                }
            },
            confirmButton = { TextButton(onClick = { pickCalendar = null }) { Text("Cancel") } },
        )
    }
}
