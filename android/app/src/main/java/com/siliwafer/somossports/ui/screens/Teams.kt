@file:OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class, androidx.compose.material3.ExperimentalMaterial3Api::class)

package com.siliwafer.somossports.ui.screens

import androidx.compose.foundation.layout.size

import com.siliwafer.somossports.ui.trv

import com.siliwafer.somossports.ui.tr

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
import com.siliwafer.somossports.data.AcceptResult
import com.siliwafer.somossports.data.GENDERS
import com.siliwafer.somossports.data.JoinRequest
import com.siliwafer.somossports.data.LEVELS
import com.siliwafer.somossports.data.Sport
import com.siliwafer.somossports.data.TeamDivision
import com.siliwafer.somossports.data.Team
import com.siliwafer.somossports.data.TeamEvent
import com.siliwafer.somossports.data.body
import com.siliwafer.somossports.ui.AppViewModel
import com.siliwafer.somossports.ui.components.BackBar
import com.siliwafer.somossports.ui.components.Dot
import com.siliwafer.somossports.ui.components.ErrorText
import com.siliwafer.somossports.ui.components.SectionLabel
import com.siliwafer.somossports.ui.dateTimeOf
import com.siliwafer.somossports.ui.hex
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
        title = { Text(tr("New team")) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(name, { name = it }, label = { Text(tr("Team name")) })
                Box {
                    OutlinedButton(onClick = { pickingSport = true }, modifier = Modifier.fillMaxWidth()) {
                        Text(if (sport == "other") tr("Something else") else Sport.of(sport).let { "${it.emoji}  ${it.label}" })
                    }
                    DropdownMenu(pickingSport, { pickingSport = false }) {
                        Sport.all.forEach { s -> DropdownMenuItem(text = { Text("${s.emoji}  ${s.label}") }, onClick = { sport = s.id; pickingSport = false }) }
                        DropdownMenuItem(text = { Text(tr("Something else…")) }, onClick = { sport = "other"; pickingSport = false })
                    }
                }
                if (sport == "other") OutlinedTextField(otherSport, { otherSport = it }, label = { Text(tr("Which sport?")) })
                OutlinedTextField(season, { season = it }, label = { Text(tr("Season, e.g. Fall 2026")) })
                OutlinedTextField(ages, { ages = it }, label = { Text(tr("Ages, e.g. U12 or 8–10")) })
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    LEVELS.forEach { (id, label) -> FilterChip(level == id, { level = id }, label = { Text(label) }) }
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(tr("List publicly"), modifier = Modifier.weight(1f)); Switch(listed, { listed = it })
                }
                if (listed) OutlinedTextField(city, { city = it }, label = { Text(tr("Town or city")) })
                ErrorText(error)
            }
        },
        confirmButton = {
            TextButton(enabled = name.isNotBlank() && season.isNotBlank() && sportValue.isNotBlank(), onClick = {
                scope.launch {
                    try {
                        vm.api.call("POST", "/teams", body("name" to name, "sport" to sportValue, "season" to season, "ageGroup" to ages, "level" to level, "listed" to listed, "city" to city, "timezone" to java.time.ZoneId.systemDefault().id))
                        vm.refreshMe()
                        onDone()
                    } catch (e: Exception) { error = e.userMessage() }
                }
            }) { Text(tr("Create")) }
        },
        dismissButton = { TextButton(onClick = onDone) { Text(tr("Cancel")) } },
    )
}

@Composable
fun JoinScreen(vm: AppViewModel, code: String, onBack: () -> Unit) {
    var chosen by remember { mutableStateOf(setOf<String>()) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    Column(Modifier.fillMaxSize()) {
        BackBar(tr("Join {0}", code), onBack)
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(tr("Which of your players are on this team? Coaches can join without choosing anyone."))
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
                    } catch (e: Exception) { error = e.userMessage() }
                }
            }) { Text(tr("Join")) }
        }
    }
}

@Composable
fun TeamDetailScreen(vm: AppViewModel, teamId: String, onBack: () -> Unit, onEvent: (String) -> Unit, onForm: (String) -> Unit = {}, onTrip: (String?) -> Unit = {}, onFamilies: (String) -> Unit = {}, onAddEvent: (String) -> Unit = {}, onNewForm: (String) -> Unit = {}) {
    var team by remember { mutableStateOf<Team?>(null) }
    var events by remember { mutableStateOf<List<TeamEvent>>(emptyList()) }
    var requests by remember { mutableStateOf<List<JoinRequest>>(emptyList()) }
    var editingListing by remember { mutableStateOf(false) }
    var divisions by remember { mutableStateOf<List<TeamDivision>>(emptyList()) }
    var error by remember { mutableStateOf<String?>(null) }
    var reporting by remember { mutableStateOf(false) }
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    suspend fun load() {
        val t = vm.api.get<Team>("/teams/$teamId")
        team = t
        events = vm.api.get("/events?scope=team&scopeId=$teamId")
        requests = if (t.pendingRequests > 0) vm.api.get("/teams/$teamId/requests") else emptyList()
        divisions = if (t.access == "staff") runCatching { vm.api.get<List<TeamDivision>>("/teams/$teamId/divisions") }.getOrDefault(emptyList()) else emptyList()
    }
    LaunchedEffect(teamId) { try { load() } catch (e: Exception) { error = e.userMessage() } }
    Column(Modifier.fillMaxSize()) {
        BackBar(team?.name ?: tr("Team"), onBack) {
            if (team?.canManage == false) TextButton(onClick = { reporting = true }) { Text(tr("Report")) }
        }
        ErrorText(error)
        val t = team ?: return@Column
        if (reporting) ReportDialog(vm, "team", t.id, t.name) { reporting = false }
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("${Sport.of(t.sport).emoji} ${Sport.of(t.sport).label} · ${t.season}" + (t.ageGroup?.let { " · $it" } ?: ""), color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (requests.isNotEmpty()) {
                SectionLabel(tr("Asking to join ({0})", requests.size))
                requests.forEach { r ->
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text("${r.playerName} · ${r.age}", fontWeight = FontWeight.SemiBold)
                            r.requestedBy?.let { Text(tr("Asked by {0}", it), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                            r.message?.let { Text(it) }
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                listOf("accept" to tr("Accept"), "decline" to tr("Decline")).forEach { (action, label) ->
                                    val go = { scope.launch { try { vm.api.call("POST", "/teams/$teamId/requests/${r.id}", body("action" to action)); load() } catch (e: Exception) { error = e.userMessage() } } }
                                    if (action == "accept") Button(onClick = { go() }) { Text(label) } else OutlinedButton(onClick = { go() }) { Text(label) }
                                }
                            }
                        }
                    }
                }
                Text(tr("From Find a team. Accepting adds the player to the roster and their family gets the schedule and team chat."),
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (divisions.isNotEmpty()) {
                SectionLabel(tr("Leagues"))
                divisions.forEach { d ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text("${d.leagueName} · ${d.divisionName}", fontWeight = FontWeight.SemiBold)
                            Text(d.orgName, style = MaterialTheme.typography.bodySmall)
                        }
                        when (d.status) {
                            "accepted" -> Text(tr("In"), color = MaterialTheme.colorScheme.primary)
                            "pending" -> Text(tr("Waiting"), color = MaterialTheme.colorScheme.tertiary)
                            "declined" -> Text(tr("Declined"))
                            else -> OutlinedButton(onClick = { scope.launch { try { vm.api.call("POST", "/divisions/${d.divisionId}/teams", body("teamId" to t.id)); load() } catch (e: Exception) { error = e.userMessage() } } }) { Text(tr("Enter")) }
                        }
                    }
                }
            }
            TeamExtras(vm, t.id, t.canManage, onForm, onNewForm)
            if (t.canManage) PayoutsSection(vm, "team", t.id)
            TeamTrips(vm, t.id, t.canManage, t.myPlayerIds, onTrip)
            if (t.familyInviteCode != null) RosterTools(vm, t.id, t.name)
            if (t.familyInviteCode != null) {
                SectionLabel(tr("Finding players"))
                ListItem(
                    modifier = Modifier.clickable { editingListing = true },
                    headlineContent = { Text(if (t.listed) tr("Listed publicly") else tr("Not listed publicly"), fontWeight = FontWeight.SemiBold) },
                    supportingContent = { Text(if (!t.listed) tr("Only people with your invite code can find this team") else if (t.recruiting) tr("Families can ask to join") else tr("Shown as full: no new requests")) },
                    trailingContent = { Text(tr("Edit"), color = MaterialTheme.colorScheme.primary) },
                )
            }
            t.familyInviteCode?.let { code ->
                Card(Modifier.fillMaxWidth()) {
                    Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(tr("Family invite code"), style = MaterialTheme.typography.labelMedium)
                            Text(code, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.headlineSmall)
                            t.staffInviteCode?.let { code ->
                                Text(if (t.staffInviteRole == "manager") tr("Manager code: {0}", code) else tr("Coach code: {0}", code), style = MaterialTheme.typography.bodySmall)
                                TextButton(onClick = { scope.launch { runCatching { vm.api.send<Team>("POST", "/teams/${t.id}/invites", body("kind" to "staff", "role" to if (t.staffInviteRole == "manager") "coach" else "manager")) }.onSuccess { team = it }.onFailure { error = it.userMessage() } } }) {
                                    Text(if (t.staffInviteRole == "manager") tr("Make it a coach code") else tr("Make it a manager code"))
                                }
                            }
                        }
                        IconButton(onClick = {
                            val send = Intent(Intent.ACTION_SEND).setType("text/plain")
                                .putExtra(Intent.EXTRA_TEXT, tr("Join {0} on Somos Sports: {1}/join/{2}", t.name, vm.server, code))
                            ctx.startActivity(Intent.createChooser(send, tr("Share invite")))
                        }) { Icon(Icons.Filled.Share, tr("Share invite")) }
                    }
                }
            }
            t.families?.let { fam ->
                ListItem(
                    modifier = Modifier.clickable { onFamilies(t.id) },
                    headlineContent = { Text(tr("Imported families"), fontWeight = FontWeight.SemiBold) },
                    supportingContent = { Text(tr("{0} of {1} linked to an account", fam.linked, fam.total)) },
                    trailingContent = { Text("›") },
                )
            }
            SectionLabel(tr("Upcoming"))
            if (t.canManage) TextButton(onClick = { onAddEvent(t.id) }) { Text(tr("+ Add event")) }
            // Anything not over yet; finished games are under Past games.
            events.filter { java.time.Instant.parse(it.endsAt).isAfter(java.time.Instant.now()) }.take(10).forEach { e ->
                ListItem(modifier = Modifier.clickable { onEvent(e.id) },
                    headlineContent = { Text(e.displayTitle) }, supportingContent = { Text(dateTimeOf(e.startsAt)) })
            }
            PastGames(vm, t.id, onEvent)
            SectionLabel(tr("Roster ({0})", t.roster.size))
            t.roster.forEach { r ->
                var menu by remember(r.playerId) { mutableStateOf(false) }
                val coach = t.familyInviteCode != null
                ListItem(
                    modifier = if (coach || r.playerId in t.myPlayerIds) Modifier.clickable { menu = true } else Modifier,
                    leadingContent = { Text(r.jersey?.let { "#$it" } ?: "  ", fontWeight = FontWeight.Bold) },
                    headlineContent = { Text("${r.firstName} ${r.lastName}") },
                    supportingContent = { Text(if (r.guardians.isEmpty() && t.families != null) tr("Family not linked yet") else r.guardians.joinToString { it.name }) },
                )
                if (menu) {
                    var jersey by remember(r.playerId) { mutableStateOf(r.jersey.orEmpty()) }
                    var sure by remember(r.playerId) { mutableStateOf(false) }
                    AlertDialog(
                        onDismissRequest = { menu = false },
                        title = { Text("${r.firstName} ${r.lastName}") },
                        text = {
                            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                if (coach) OutlinedTextField(jersey, { jersey = it.take(10) }, label = { Text(tr("Jersey number")) }, singleLine = true)
                                TextButton(onClick = {
                                    if (!sure) sure = true
                                    else scope.launch { runCatching { vm.api.call("DELETE", "/teams/${t.id}/roster/${r.playerId}") }.onSuccess { menu = false; load(); vm.refreshMe() }.onFailure { error = it.userMessage() } }
                                }) { Text(if (sure) tr("Take {0} off this team?", r.firstName) else if (coach) tr("Remove from team") else tr("Leave team"), color = MaterialTheme.colorScheme.error) }
                            }
                        },
                        confirmButton = { if (coach) TextButton(onClick = { scope.launch { runCatching { vm.api.send<Team>("PATCH", "/teams/${t.id}/roster/${r.playerId}", body("jersey" to jersey.trim())) }.onSuccess { team = it; menu = false }.onFailure { error = it.userMessage() } } }) { Text(tr("Save")) } },
                        dismissButton = { TextButton(onClick = { menu = false }) { Text(tr("Close")) } },
                    )
                }
            }
            SectionLabel(tr("Staff"))
            t.staff.forEach { s ->
                var sure by remember(s.userId) { mutableStateOf(false) }
                ListItem(headlineContent = { Text(s.name) }, supportingContent = { Text(trv(s.role)) }, trailingContent = {
                    if (t.familyInviteCode != null && t.staff.size > 1) TextButton(onClick = {
                        if (!sure) sure = true
                        else scope.launch { runCatching { vm.api.call("DELETE", "/teams/${t.id}/staff/${s.userId}") }.onSuccess { if (s.userId == vm.user?.id) { vm.refreshMe(); onBack() } else load() }.onFailure { error = it.userMessage() } }
                    }) { Text(if (sure) tr("Take {0} off the staff?", s.name) else if (s.userId == vm.user?.id) tr("Leave") else tr("Remove"), color = MaterialTheme.colorScheme.error) }
                })
            }
        }
    }
    val t = team
    if (editingListing && t != null) ListingDialog(vm, t, onDone = { updated -> editingListing = false; if (updated != null) team = updated })
}

private val TEAM_ZONES = listOf("America/New_York", "America/Chicago", "America/Denver", "America/Phoenix", "America/Los_Angeles", "America/Anchorage", "Pacific/Honolulu", "America/Puerto_Rico", "America/Toronto", "America/Vancouver", "America/Mexico_City", "Europe/London", "Europe/Madrid", "Asia/Shanghai")

/** Coaches choose whether and how their team appears in Discover. */
@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
private fun ListingDialog(vm: AppViewModel, team: Team, onDone: (Team?) -> Unit) {
    var listed by remember { mutableStateOf(team.listed) }
    var recruiting by remember { mutableStateOf(team.recruiting) }
    var level by remember { mutableStateOf(team.level) }
    var gender by remember { mutableStateOf(team.gender ?: "coed") }
    var city by remember { mutableStateOf(team.city ?: "") }
    var about by remember { mutableStateOf(team.about ?: "") }
    var timezone by remember { mutableStateOf(team.timezone) }
    var publicClips by remember { mutableStateOf(team.publicClips) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    AlertDialog(
        onDismissRequest = { onDone(null) },
        title = { Text(tr("Public listing")) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) { Text(tr("List publicly"), Modifier.weight(1f)); Switch(listed, { listed = it }) }
                Row(verticalAlignment = Alignment.CenterVertically) { Text(tr("Taking new players"), Modifier.weight(1f)); Switch(recruiting, { recruiting = it }, enabled = listed) }
                Row(verticalAlignment = Alignment.CenterVertically) { Text(tr("Let families post game clips publicly"), Modifier.weight(1f)); Switch(publicClips, { publicClips = it }) }
                Text(tr("Clips show other families’ kids. When this is off, clips are shared with families only. You’re told when one goes public and can take it down."), style = MaterialTheme.typography.bodySmall)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) { LEVELS.forEach { (id, label) -> FilterChip(level == id, { level = id }, label = { Text(label) }) } }
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) { GENDERS.forEach { (id, label) -> FilterChip(gender == id, { gender = id }, label = { Text(label) }) } }
                OutlinedTextField(city, { city = it }, label = { Text(tr("Town or city")) })
                // Where the team plays: imported schedules and notification times are read in this zone.
                Text(tr("Time zone"), style = MaterialTheme.typography.labelMedium)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    (if (timezone in TEAM_ZONES) TEAM_ZONES else listOf(timezone) + TEAM_ZONES).forEach { z ->
                        FilterChip(timezone == z, { timezone = z }, label = { Text(z.substringAfterLast('/').replace('_', ' ')) })
                    }
                }
                OutlinedTextField(about, { about = it }, label = { Text(tr("About the team")) }, minLines = 3)
                Text(tr("Families see the team's name, sport, ages, level, town, coaches and this note. Never the roster."), style = MaterialTheme.typography.bodySmall)
                ErrorText(error)
            }
        },
        confirmButton = {
            TextButton(onClick = {
                scope.launch {
                    try {
                        val t = vm.api.send<Team>("PATCH", "/teams/${team.id}", body("listed" to listed, "recruiting" to recruiting, "level" to level, "gender" to gender, "city" to city, "about" to about, "timezone" to timezone, "publicClips" to publicClips))
                        onDone(t)
                    } catch (e: Exception) { error = e.userMessage() }
                }
            }) { Text(tr("Save")) }
        },
        dismissButton = { TextButton(onClick = { onDone(null) }) { Text(tr("Cancel")) } },
    )
}

/** Team page: games already played, newest first, with the score and result. */
@Composable
private fun PastGames(vm: AppViewModel, teamId: String, onEvent: (String) -> Unit) {
    var games by remember(teamId) { mutableStateOf<List<com.siliwafer.somossports.data.PastGame>>(emptyList()) }
    var all by remember { mutableStateOf(false) }
    LaunchedEffect(teamId) { runCatching { vm.api.get<List<com.siliwafer.somossports.data.PastGame>>("/teams/$teamId/past-games") }.onSuccess { games = it } }
    val record = listOf("W", "L", "T").map { r -> games.count { it.result == r } }
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.weight(1f)) { SectionLabel(tr("Past games")) }
        if (record.sum() > 0) Text(if (record[2] > 0) tr("{0}–{1}–{2}", record[0], record[1], record[2]) else tr("{0}–{1}", record[0], record[1]),
            fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
    if (games.isEmpty()) Text(tr("No games played yet."), color = MaterialTheme.colorScheme.onSurfaceVariant)
    (if (all) games else games.take(5)).forEach { g ->
        ListItem(
            modifier = Modifier.clickable { onEvent(g.eventId) },
            leadingContent = {
                val bg = when (g.result) { "W" -> com.siliwafer.somossports.ui.Going; "L" -> com.siliwafer.somossports.ui.Out; else -> MaterialTheme.colorScheme.surfaceVariant }
                Box(Modifier.size(30.dp).background(bg, androidx.compose.foundation.shape.RoundedCornerShape(7.dp)), contentAlignment = Alignment.Center) {
                    Text(g.result?.let { tr(it) } ?: "–", fontWeight = FontWeight.Bold, color = if (g.result == "W" || g.result == "L") androidx.compose.ui.graphics.Color.White else MaterialTheme.colorScheme.onSurfaceVariant)
                }
            },
            headlineContent = { Text(g.opponent?.let { tr("vs {0}", it) } ?: g.title ?: tr("Game"), fontWeight = FontWeight.SemiBold, maxLines = 1) },
            supportingContent = { Text(listOfNotNull(com.siliwafer.somossports.ui.dayOf(g.startsAt), g.locationName).joinToString(" · "), maxLines = 1) },
            trailingContent = {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (g.hasVideo) Text("▶ ", color = MaterialTheme.colorScheme.primary)
                    if (g.us != null && g.them != null) Text("${g.us}–${g.them}", fontWeight = FontWeight.Bold, style = MaterialTheme.typography.titleMedium)
                    else Text(tr("No score"), style = MaterialTheme.typography.labelSmall)
                }
            },
        )
    }
    if (games.size > 5) TextButton(onClick = { all = !all }) { Text(if (all) tr("Show fewer") else tr("Show all {0}", games.size)) }
}
