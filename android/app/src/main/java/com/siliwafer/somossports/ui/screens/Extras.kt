@file:OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class, androidx.compose.material3.ExperimentalMaterial3Api::class)

package com.siliwafer.somossports.ui.screens

import com.siliwafer.somossports.data.moneyCents
import com.siliwafer.somossports.data.money
import com.siliwafer.somossports.ui.trv
import com.siliwafer.somossports.ui.trn

import com.siliwafer.somossports.ui.tr

import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.foundation.layout.Box

import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilterChip
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.siliwafer.somossports.data.Division
import com.siliwafer.somossports.data.EventDetail
import com.siliwafer.somossports.data.EventRef
import com.siliwafer.somossports.data.GENDERS
import com.siliwafer.somossports.data.League
import com.siliwafer.somossports.data.LeagueMatch
import com.siliwafer.somossports.data.OrgDetail
import com.siliwafer.somossports.data.OrgSummary
import com.siliwafer.somossports.data.RefProfile
import com.siliwafer.somossports.data.RefsMe
import com.siliwafer.somossports.data.Sport
import com.siliwafer.somossports.data.SubRequest
import com.siliwafer.somossports.data.body
import com.siliwafer.somossports.ui.AppViewModel
import com.siliwafer.somossports.ui.Display
import com.siliwafer.somossports.ui.components.BackBar
import com.siliwafer.somossports.ui.components.Dot
import com.siliwafer.somossports.ui.components.ErrorText
import com.siliwafer.somossports.ui.components.SectionLabel
import com.siliwafer.somossports.ui.dateTimeOf
import com.siliwafer.somossports.ui.hex
import com.siliwafer.somossports.ui.kicker
import com.siliwafer.somossports.ui.timeOf
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId

// ---------- Event page: game video, subs, refs ----------

@Composable
fun EventExtras(vm: AppViewModel, e: EventDetail, onVideo: () -> Unit) {
    var subs by remember { mutableStateOf<List<SubRequest>>(emptyList()) }
    var refs by remember { mutableStateOf<List<EventRef>>(emptyList()) }
    var available by remember { mutableStateOf<List<RefProfile>?>(null) }
    var asking by remember { mutableStateOf(false) }
    var subPool by remember { mutableStateOf<List<com.siliwafer.somossports.data.AvailableSub>?>(null) }
    val asked = remember { mutableStateListOf<String>() }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val upcoming = Instant.parse(e.endsAt).isAfter(Instant.now()) && e.status != "cancelled"
    suspend fun load() {
        try { subs = vm.api.get("/events/${e.id}/subs"); refs = vm.api.get("/events/${e.id}/refs") } catch (x: Exception) { error = x.userMessage() }
    }
    fun act(op: suspend () -> Unit) = scope.launch { try { op(); error = null; load() } catch (x: Exception) { error = x.userMessage() } }
    LaunchedEffect(e.id) { load() }

    Card(Modifier.fillMaxWidth().clickable(onClick = onVideo)) {
        Column(Modifier.padding(14.dp)) {
            Text(tr("Game video ›"), fontWeight = FontWeight.SemiBold)
            Text(tr("Watch live, recordings, moments and clips. Parents can go live from an hour before."), style = MaterialTheme.typography.bodySmall)
        }
    }
    ErrorText(error)
    if (subs.isNotEmpty() || (e.canManage && upcoming && !e.asSub)) {
        SectionLabel(tr("Subs"))
        subs.forEach { r ->
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(listOfNotNull(tr("{0}/{1} filled", r.filled, r.spots), r.position, trv(r.status)).joinToString(" · "), fontWeight = FontWeight.SemiBold)
                r.note?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
                r.offers.forEach { o ->
                    Column(Modifier.padding(start = 8.dp)) {
                        Text("${o.playerName} · ${o.age}", fontWeight = FontWeight.SemiBold)
                        Text(tr("Offered by {0}{1}", o.offeredBy ?: tr("a family"), o.message?.let { ": “$it”" } ?: ""), style = MaterialTheme.typography.bodySmall)
                        if (o.status == "pending" && r.canDecide) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(onClick = { act { vm.api.call("POST", "/subs/offers/${o.id}", body("action" to "accept")) } }) { Text(tr("Accept")) }
                            OutlinedButton(onClick = { act { vm.api.call("POST", "/subs/offers/${o.id}", body("action" to "decline")) } }) { Text(tr("Decline")) }
                        } else Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(trv(o.status).uppercase(), style = kicker(11), color = MaterialTheme.colorScheme.primary)
                            if (o.status == "accepted" && r.canDecide) TextButton(onClick = { act { vm.api.call("POST", "/subs/offers/${o.id}", body("action" to "remove")) } }) { Text(tr("Remove"), color = MaterialTheme.colorScheme.error) }
                        }
                    }
                }
                if (e.canManage && r.status == "open") {
                    val pool = subPool
                    if (pool == null) TextButton(onClick = { scope.launch { subPool = runCatching { vm.api.get<List<com.siliwafer.somossports.data.AvailableSub>>("/teams/${e.teamId}/available-subs") }.getOrDefault(emptyList()) } }) { Text(tr("Players available to sub nearby")) }
                    else {
                        pool.forEach { a ->
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Column(Modifier.weight(1f)) { Text("${a.name} · ${a.age}", fontWeight = FontWeight.SemiBold); Text(listOfNotNull(a.positions, a.city).joinToString(" · "), style = MaterialTheme.typography.bodySmall) }
                                if (a.userId in asked) Text(tr("Asked"), style = MaterialTheme.typography.bodySmall)
                                else OutlinedButton(onClick = { act { vm.api.call("POST", "/subs/${r.id}/invite", body("userId" to a.userId)); asked.add(a.userId) } }) { Text(tr("Ask")) }
                            }
                        }
                        if (pool.isEmpty()) Text(tr("Nobody has said they're available for this sport yet."), style = MaterialTheme.typography.bodySmall)
                    }
                }
                if (e.canManage && r.status != "cancelled") TextButton(onClick = { act { vm.api.call("DELETE", "/subs/${r.id}") } }) { Text(tr("Stop looking")) }
            }
        }
        if (e.canManage && upcoming) OutlinedButton(onClick = { asking = true }) { Text(tr("Ask for subs")) }
    }
    if (refs.isNotEmpty() || e.canManage) {
        SectionLabel(tr("Refs"))
        refs.forEach { r ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(r.name, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                Text("${trv(r.role)} · ${if (r.status == "requested") tr("Asked") else tr("Confirmed")}", style = MaterialTheme.typography.labelMedium)
                if (e.canManage && e.matchId == null) TextButton(onClick = { act { vm.api.call("DELETE", "/refs/assignments/${r.id}") } }) { Text("×") }
            }
        }
        if (refs.isEmpty()) Text(tr("No refs on this game yet."), style = MaterialTheme.typography.bodySmall)
        if (e.matchId != null) Text(tr("The league assigns refs for this game."), style = MaterialTheme.typography.bodySmall)
        else if (e.canManage && upcoming) OutlinedButton(onClick = { scope.launch { available = runCatching { vm.api.get<List<RefProfile>>("/refs?sport=${e.sport}") }.getOrDefault(emptyList()) } }) { Text(tr("Request a ref")) }
    }
    if (asking) AskSubsDialog(vm, e.id) { asking = false; scope.launch { load() } }
    available?.let { list ->
        AlertDialog(
            onDismissRequest = { available = null },
            title = { Text(tr("Request a ref")) },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState())) {
                    list.forEach { r ->
                        ListItem(headlineContent = { Text(r.name) }, supportingContent = { Text(listOfNotNull(r.city, r.sports.joinToString { Sport.of(it).label }).joinToString(" · ")) },
                            trailingContent = {
                                TextButton(onClick = {
                                    act { vm.api.call("POST", "/refs/assignments", if (e.matchId != null) body("matchId" to e.matchId, "refUserId" to r.userId, "mode" to "request") else body("eventId" to e.id, "refUserId" to r.userId, "mode" to "request")) }
                                    available = null
                                }) { Text(tr("Ask")) }
                            })
                    }
                    if (list.isEmpty()) Text(tr("No refs for this sport have a profile yet."))
                }
            },
            confirmButton = { TextButton(onClick = { available = null }) { Text(tr("Close")) } },
        )
    }
}

@Composable
private fun AskSubsDialog(vm: AppViewModel, eventId: String, onDone: () -> Unit) {
    var spots by remember { mutableStateOf("1") }
    var position by remember { mutableStateOf("") }
    var note by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    AlertDialog(
        onDismissRequest = onDone,
        title = { Text(tr("Ask for subs")) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(spots, { spots = it.filter(Char::isDigit) }, label = { Text(tr("Players needed")) })
                OutlinedTextField(position, { position = it }, label = { Text(tr("Position (optional)")) })
                OutlinedTextField(note, { note = it }, label = { Text(tr("Ages, experience, what to bring")) })
                Text(tr("Families nearby see it on Find a team for the next week (time, town, venue). They get the address once you accept them."), style = MaterialTheme.typography.bodySmall)
                ErrorText(error)
            }
        },
        confirmButton = { TextButton(onClick = { scope.launch { try { vm.api.call("POST", "/events/$eventId/subs", body("spots" to (spots.toIntOrNull() ?: 1), "position" to position, "note" to note)); onDone() } catch (x: Exception) { error = x.userMessage() } } }) { Text(tr("Post")) } },
        dismissButton = { TextButton(onClick = onDone) { Text(tr("Cancel")) } },
    )
}

/** Open subs for the Find a team page. */
@Composable
fun OpenSubs(vm: AppViewModel) {
    var subs by remember { mutableStateOf<List<SubRequest>>(emptyList()) }
    var offering by remember { mutableStateOf<SubRequest?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    suspend fun load() { subs = runCatching { vm.api.get<List<SubRequest>>("/subs?days=7") }.getOrDefault(emptyList()) }
    LaunchedEffect(Unit) { load() }
    if (subs.isEmpty()) return
    Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        SectionLabel(tr("Subs needed this week · {0}", subs.size))
        ErrorText(error)
        subs.forEach { r ->
            Card(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    Text(listOfNotNull(Sport.of(r.sport).label, r.ageGroup, r.gender?.let(::trv), trn(r.spots - r.filled, "1 spot", "{0} spots"), r.position).joinToString(" · ").uppercase(), style = kicker(11), color = MaterialTheme.colorScheme.secondary)
                    Text(r.teamName, fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = 18.sp)
                    Text("${dateTimeOf(r.startsAt)} · ${listOfNotNull(r.locationName, r.city).joinToString(", ")}", style = MaterialTheme.typography.bodySmall)
                    r.note?.let { Text(it, style = MaterialTheme.typography.bodyMedium) }
                    r.offers.filter { it.status != "withdrawn" }.forEach { o ->
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text("${o.playerName}: ${when (o.status) { "pending" -> tr("offered, waiting for the team"); "accepted" -> tr("subbing! It's on your schedule"); else -> tr("not needed this time") }}", style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f))
                            if (o.status == "pending") TextButton(onClick = { scope.launch { runCatching { vm.api.call("DELETE", "/subs/offers/${o.id}") }; load() } }) { Text(tr("Withdraw")) }
                        }
                    }
                    if (r.canDecide) Text(tr("Your team · review offers on the game"), style = MaterialTheme.typography.bodySmall)
                    else OutlinedButton(onClick = { offering = r }) { Text(tr("Offer to sub")) }
                }
            }
        }
    }
    offering?.let { r ->
        var chosen by remember(r.id) { mutableStateOf(setOf<String>()) }
        var message by remember(r.id) { mutableStateOf("") }
        val guardian = vm.user?.isGuardian == true
        AlertDialog(
            onDismissRequest = { offering = null },
            title = { Text(tr("Offer to sub")) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    if (guardian) vm.household?.players.orEmpty().filter { p -> r.offers.none { it.playerId == p.id && it.status != "withdrawn" } }.forEach { p ->
                        Row(Modifier.fillMaxWidth().clickable { chosen = if (p.id in chosen) chosen - p.id else chosen + p.id }, verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(p.id in chosen, null); Dot(hex(p.color)); Text("  ${p.firstName} · ${p.age}")
                        }
                    }
                    OutlinedTextField(message, { message = it }, label = { Text(tr("Note to the team (optional)")) })
                    Text(tr("The team sees your player's name and age. If they accept, the game goes on your schedule with the address."), style = MaterialTheme.typography.bodySmall)
                }
            },
            confirmButton = {
                TextButton(enabled = !guardian || chosen.isNotEmpty(), onClick = {
                    scope.launch {
                        try {
                            vm.api.call("POST", "/subs/${r.id}/offers", if (guardian) body("playerIds" to chosen.toList(), "message" to message) else body("message" to message))
                            offering = null; load()
                        } catch (x: Exception) { error = x.userMessage(); offering = null }
                    }
                }) { Text(tr("Offer")) }
            },
            dismissButton = { TextButton(onClick = { offering = null }) { Text(tr("Cancel")) } },
        )
    }
}

// ---------- Refereeing ----------

@Composable
fun RefsScreen(vm: AppViewModel, onBack: () -> Unit) {
    var data by remember { mutableStateOf<RefsMe?>(null) }
    var editing by remember { mutableStateOf(false) }
    var open by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val uri = LocalUriHandler.current
    suspend fun load() { try { data = vm.api.get("/refs/me") } catch (x: Exception) { error = x.userMessage() } }
    fun act(op: suspend () -> Unit) = scope.launch { try { op(); load() } catch (x: Exception) { error = x.userMessage() } }
    LaunchedEffect(Unit) { load() }
    Column(Modifier.fillMaxSize()) {
        BackBar(tr("Refereeing"), onBack)
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            ErrorText(error)
            val d = data ?: return@Column
            val p = d.profile
            if (p != null) {
                Text(tr("You ref {0}", p.sports.joinToString { Sport.of(it).label }), fontWeight = FontWeight.SemiBold)
                Text("${p.city ?: ""} · ${if (p.available) tr("taking new games") else tr("not taking new games")}", style = MaterialTheme.typography.bodySmall)
                OutlinedButton(onClick = { editing = true }) { Text(tr("Edit profile")) }
            } else {
                Text(tr("Turn on a ref profile and rec centers, leagues and coaches can assign you to games or ask you to ref. You'll see each game's time, place, teams and rosters here."))
                Button(onClick = { editing = true }) { Text(tr("Set up a ref profile")) }
            }
            SectionLabel(tr("Your games · {0}", d.games.size))
            d.games.forEach { g ->
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(listOfNotNull(Sport.of(g.sport).label, trv(g.role), g.orgName, if (g.status == "requested") tr("Asked") else tr("Confirmed")).joinToString(" · ").uppercase(), style = kicker(11), color = MaterialTheme.colorScheme.secondary)
                        Text(g.title, fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = 18.sp)
                        Text("${dateTimeOf(g.startsAt)} – ${timeOf(g.endsAt)}")
                        g.locationName?.let { loc -> Text(if (g.mapsUrl != null) "$loc ↗" else loc, style = MaterialTheme.typography.bodySmall, modifier = Modifier.clickable(enabled = g.mapsUrl != null) { g.mapsUrl?.let(uri::openUri) }) }
                        g.note?.let { Text("“$it” · ${g.assignedBy ?: ""}", style = MaterialTheme.typography.bodySmall) }
                        if (g.otherRefs.isNotEmpty()) Text(tr("Also reffing: ") + g.otherRefs.joinToString { "${it.name} (${it.role})" }, style = MaterialTheme.typography.bodySmall)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (g.status == "requested") {
                                Button(onClick = { act { vm.api.call("POST", "/refs/assignments/${g.assignmentId}", body("action" to "accept")) } }) { Text(tr("I'll ref it")) }
                                OutlinedButton(onClick = { act { vm.api.call("POST", "/refs/assignments/${g.assignmentId}", body("action" to "decline")) } }) { Text(tr("Can't")) }
                            } else OutlinedButton(onClick = { act { vm.api.call("POST", "/refs/assignments/${g.assignmentId}", body("action" to "decline")) } }) { Text(tr("Back out")) }
                            TextButton(onClick = { open = if (open == g.assignmentId) null else g.assignmentId }) { Text(if (open == g.assignmentId) tr("Hide rosters") else tr("Rosters")) }
                        }
                        if (open == g.assignmentId) g.teams.forEach { t ->
                            Row(verticalAlignment = Alignment.CenterVertically) { Dot(hex(t.color)); Text("  ${t.name}", fontWeight = FontWeight.Bold) }
                            Text(tr("Coach: {0}", t.coaches.joinToString()), style = MaterialTheme.typography.bodySmall)
                            t.roster.forEach { pl -> Text("${pl.jersey ?: "–"}  ${pl.firstName} ${pl.lastName}", style = MaterialTheme.typography.bodySmall) }
                        }
                    }
                }
            }
            if (d.games.isEmpty()) Text(tr("No games yet."), color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
    if (editing) RefProfileDialog(vm, data?.profile) { editing = false; scope.launch { load() } }
}

@Composable
private fun RefProfileDialog(vm: AppViewModel, profile: RefProfile?, onDone: () -> Unit) {
    var sports by remember { mutableStateOf(profile?.sports?.toSet() ?: emptySet()) }
    var city by remember { mutableStateOf(profile?.city ?: "") }
    var bio by remember { mutableStateOf(profile?.bio ?: "") }
    var available by remember { mutableStateOf(profile?.available ?: true) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    fun save(b: kotlinx.serialization.json.JsonObject) = scope.launch { try { vm.api.call("PUT", "/refs/me", b); onDone() } catch (x: Exception) { error = x.userMessage() } }
    AlertDialog(
        onDismissRequest = onDone,
        title = { Text(tr("Ref profile")) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Sport.all.forEach { s -> FilterChip(s.id in sports, { sports = if (s.id in sports) sports - s.id else sports + s.id }, label = { Text("${s.emoji} ${s.label}") }) }
                }
                OutlinedTextField(city, { city = it }, label = { Text(tr("Town or city")) })
                OutlinedTextField(bio, { bio = it }, label = { Text(tr("Certifications, experience")) })
                Row(verticalAlignment = Alignment.CenterVertically) { Text(tr("Taking new games"), Modifier.weight(1f)); Switch(available, { available = it }) }
                if (profile != null) TextButton(onClick = { save(body("enabled" to false)) }) { Text(tr("Turn off ref profile"), color = MaterialTheme.colorScheme.error) }
                ErrorText(error)
            }
        },
        confirmButton = { TextButton(onClick = { save(body("sports" to sports.toList(), "city" to city, "bio" to bio, "available" to available)) }) { Text(tr("Save")) } },
        dismissButton = { TextButton(onClick = onDone) { Text(tr("Cancel")) } },
    )
}

// ---------- Organizations, leagues, brackets ----------

@Composable
fun OrgsScreen(vm: AppViewModel, onOrg: (String) -> Unit, onBack: () -> Unit) {
    var orgs by remember { mutableStateOf<List<OrgSummary>>(emptyList()) }
    var open by remember { mutableStateOf<List<League>>(emptyList()) }
    var creating by remember { mutableStateOf(false) }
    var name by remember { mutableStateOf("") }
    var city by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    suspend fun load() { try { orgs = vm.api.get("/orgs"); open = vm.api.get("/leagues") } catch (x: Exception) { error = x.userMessage() } }
    LaunchedEffect(Unit) { load() }
    Column(Modifier.fillMaxSize()) {
        BackBar(tr("Leagues"), onBack)
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            ErrorText(error)
            Text(tr("Rec centers, leagues and schools run seasons here: divisions by age and gender, team registration, brackets or round robins, and refs."), style = MaterialTheme.typography.bodySmall)
            SectionLabel(tr("Yours"))
            orgs.forEach { o ->
                ListItem(modifier = Modifier.clickable { onOrg(o.id) }, headlineContent = { Text(o.name, fontWeight = FontWeight.SemiBold) },
                    supportingContent = { Text(listOfNotNull(o.city, trn(o.leagueCount, "1 league", "{0} leagues"), if (o.roles.isEmpty()) tr("Your team plays here") else o.roles.joinToString { trv(it) }).joinToString(" · ")) })
            }
            if (orgs.isEmpty()) Text(tr("You don't run an organization, and none of your teams are in a league yet."), style = MaterialTheme.typography.bodySmall)
            OutlinedButton(onClick = { creating = true }) { Text(tr("New organization")) }
            if (open.isNotEmpty()) {
                SectionLabel(tr("Leagues taking teams"))
                open.forEach { l ->
                    ListItem(modifier = Modifier.clickable { onOrg(l.orgId) }, overlineContent = { Text("${Sport.of(l.sport).label} · ${l.season} · ${l.orgName}") },
                        headlineContent = { Text(l.name, fontWeight = FontWeight.SemiBold) }, supportingContent = { Text(l.divisions.joinToString(" · ") { it.name }) })
                }
            }
        }
    }
    if (creating) AlertDialog(
        onDismissRequest = { creating = false },
        title = { Text(tr("New organization")) },
        text = { Column { OutlinedTextField(name, { name = it }, label = { Text(tr("Name")) }); OutlinedTextField(city, { city = it }, label = { Text(tr("Town or city")) }) } },
        confirmButton = { TextButton(enabled = name.isNotBlank(), onClick = { scope.launch { try { val o: OrgDetail = vm.api.send("POST", "/orgs", body("name" to name, "city" to city, "kind" to "rec_center")); creating = false; onOrg(o.id) } catch (x: Exception) { error = x.userMessage() } } }) { Text(tr("Create")) } },
        dismissButton = { TextButton(onClick = { creating = false }) { Text(tr("Cancel")) } },
    )
}

@Composable
fun OrgDetailScreen(vm: AppViewModel, orgId: String, onBack: () -> Unit, onVenue: (String) -> Unit = {}, onTicketEvent: (String) -> Unit = {}, onForm: (String) -> Unit = {}, onNewLeagueForm: (leagueId: String, kind: String) -> Unit = { _, _ -> }) {
    var org by remember { mutableStateOf<OrgDetail?>(null) }
    var refs by remember { mutableStateOf<List<RefProfile>>(emptyList()) }
    var error by remember { mutableStateOf<String?>(null) }
    var dialog by remember { mutableStateOf<String?>(null) }
    var target by remember { mutableStateOf<Any?>(null) }
    var reporting by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    suspend fun load() {
        try {
            val o: OrgDetail = vm.api.get("/orgs/$orgId"); org = o
            if (o.canManage || "ref_coordinator" in o.roles) refs = vm.api.get("/refs")
        } catch (x: Exception) { error = x.userMessage() }
    }
    fun act(op: suspend () -> Unit) = scope.launch { try { op(); error = null; load(); vm.refreshMe() } catch (x: Exception) { error = x.userMessage() } }
    LaunchedEffect(orgId) { load() }
    Column(Modifier.fillMaxSize()) {
        BackBar(org?.name ?: tr("Organization"), onBack) {
            if (org?.isAdmin == false) TextButton(onClick = { reporting = true }) { Text(tr("Report")) }
        }
        org?.let { o -> if (reporting) ReportDialog(vm, "org", o.id, o.name) { reporting = false } }
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            ErrorText(error)
            val o = org ?: return@Column
            Text(listOfNotNull(o.city, o.about).joinToString(" · "), style = MaterialTheme.typography.bodySmall)
            if (o.canManage) OutlinedButton(onClick = { dialog = "league" }) { Text(tr("New league")) }
            if (o.canManage) {
                SectionLabel(tr("Staff"))
                o.staff.forEach { s ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(s.name, Modifier.weight(1f))
                        Text(trv(s.role), style = MaterialTheme.typography.labelMedium)
                        if (o.isAdmin) TextButton(onClick = { act { vm.api.call("DELETE", "/orgs/${o.id}/staff?userId=${s.userId}&role=${s.role}") } }) { Text(tr("Remove")) }
                    }
                }
                if (o.isAdmin) {
                    var staffEmail by remember { mutableStateOf("") }
                    var staffRole by remember { mutableStateOf("scheduler") }
                    OutlinedTextField(staffEmail, { staffEmail = it }, Modifier.fillMaxWidth(), label = { Text(tr("Their email")) }, singleLine = true)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf("admin", "scheduler", "ref_coordinator", "ticketing", "scanner").forEach { r -> FilterChip(staffRole == r, { staffRole = r }, label = { Text(trv(r)) }) }
                    }
                    Button(onClick = { act { vm.api.call("POST", "/orgs/${o.id}/staff", body("email" to staffEmail, "role" to staffRole)); staffEmail = "" } }, enabled = staffEmail.isNotBlank()) { Text(tr("Add staff")) }
                    Text(tr("An organization always keeps at least one admin."), style = MaterialTheme.typography.bodySmall)
                }
            }
            if (o.isAdmin) {
                SectionLabel(tr("Public league page"))
                Text(tr("Schedules, brackets and standings for your website. Team names only: no players or addresses."), style = MaterialTheme.typography.bodySmall)
                val ctx = androidx.compose.ui.platform.LocalContext.current
                if (o.public && o.slug != null) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = { ctx.startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse(vm.webUrl("l/${o.slug}")))) }) { Text(tr("Open")) }
                    OutlinedButton(onClick = { ctx.startActivity(android.content.Intent.createChooser(android.content.Intent(android.content.Intent.ACTION_SEND).setType("text/plain").putExtra(android.content.Intent.EXTRA_TEXT, vm.webUrl("l/${o.slug}")), tr("Share"))) }) { Text(tr("Share")) }
                    TextButton(onClick = { act { vm.api.call("PUT", "/orgs/${o.id}/public", body("public" to false)) } }) { Text(tr("Unpublish")) }
                } else Button(onClick = { act { vm.api.call("PUT", "/orgs/${o.id}/public", body("public" to true)) } }) { Text(tr("Publish")) }
            }
            o.playerFee?.let { f -> if (o.isAdmin || f.isActive) OrgPlayerFeeSection(vm, o.id, f, o.isAdmin) { scope.launch { load() } } }
            if (o.isAdmin) PayoutsSection(vm, "org", o.id)
            if (o.venues.isNotEmpty() || o.canTicket) OrgVenues(vm, o, onVenue) { scope.launch { load() } }
            OrgTicketSales(vm, o, onTicketEvent)
            o.leagues.forEach { l ->
                SectionLabel("${Sport.of(l.sport).emoji} ${l.name} · ${l.season}")
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(if (l.registrationOpen) tr("Taking teams").uppercase() else tr("Registration closed").uppercase(), style = kicker(11), color = MaterialTheme.colorScheme.primary, modifier = Modifier.weight(1f))
                    if (l.canManage) {
                        TextButton(onClick = { act { vm.api.call("PATCH", "/leagues/${l.id}", body("registrationOpen" to !l.registrationOpen)) } }) { Text(if (l.registrationOpen) tr("Close") else tr("Open")) }
                        TextButton(onClick = { target = l; dialog = "division" }) { Text(tr("+ Division")) }
                        if (o.isAdmin && l.forms.orEmpty().none { it.kind == "waiver" }) TextButton(onClick = { onNewLeagueForm(l.id, "waiver") }) { Text(tr("+ League waiver")) }
                        if (o.isAdmin) TextButton(onClick = { onNewLeagueForm(l.id, "custom") }) { Text(tr("+ League form")) }
                    }
                }
                // Who's signed each league form; tap for the list, reminders or to delete it.
                l.forms.orEmpty().forEach { f ->
                    ListItem(modifier = Modifier.clickable { onForm(f.id) }, headlineContent = { Text(f.title) }, supportingContent = { Text(tr("{0} of {1} signed", f.done, f.total)) }, trailingContent = { Text("›") })
                }
                l.divisions.forEach { d -> DivisionCard(vm, l, d, refs, canRefs = o.canManage || "ref_coordinator" in o.roles, act = { act(it) }, onSchedule = { target = d; dialog = "schedule" }, onScore = { target = it; dialog = "score" }, onMove = { target = it; dialog = "move" }) }
            }
        }
    }
    when (dialog) {
        "league" -> FormDialog(tr("New league"), listOf(tr("League name"), tr("Season, e.g. Spring 2027")), sports = true, onDismiss = { dialog = null }) { v, sport -> act { vm.api.call("POST", "/orgs/$orgId/leagues", body("name" to v[0], "season" to v[1], "sport" to sport)); dialog = null } }
        "division" -> DivisionDialog(onDismiss = { dialog = null }) { b -> act { vm.api.call("POST", "/leagues/${(target as League).id}/divisions", b); dialog = null } }
        "schedule" -> FormDialog(tr("Make the schedule"), listOf(tr("First game (YYYY-MM-DD HH:MM)"), tr("Game length (min)"), tr("Days between rounds"), tr("Venue"), tr("Address")), defaults = listOf("", "60", "7", "", ""), onDismiss = { dialog = null }) { v, _ ->
            val first = runCatching { LocalDateTime.parse(v[0].replace(' ', 'T')).atZone(ZoneId.systemDefault()).toInstant().toString() }.getOrNull()
            if (first == null) error = tr("Use a date like 2026-12-05 10:00") else act {
                vm.api.call("POST", "/divisions/${(target as Division).id}/schedule", body("firstGameAt" to first, "timeZone" to java.util.TimeZone.getDefault().id, "gameMinutes" to (v[1].toIntOrNull() ?: 60), "daysBetweenRounds" to (v[2].toIntOrNull() ?: 7), "locationName" to v[3], "address" to v[4])); dialog = null
            }
        }
        "move" -> (target as? LeagueMatch)?.let { m ->
            val fmt = java.time.format.DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")
            val current = m.startsAt?.let { runCatching { java.time.Instant.parse(it).atZone(ZoneId.systemDefault()).format(fmt) }.getOrNull() } ?: ""
            FormDialog(tr("Move game"), listOf(tr("New time (2026-12-05 10:00)"), tr("Venue")), defaults = listOf(current, m.locationName ?: ""), onDismiss = { dialog = null }) { v, _ ->
                val at = runCatching { LocalDateTime.parse(v[0].trim().replace(' ', 'T')).atZone(ZoneId.systemDefault()).toInstant().toString() }.getOrNull()
                if (at == null) error = tr("Use a date like 2026-12-05 10:00")
                else act { vm.api.call("PATCH", "/matches/${m.id}", body("startsAt" to at, "locationName" to v[1])); dialog = null }
            }
        }
        "score" -> (target as? LeagueMatch)?.let { m ->
            FormDialog(tr("Final score"), listOf(m.label(m.home), m.label(m.away)), defaults = listOf(m.home.score?.toString() ?: "", m.away.score?.toString() ?: ""), onDismiss = { dialog = null }) { v, _ ->
                act { vm.api.call("POST", "/matches/${m.id}/score", body("homeScore" to (v[0].toIntOrNull() ?: 0), "awayScore" to (v[1].toIntOrNull() ?: 0))); dialog = null }
            }
        }
    }
}

@Composable
private fun DivisionCard(vm: AppViewModel, l: League, d: Division, refs: List<RefProfile>, canRefs: Boolean, act: (suspend () -> Unit) -> Unit, onSchedule: () -> Unit, onScore: (LeagueMatch) -> Unit, onMove: (LeagueMatch) -> Unit = {}) {
    val accepted = d.teams.filter { it.status == "accepted" }
    var refFor by remember { mutableStateOf<String?>(null) }
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(d.name, fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = 18.sp)
            Text(listOfNotNull(trv(d.gender), d.ageGroup, if (d.format == "single_elim") tr("Bracket") else tr("Round robin"), tr("{0} teams", "${accepted.size}${d.maxTeams?.let { "/$it" } ?: ""}")).joinToString(" · "), style = MaterialTheme.typography.bodySmall)
            DivisionTools(vm, l, d, act)
            d.teams.forEach { t ->
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Dot(hex(t.color))
                    Text("${t.seed?.let { "$it. " } ?: ""}${t.name}${if (d.scheduled) "  ${t.wins}–${t.losses}" else ""}", modifier = Modifier.weight(1f), fontWeight = FontWeight.SemiBold)
                    if (t.status == "pending") {
                        if (l.canManage) {
                            TextButton(onClick = { act { vm.api.call("POST", "/divisions/${d.id}/teams/${t.teamId}", body("action" to "accept")) } }) { Text(tr("Accept")) }
                            TextButton(onClick = { act { vm.api.call("POST", "/divisions/${d.id}/teams/${t.teamId}", body("action" to "decline")) } }) { Text(tr("Decline")) }
                        } else Text(tr("Waiting").uppercase(), style = kicker(11))
                    } else if (t.status == "declined") Text(tr("Declined").uppercase(), style = kicker(11))
                    t.fee?.let { f -> Text(when (f) { "paid" -> tr("Paid"); "due" -> tr("Fee due"); else -> tr("Waived") }.uppercase(), style = kicker(10), color = if (f == "due") MaterialTheme.colorScheme.secondary else MaterialTheme.colorScheme.primary) }
                    if (t.ineligible > 0) Text(tr("{0} over age", t.ineligible).uppercase(), style = kicker(10), color = MaterialTheme.colorScheme.error)
                }
            }
            if (l.registrationOpen && !d.scheduled) vm.teams.filter { it.sport == l.sport && it.access == "staff" && d.teams.none { x -> x.teamId == it.id } }.forEach { t ->
                TextButton(onClick = { act { vm.api.call("POST", "/divisions/${d.id}/teams", body("teamId" to t.id)) } }) { Text(tr("Enter {0}", t.name)) }
            }
            if (l.canManage && !d.scheduled && accepted.size >= 2) Button(onClick = onSchedule) { Text(if (d.format == "single_elim") tr("Make the bracket") else tr("Make the schedule")) }
            if (d.scheduled) Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                d.matches.map { it.round }.distinct().sorted().forEach { round ->
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        val ms = d.matches.filter { it.round == round }
                        Text(ms.first().roundName.uppercase(), style = kicker(11), color = MaterialTheme.colorScheme.secondary)
                        ms.forEach { m ->
                            Card(Modifier.width(200.dp)) {
                                Column(Modifier.padding(8.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    listOf(m.home, m.away).forEach { side ->
                                        Row(verticalAlignment = Alignment.CenterVertically) {
                                            side.color?.let { Dot(hex(it), 8.dp) }
                                            Text(" ${m.label(side)}", modifier = Modifier.weight(1f), fontWeight = if (m.winnerTeamId != null && m.winnerTeamId == side.teamId) FontWeight.Bold else FontWeight.Normal, maxLines = 1)
                                            Text(side.score?.toString() ?: "", fontWeight = FontWeight.Bold)
                                        }
                                    }
                                    if (m.bothKnown) m.startsAt?.let { Text(dateTimeOf(it), style = MaterialTheme.typography.labelSmall) }
                                    if (m.refs.isNotEmpty()) Text(tr("Refs: ") + m.refs.joinToString { it.name + if (it.status == "requested") tr(" (asked)") else "" }, style = MaterialTheme.typography.labelSmall)
                                    if (m.bothKnown && (l.canManage || canRefs)) Row {
                                        if (l.canManage) TextButton(onClick = { onScore(m) }) { Text(tr("Score")) }
                                        if (l.canManage && m.status != "final" && m.startsAt != null) TextButton(onClick = { onMove(m) }) { Text(tr("Move")) }
                                        TextButton(onClick = { refFor = if (refFor == m.id) null else m.id }) { Text(tr("Refs")) }
                                    }
                                    if (refFor == m.id) m.refs.forEach { x ->
                                        Row(verticalAlignment = Alignment.CenterVertically) {
                                            Text("${x.name} · ${if (x.status == "requested") tr("Asked") else tr("Confirmed")}", style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f))
                                            x.id?.let { aid -> TextButton(onClick = { act { vm.api.call("DELETE", "/refs/assignments/$aid") } }) { Text(tr("Remove")) } }
                                        }
                                    }
                                    if (refFor == m.id) refs.filter { l.sport in it.sports && m.refs.none { x -> x.userId == it.userId } }.forEach { r ->
                                        Row(verticalAlignment = Alignment.CenterVertically) {
                                            Text(r.name, style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f))
                                            TextButton(onClick = { act { vm.api.call("POST", "/refs/assignments", body("matchId" to m.id, "refUserId" to r.userId, "mode" to "assign")) } }) { Text(tr("Assign")) }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun FormDialog(title: String, labels: List<String>, defaults: List<String> = labels.map { "" }, sports: Boolean = false, onDismiss: () -> Unit, onSave: (List<String>, String) -> Unit) {
    var values by remember { mutableStateOf(defaults) }
    var sport by remember { mutableStateOf("soccer") }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                labels.forEachIndexed { i, label -> OutlinedTextField(values[i], { v -> values = values.toMutableList().also { it[i] = v } }, label = { Text(label) }) }
                if (sports) FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp)) { Sport.all.forEach { s -> FilterChip(sport == s.id, { sport = s.id }, label = { Text("${s.emoji} ${s.label}") }) } }
            }
        },
        confirmButton = { TextButton(onClick = { onSave(values, sport) }) { Text(tr("Save")) } },
        dismissButton = { TextButton(onClick = onDismiss) { Text(tr("Cancel")) } },
    )
}

@Composable
private fun DivisionDialog(onDismiss: () -> Unit, onSave: (kotlinx.serialization.json.JsonObject) -> Unit) {
    var name by remember { mutableStateOf("") }
    var ages by remember { mutableStateOf("") }
    var gender by remember { mutableStateOf("coed") }
    var format by remember { mutableStateOf("single_elim") }
    var max by remember { mutableStateOf("8") }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(tr("New division")) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                OutlinedTextField(name, { name = it }, label = { Text(tr("Division name, e.g. U10 Coed")) })
                OutlinedTextField(ages, { ages = it }, label = { Text(tr("Ages, e.g. U10")) })
                FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp)) { listOf("coed", "girls", "boys", "women", "men", "open").forEach { g -> FilterChip(gender == g, { gender = g }, label = { Text(trv(g)) }) } }
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    FilterChip(format == "single_elim", { format = "single_elim" }, label = { Text(tr("Bracket")) })
                    FilterChip(format == "round_robin", { format = "round_robin" }, label = { Text(tr("Round robin")) })
                }
                OutlinedTextField(max, { max = it.filter(Char::isDigit) }, label = { Text(tr("Max teams")) })
            }
        },
        confirmButton = { TextButton(enabled = name.isNotBlank(), onClick = { onSave(body("name" to name, "ageGroup" to ages, "gender" to gender, "format" to format, "maxTeams" to (max.toIntOrNull() ?: 8))) }) { Text(tr("Add")) } },
        dismissButton = { TextButton(onClick = onDismiss) { Text(tr("Cancel")) } },
    )
}


/** Organizer tools on a division: fee, age window, standings, and placing free agents. */
@Composable
private fun DivisionTools(vm: AppViewModel, l: League, d: Division, act: (suspend () -> Unit) -> Unit) {
    var editing by remember { mutableStateOf(false) }
    var agents by remember { mutableStateOf<List<com.siliwafer.somossports.data.FreeAgent>?>(null) }
    val scope = rememberCoroutineScope()
    val window = when {
        d.bornAfter != null && d.bornBefore != null -> tr("Born {0} to {1}", d.bornAfter, d.bornBefore)
        d.bornAfter != null -> tr("Born on or after {0}", d.bornAfter)
        d.bornBefore != null -> tr("Born on or before {0}", d.bornBefore)
        else -> tr("Any age")
    }
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text("${d.feeCents?.let { tr("{0} a team", com.siliwafer.somossports.data.money(it)) } ?: tr("No fee")} · $window", style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f))
        if (l.canManage) TextButton(onClick = { editing = true }) { Text(tr("Fee and ages")) }
    }
    if (d.standings.any { it.played > 0 }) d.standings.forEachIndexed { i, r ->
        Row { Text("${i + 1}. ${r.teamName}", Modifier.weight(1f), style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.SemiBold); Text("${r.w}-${r.l}-${r.t} · ${if (r.diff >= 0) "+" else ""}${r.diff} · ${r.pts} pts", style = MaterialTheme.typography.bodySmall) }
    }
    if (l.canManage && d.freeAgents > 0) {
        val list = agents
        if (list == null) OutlinedButton(onClick = { scope.launch { agents = runCatching { vm.api.get<List<com.siliwafer.somossports.data.FreeAgent>>("/divisions/${d.id}/free-agents") }.getOrDefault(emptyList()) } }) { Text("${d.freeAgents} looking for a team") }
        else list.forEach { f ->
            var menu by remember { mutableStateOf(false) }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) { Text("${f.playerName} · ${f.age}", fontWeight = FontWeight.SemiBold); Text(f.positions ?: tr("Any position"), style = MaterialTheme.typography.bodySmall) }
                if (f.status == "placed") Text(tr("On {0}", f.teamName), style = MaterialTheme.typography.bodySmall)
                else Box {
                    TextButton(onClick = { menu = true }) { Text(tr("Place")) }
                    DropdownMenu(menu, { menu = false }) {
                        d.teams.filter { it.status == "accepted" }.forEach { t ->
                            DropdownMenuItem(text = { Text(t.name) }, onClick = { menu = false; scope.launch { agents = runCatching { vm.api.send<List<com.siliwafer.somossports.data.FreeAgent>>("POST", "/free-agents/${f.id}", body("teamId" to t.teamId)) }.getOrDefault(list) } })
                        }
                    }
                }
            }
        }
    }
    if (editing) {
        var fee by remember { mutableStateOf(d.feeCents?.let { (it / 100.0).toString().removeSuffix(".0") } ?: "") }
        var after by remember { mutableStateOf(d.bornAfter ?: "") }
        var before by remember { mutableStateOf(d.bornBefore ?: "") }
        AlertDialog(
            onDismissRequest = { editing = false },
            title = { Text(d.name) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(fee, { fee = it }, label = { Text(tr("Fee per team ($), blank for free")) }, singleLine = true)
                    OutlinedTextField(after, { after = it }, label = { Text(tr("Born on or after (YYYY-MM-DD)")) }, singleLine = true)
                    OutlinedTextField(before, { before = it }, label = { Text(tr("Born on or before (YYYY-MM-DD)")) }, singleLine = true)
                    Text(tr("Teams owe the fee when you accept them. Teams with players outside the window can't enter."), style = MaterialTheme.typography.bodySmall)
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    editing = false
                    act {
                        runCatching { vm.api.call("PUT", "/divisions/${d.id}/fee", body("feeCents" to moneyCents(fee))) }
                        vm.api.call("PUT", "/divisions/${d.id}/eligibility", body("bornAfter" to after.ifBlank { null }, "bornBefore" to before.ifBlank { null }))
                    }
                }) { Text(tr("Save")) }
            },
            dismissButton = { TextButton(onClick = { editing = false }) { Text(tr("Cancel")) } },
        )
    }
}

/** An organization's per-player registration fee: admins set it and see who has paid; everyone else sees the price. */
@Composable
private fun OrgPlayerFeeSection(vm: AppViewModel, orgId: String, fee: com.siliwafer.somossports.data.OrgPlayerFee, admin: Boolean, reload: () -> Unit) {
    val scope = rememberCoroutineScope()
    var editing by remember { mutableStateOf(false) }
    var showAll by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val dateFmt = java.time.format.DateTimeFormatter.ofPattern("MMM d, yyyy", com.siliwafer.somossports.ui.L10n.locale).withZone(ZoneId.systemDefault())
    fun act(op: suspend () -> Unit) = scope.launch { try { op(); error = null; reload() } catch (x: Exception) { error = x.userMessage() } }

    SectionLabel(tr("Player registration"))
    if (fee.isActive) Text(tr("{0} a player, good through {1}. One payment covers a player on every team in your leagues.",
        com.siliwafer.somossports.data.money(fee.feeCents!!), dateFmt.format(Instant.parse(fee.until!!))), style = MaterialTheme.typography.bodySmall)
    else Text(tr("Ask each player for one registration fee that covers them on any team in your leagues until a date you choose."), style = MaterialTheme.typography.bodySmall)
    if (admin) OutlinedButton(onClick = { editing = true }) { Text(if (fee.isActive) tr("Change") else tr("Set a fee")) }
    ErrorText(error)
    val c = fee.charge
    if (admin && c != null) {
        val lines = c.lines.sortedBy { if (it.status == "due") 0 else 1 }
        val shown = if (showAll) lines else lines.filter { it.status == "due" }.take(8)
        Text(tr("{0} of {1} registered", c.totals.paidLines, c.totals.lines) + " · " + tr("{0} collected", com.siliwafer.somossports.data.money(c.totals.paidCents)),
            style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
        Card { Column(Modifier.padding(horizontal = 12.dp)) {
            shown.forEachIndexed { i, l ->
                if (i > 0) androidx.compose.material3.HorizontalDivider()
                Row(Modifier.padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(l.playerName.orEmpty(), fontWeight = FontWeight.SemiBold)
                        Text(l.payer, style = MaterialTheme.typography.bodySmall)
                    }
                    val mark = { s: String -> act { vm.api.call("PATCH", "/payments/${l.id}", body("status" to s)) } }
                    if (l.status == "due") {
                        TextButton(onClick = { mark("paid") }) { Text(tr("Paid in cash")) }
                        TextButton(onClick = { mark("waived") }) { Text(tr("Waive")) }
                    } else {
                        Text((when (l.status) { "paid" -> tr("Paid"); "refunded" -> tr("Refunded"); else -> tr("Waived") }).uppercase(), style = kicker(11), color = MaterialTheme.colorScheme.primary)
                        if (l.status == "paid" && (l.method == "card" || l.method == "test")) {
                            var sure by remember(l.id) { mutableStateOf(false) }
                            TextButton(onClick = { if (sure) act { vm.api.call("POST", "/payments/${l.id}/refund") } else sure = true }) { Text(if (sure) tr("Refund {0} to their card?", money(l.amountCents)) else tr("Refund"), color = MaterialTheme.colorScheme.error) }
                        } else if (l.status != "refunded") TextButton(onClick = { mark("due") }) { Text(tr("Undo")) }
                    }
                }
            }
        } }
        if (lines.size > shown.size || showAll) TextButton(onClick = { showAll = !showAll }) { Text(if (showAll) tr("Show only who owes") else tr("Show all {0} players", lines.size)) }
    }

    if (editing) {
        var amount by remember { mutableStateOf(fee.feeCents?.let { (it / 100.0).toString().removeSuffix(".0") } ?: "") }
        var until by remember {
            mutableStateOf(fee.until?.takeIf { fee.isActive }?.let { Instant.parse(it).atZone(ZoneId.systemDefault()).toLocalDate().toString() }
                ?: java.time.LocalDate.now().plusMonths(6).toString())
        }
        AlertDialog(
            onDismissRequest = { editing = false },
            title = { Text(tr("Player registration")) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(amount, { amount = it }, label = { Text(tr("Fee per player ($), blank for none")) }, singleLine = true)
                    OutlinedTextField(until, { until = it }, label = { Text(tr("Good through (YYYY-MM-DD)")) }, singleLine = true)
                    Text(tr("Players already registered stay covered until their date. When it passes, anyone still playing is asked again."), style = MaterialTheme.typography.bodySmall)
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    val cents = moneyCents(amount)
                    act {
                        vm.api.call("PUT", "/orgs/$orgId/player-fee", if (cents == null) body("feeCents" to null) else body("feeCents" to cents, "until" to until.trim()))
                        editing = false
                    }
                }) { Text(tr("Save")) }
            },
            dismissButton = { TextButton(onClick = { editing = false }) { Text(tr("Cancel")) } },
        )
    }
}
