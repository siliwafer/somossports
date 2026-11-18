@file:OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class, androidx.compose.material3.ExperimentalMaterial3Api::class)

package app.teamledger.android.ui.screens

import android.content.Intent
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import app.teamledger.android.data.AcceptResult
import app.teamledger.android.data.Team
import app.teamledger.android.data.TeamEvent
import app.teamledger.android.data.body
import app.teamledger.android.ui.AppViewModel
import app.teamledger.android.ui.components.BackBar
import app.teamledger.android.ui.components.Dot
import app.teamledger.android.ui.components.ErrorText
import app.teamledger.android.ui.components.SectionLabel
import app.teamledger.android.ui.dateTimeOf
import app.teamledger.android.ui.hex
import kotlinx.coroutines.launch

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TeamsScreen(vm: AppViewModel, onOpen: (String) -> Unit, onJoin: (String) -> Unit) {
    var code by remember { mutableStateOf("") }
    var creating by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxSize()) {
        TopAppBar(title = { Text("Teams", fontWeight = FontWeight.Bold) }, actions = {
            if (vm.user?.tier == "adult") IconButton(onClick = { creating = true }) { Icon(Icons.Filled.Add, "Create team") }
        })
        Row(Modifier.padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(code, { code = it.uppercase() }, label = { Text("Invite code") }, singleLine = true, modifier = Modifier.weight(1f))
            TextButton(enabled = code.isNotBlank(), onClick = { onJoin(code.trim()) }) { Text("Join") }
        }
        LazyColumn {
            item { SectionLabel("Your teams") }
            items(vm.teams, key = { it.id }) { t ->
                ListItem(
                    modifier = Modifier.clickable { onOpen(t.id) },
                    leadingContent = { Box(Modifier.width(6.dp).height(36.dp).background(hex(t.color))) },
                    headlineContent = { Text(t.name, fontWeight = FontWeight.SemiBold) },
                    supportingContent = { Text("${t.sport.replaceFirstChar(Char::uppercase)} · ${t.season}" + (t.clubName?.let { " · $it" } ?: "")) },
                    trailingContent = { Text(if (t.access == "staff") "Coach" else t.access.replaceFirstChar(Char::uppercase), color = MaterialTheme.colorScheme.primary) },
                )
            }
            if (vm.teams.isEmpty()) item { Text("No teams yet. Ask your coach for an invite code.", modifier = Modifier.padding(16.dp)) }
        }
    }
    if (creating) CreateTeamDialog(vm) { creating = false }
}

@Composable
private fun CreateTeamDialog(vm: AppViewModel, onDone: () -> Unit) {
    var name by remember { mutableStateOf("") }
    var sport by remember { mutableStateOf("soccer") }
    var season by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    AlertDialog(
        onDismissRequest = onDone,
        title = { Text("New team") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(name, { name = it }, label = { Text("Team name") })
                OutlinedTextField(sport, { sport = it }, label = { Text("Sport") })
                OutlinedTextField(season, { season = it }, label = { Text("Season, e.g. Fall 2026") })
                ErrorText(error)
            }
        },
        confirmButton = {
            TextButton(enabled = name.isNotBlank() && season.isNotBlank(), onClick = {
                scope.launch {
                    try {
                        vm.api.call("POST", "/teams", body("name" to name, "sport" to sport, "season" to season))
                        vm.refreshMe()
                        onDone()
                    } catch (e: Exception) { error = e.message }
                }
            }) { Text("Create") }
        },
        dismissButton = { TextButton(onClick = onDone) { Text("Cancel") } },
    )
}

@Composable
fun JoinScreen(vm: AppViewModel, code: String, onBack: () -> Unit) {
    var chosen by remember { mutableStateOf(setOf<String>()) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    Column(Modifier.fillMaxSize()) {
        BackBar("Join $code", onBack)
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Which of your players are on this team? Coaches can join without choosing anyone.")
            vm.household?.players.orEmpty().forEach { p ->
                Row(Modifier.fillMaxWidth().clickable { chosen = if (p.id in chosen) chosen - p.id else chosen + p.id }, verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(p.id in chosen, null); Dot(hex(p.color)); Text("  ${p.firstName} ${p.lastName}")
                }
            }
            ErrorText(error)
            Button(onClick = {
                scope.launch {
                    try {
                        vm.api.send<AcceptResult>("POST", "/invites/accept", body("code" to code, "playerIds" to chosen.toList()))
                        vm.refreshMe()
                        onBack()
                    } catch (e: Exception) { error = e.message }
                }
            }) { Text("Join") }
        }
    }
}

@Composable
fun TeamDetailScreen(vm: AppViewModel, teamId: String, onBack: () -> Unit, onEvent: (String) -> Unit) {
    var team by remember { mutableStateOf<Team?>(null) }
    var events by remember { mutableStateOf<List<TeamEvent>>(emptyList()) }
    var error by remember { mutableStateOf<String?>(null) }
    val ctx = LocalContext.current
    LaunchedEffect(teamId) {
        try {
            team = vm.api.get("/teams/$teamId")
            events = vm.api.get("/events?scope=team&scopeId=$teamId")
        } catch (e: Exception) { error = e.message }
    }
    Column(Modifier.fillMaxSize()) {
        BackBar(team?.name ?: "Team", onBack)
        ErrorText(error)
        val t = team ?: return@Column
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("${t.sport.replaceFirstChar(Char::uppercase)} · ${t.season}" + (t.ageGroup?.let { " · $it" } ?: ""), color = MaterialTheme.colorScheme.onSurfaceVariant)
            t.familyInviteCode?.let { code ->
                Card(Modifier.fillMaxWidth()) {
                    Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text("Family invite code", style = MaterialTheme.typography.labelMedium)
                            Text(code, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.headlineSmall)
                            t.staffInviteCode?.let { Text("Coach code: $it", style = MaterialTheme.typography.bodySmall) }
                        }
                        IconButton(onClick = {
                            val send = Intent(Intent.ACTION_SEND).setType("text/plain")
                                .putExtra(Intent.EXTRA_TEXT, "Join ${t.name} on TeamLedger: ${vm.server}/join/$code")
                            ctx.startActivity(Intent.createChooser(send, "Share invite"))
                        }) { Icon(Icons.Filled.Share, "Share invite") }
                    }
                }
            }
            SectionLabel("Upcoming")
            events.take(10).forEach { e ->
                ListItem(modifier = Modifier.clickable { onEvent(e.id) },
                    headlineContent = { Text(e.displayTitle) }, supportingContent = { Text(dateTimeOf(e.startsAt)) })
            }
            SectionLabel("Roster (${t.roster.size})")
            t.roster.forEach { r ->
                ListItem(
                    leadingContent = { Text(r.jersey?.let { "#$it" } ?: "  ", fontWeight = FontWeight.Bold) },
                    headlineContent = { Text("${r.firstName} ${r.lastName}") },
                    supportingContent = { Text(r.guardians.joinToString { it.name }) },
                )
            }
            SectionLabel("Staff")
            t.staff.forEach { s -> ListItem(headlineContent = { Text(s.name) }, trailingContent = { Text(s.role.replaceFirstChar(Char::uppercase)) }) }
        }
    }
}
