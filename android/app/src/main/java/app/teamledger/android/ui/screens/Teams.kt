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
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilterChip
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Switch
import app.teamledger.android.data.AcceptResult
import app.teamledger.android.data.GENDERS
import app.teamledger.android.data.JoinRequest
import app.teamledger.android.data.LEVELS
import app.teamledger.android.data.Sport
import app.teamledger.android.data.TeamDivision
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

/** Start a team: name, sport from the catalogue (or any other), season, ages, level and Public listing. */
@Composable
fun CreateTeamDialog(vm: AppViewModel, onDone: () -> Unit) {
    var name by remember { mutableStateOf("") }
    var sport by remember { mutableStateOf("soccer") }
    var otherSport by remember { mutableStateOf("") }
    var pickingSport by remember { mutableStateOf(false) }
    var season by remember { mutableStateOf("") }
    var ages by remember { mutableStateOf("") }
    var level by remember { mutableStateOf("rec") }
    var listed by remember { mutableStateOf(false) }
    var city by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val sportValue = if (sport == "other") otherSport else sport
    AlertDialog(
        onDismissRequest = onDone,
        title = { Text("New team") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(name, { name = it }, label = { Text("Team name") })
                Box {
                    OutlinedButton(onClick = { pickingSport = true }, modifier = Modifier.fillMaxWidth()) {
                        Text(if (sport == "other") "Something else" else Sport.of(sport).let { "${it.emoji}  ${it.label}" })
                    }
                    DropdownMenu(pickingSport, { pickingSport = false }) {
                        Sport.all.forEach { s -> DropdownMenuItem(text = { Text("${s.emoji}  ${s.label}") }, onClick = { sport = s.id; pickingSport = false }) }
                        DropdownMenuItem(text = { Text("Something else…") }, onClick = { sport = "other"; pickingSport = false })
                    }
                }
                if (sport == "other") OutlinedTextField(otherSport, { otherSport = it }, label = { Text("Which sport?") })
                OutlinedTextField(season, { season = it }, label = { Text("Season, e.g. Fall 2026") })
                OutlinedTextField(ages, { ages = it }, label = { Text("Ages, e.g. U12 or 8–10") })
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    LEVELS.forEach { (id, label) -> FilterChip(level == id, { level = id }, label = { Text(label) }) }
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("List publicly", modifier = Modifier.weight(1f)); Switch(listed, { listed = it })
                }
                if (listed) OutlinedTextField(city, { city = it }, label = { Text("Town or city") })
                ErrorText(error)
            }
        },
        confirmButton = {
            TextButton(enabled = name.isNotBlank() && season.isNotBlank() && sportValue.isNotBlank(), onClick = {
                scope.launch {
                    try {
                        vm.api.call("POST", "/teams", body("name" to name, "sport" to sportValue, "season" to season, "ageGroup" to ages, "level" to level, "listed" to listed, "city" to city))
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
fun TeamDetailScreen(vm: AppViewModel, teamId: String, onBack: () -> Unit, onEvent: (String) -> Unit, onForm: (String) -> Unit = {}, onTrip: (String?) -> Unit = {}) {
    var team by remember { mutableStateOf<Team?>(null) }
    var events by remember { mutableStateOf<List<TeamEvent>>(emptyList()) }
    var requests by remember { mutableStateOf<List<JoinRequest>>(emptyList()) }
    var editingListing by remember { mutableStateOf(false) }
    var divisions by remember { mutableStateOf<List<TeamDivision>>(emptyList()) }
    var error by remember { mutableStateOf<String?>(null) }
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    suspend fun load() {
        val t = vm.api.get<Team>("/teams/$teamId")
        team = t
        events = vm.api.get("/events?scope=team&scopeId=$teamId")
        requests = if (t.pendingRequests > 0) vm.api.get("/teams/$teamId/requests") else emptyList()
        divisions = if (t.access == "staff") runCatching { vm.api.get<List<TeamDivision>>("/teams/$teamId/divisions") }.getOrDefault(emptyList()) else emptyList()
    }
    LaunchedEffect(teamId) { try { load() } catch (e: Exception) { error = e.message } }
    Column(Modifier.fillMaxSize()) {
        BackBar(team?.name ?: "Team", onBack)
        ErrorText(error)
        val t = team ?: return@Column
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("${Sport.of(t.sport).emoji} ${Sport.of(t.sport).label} · ${t.season}" + (t.ageGroup?.let { " · $it" } ?: ""), color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (requests.isNotEmpty()) {
                SectionLabel("Asking to join (${requests.size})")
                requests.forEach { r ->
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text("${r.playerName} · ${r.age}", fontWeight = FontWeight.SemiBold)
                            r.requestedBy?.let { Text("Asked by $it", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                            r.message?.let { Text(it) }
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                listOf("accept" to "Accept", "decline" to "Decline").forEach { (action, label) ->
                                    val go = { scope.launch { try { vm.api.call("POST", "/teams/$teamId/requests/${r.id}", body("action" to action)); load() } catch (e: Exception) { error = e.message } } }
                                    if (action == "accept") Button(onClick = { go() }) { Text(label) } else OutlinedButton(onClick = { go() }) { Text(label) }
                                }
                            }
                        }
                    }
                }
                Text("From Find a team. Accepting adds the player to the roster and their family gets the schedule and team chat.",
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (divisions.isNotEmpty()) {
                SectionLabel("Leagues")
                divisions.forEach { d ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text("${d.leagueName} · ${d.divisionName}", fontWeight = FontWeight.SemiBold)
                            Text(d.orgName, style = MaterialTheme.typography.bodySmall)
                        }
                        when (d.status) {
                            "accepted" -> Text("In", color = MaterialTheme.colorScheme.primary)
                            "pending" -> Text("Waiting", color = MaterialTheme.colorScheme.tertiary)
                            "declined" -> Text("Declined")
                            else -> OutlinedButton(onClick = { scope.launch { try { vm.api.call("POST", "/divisions/${d.divisionId}/teams", body("teamId" to t.id)); load() } catch (e: Exception) { error = e.message } } }) { Text("Enter") }
                        }
                    }
                }
            }
            TeamExtras(vm, t.id, t.canManage, onForm)
            TeamTrips(vm, t.id, t.canManage, t.myPlayerIds, onTrip)
            if (t.familyInviteCode != null) RosterTools(vm, t.id, t.name)
            if (t.familyInviteCode != null) {
                SectionLabel("Finding players")
                ListItem(
                    modifier = Modifier.clickable { editingListing = true },
                    headlineContent = { Text(if (t.listed) "Listed publicly" else "Not listed publicly", fontWeight = FontWeight.SemiBold) },
                    supportingContent = { Text(if (!t.listed) "Only people with your invite code can find this team" else if (t.recruiting) "Families can ask to join" else "Shown as full: no new requests") },
                    trailingContent = { Text("Edit", color = MaterialTheme.colorScheme.primary) },
                )
            }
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
    val t = team
    if (editingListing && t != null) ListingDialog(vm, t, onDone = { updated -> editingListing = false; if (updated != null) team = updated })
}

/** Coaches choose whether and how their team appears in Discover. */
@Composable
private fun ListingDialog(vm: AppViewModel, team: Team, onDone: (Team?) -> Unit) {
    var listed by remember { mutableStateOf(team.listed) }
    var recruiting by remember { mutableStateOf(team.recruiting) }
    var level by remember { mutableStateOf(team.level) }
    var gender by remember { mutableStateOf(team.gender ?: "coed") }
    var city by remember { mutableStateOf(team.city ?: "") }
    var about by remember { mutableStateOf(team.about ?: "") }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    AlertDialog(
        onDismissRequest = { onDone(null) },
        title = { Text("Public listing") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) { Text("List publicly", Modifier.weight(1f)); Switch(listed, { listed = it }) }
                Row(verticalAlignment = Alignment.CenterVertically) { Text("Taking new players", Modifier.weight(1f)); Switch(recruiting, { recruiting = it }, enabled = listed) }
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) { LEVELS.forEach { (id, label) -> FilterChip(level == id, { level = id }, label = { Text(label) }) } }
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) { GENDERS.forEach { (id, label) -> FilterChip(gender == id, { gender = id }, label = { Text(label) }) } }
                OutlinedTextField(city, { city = it }, label = { Text("Town or city") })
                OutlinedTextField(about, { about = it }, label = { Text("About the team") }, minLines = 3)
                Text("Families see the team's name, sport, ages, level, town, coaches and this note. Never the roster.", style = MaterialTheme.typography.bodySmall)
                ErrorText(error)
            }
        },
        confirmButton = {
            TextButton(onClick = {
                scope.launch {
                    try {
                        val t = vm.api.send<Team>("PATCH", "/teams/${team.id}", body("listed" to listed, "recruiting" to recruiting, "level" to level, "gender" to gender, "city" to city, "about" to about))
                        onDone(t)
                    } catch (e: Exception) { error = e.message }
                }
            }) { Text("Save") }
        },
        dismissButton = { TextButton(onClick = { onDone(null) }) { Text("Cancel") } },
    )
}
