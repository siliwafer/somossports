@file:OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class, androidx.compose.material3.ExperimentalMaterial3Api::class)

package com.siliwafer.somossports.ui.screens

import com.siliwafer.somossports.ui.trv

import com.siliwafer.somossports.ui.tr

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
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
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.siliwafer.somossports.data.DiscoverResponse
import com.siliwafer.somossports.data.DiscoverTeam
import com.siliwafer.somossports.data.GENDERS
import com.siliwafer.somossports.data.LEVELS
import com.siliwafer.somossports.data.LEVEL_HINTS
import com.siliwafer.somossports.data.Player
import com.siliwafer.somossports.data.Sport
import com.siliwafer.somossports.data.body
import com.siliwafer.somossports.ui.AppViewModel
import com.siliwafer.somossports.ui.Brand
import com.siliwafer.somossports.ui.Display
import com.siliwafer.somossports.ui.components.BackBar
import com.siliwafer.somossports.ui.components.Dot
import com.siliwafer.somossports.ui.components.ErrorText
import com.siliwafer.somossports.ui.components.SectionLabel
import com.siliwafer.somossports.ui.hex
import com.siliwafer.somossports.ui.kicker
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.net.URLEncoder

private fun levelLabel(id: String) = LEVELS.firstOrNull { it.first == id }?.second ?: trv(id)
private fun facts(t: DiscoverTeam) = listOfNotNull(levelLabel(t.level), t.ageGroup, t.gender?.let(::trv)).joinToString(" · ")

/** Where your family stands with a team, or null when it's simply open. */
private fun standing(t: DiscoverTeam, kids: List<Player>): Pair<String, Boolean>? {
    val on = kids.filter { it.id in t.myPlayerIds }.map { it.firstName }
    if (on.isNotEmpty()) return tr(if (on.size == 1) "{0} plays here" else "{0} play here", on.joinToString(" & ")) to true
    val asked = kids.filter { t.pending(it.id) }.map { it.firstName }
    if (asked.isNotEmpty()) return tr("Asked for {0}", asked.joinToString(" & ")) to false
    return if (!t.recruiting) tr("Full for now") to false else null
}

/** Rec and club teams coaches have listed, in any sport. */
@Composable
fun DiscoverScreen(vm: AppViewModel, onBack: () -> Unit, onOpen: (String) -> Unit) {
    var result by remember { mutableStateOf<DiscoverResponse?>(null) }
    var allSports by remember { mutableStateOf(emptyList<com.siliwafer.somossports.data.SportCount>()) }
    var query by remember { mutableStateOf("") }
    var sport by remember { mutableStateOf<String?>(null) }
    var level by remember { mutableStateOf<String?>(null) }
    var gender by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(query, sport, level, gender) {
        if (query.isNotBlank()) delay(300)
        val q = listOfNotNull(
            query.takeIf { it.isNotBlank() }?.let { "q=" + URLEncoder.encode(it.trim(), "UTF-8") },
            sport?.let { "sport=$it" }, level?.let { "level=$it" }, gender?.let { "gender=$it" },
        ).joinToString("&")
        try {
            val r = vm.api.get<DiscoverResponse>("/discover" + if (q.isEmpty()) "" else "?$q")
            result = r
            if (q.isEmpty()) allSports = r.sports
            error = null
        } catch (e: Exception) { error = e.userMessage() }
    }

    val kids = vm.household?.players.orEmpty()
    Column(Modifier.fillMaxSize()) {
        BackBar(tr("Find a team"), onBack)
        LazyColumn(Modifier.fillMaxSize()) {
            item { OpenSubs(vm) }
            item { OpenLeagues(vm) }
            item {
                Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(query, { query = it }, placeholder = { Text(tr("Team, club, town or age")) }, singleLine = true,
                        leadingIcon = { Icon(Icons.Filled.Search, null) }, shape = RoundedCornerShape(50), modifier = Modifier.fillMaxWidth())
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(sport == null, { sport = null }, label = { Text(tr("All sports")) })
                        allSports.forEach { s ->
                            FilterChip(sport == s.id, { sport = if (sport == s.id) null else s.id }, label = { Text("${Sport.of(s.id).emoji} ${s.label}") })
                        }
                    }
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        LEVELS.forEach { (id, label) -> FilterChip(level == id, { level = if (level == id) null else id }, label = { Text(label) }) }
                        FilterChip(gender == "girls", { gender = if (gender == "girls") null else "girls" }, label = { Text(tr("Girls & coed")) })
                        FilterChip(gender == "boys", { gender = if (gender == "boys") null else "boys" }, label = { Text(tr("Boys & coed")) })
                    }
                    Text(tr("Teams whose coaches chose to list them. You see each team's details, never its players."),
                        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    ErrorText(error)
                }
            }
            val teams = result?.teams
            if (teams != null) {
                item { SectionLabel("${sport?.let { Sport.of(it).label } ?: "All sports"} · ${teams.size}") }
                items(teams, key = { it.id }) { t -> DiscoverCard(t, kids) { onOpen(t.id) } }
                if (teams.isEmpty()) item { Text(tr("No teams match. Try another sport or clear the filters."), Modifier.padding(16.dp)) }
            }
        }
    }
}

@Composable
private fun DiscoverCard(t: DiscoverTeam, kids: List<Player>, onClick: () -> Unit) {
    val s = Sport.of(t.sport)
    Card(
        Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 5.dp).clickable(onClick = onClick),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow),
    ) {
        Row(Modifier.padding(14.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(Modifier.size(44.dp).background(hex(t.color).copy(alpha = 0.15f), RoundedCornerShape(10.dp)), contentAlignment = Alignment.Center) {
                Text(s.emoji, fontSize = 22.sp)
            }
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text("${s.label} · ${facts(t)}".uppercase(), style = kicker(12), color = MaterialTheme.colorScheme.secondary)
                Text(t.name, fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = 20.sp)
                val where = listOfNotNull(t.city, t.clubName).joinToString(" · ")
                if (where.isNotEmpty()) Text(where, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                t.about?.let { Text(it, maxLines = 2, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodyMedium) }
                val st = standing(t, kids)
                Text(st?.first ?: tr("Taking new players"), fontWeight = FontWeight.Bold, style = MaterialTheme.typography.labelMedium,
                    color = if (st == null || st.second) MaterialTheme.colorScheme.primary else if (st.first.startsWith(tr("Asked"))) MaterialTheme.colorScheme.secondary else MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

/** One listed team: details, your family's requests, and asking to join. */
@Composable
fun DiscoverTeamScreen(vm: AppViewModel, teamId: String, onBack: () -> Unit) {
    var team by remember { mutableStateOf<DiscoverTeam?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var chosen by remember { mutableStateOf(setOf<String>()) }
    var note by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    suspend fun load() {
        team = vm.api.get<DiscoverResponse>("/discover").teams.firstOrNull { it.id == teamId }
    }
    LaunchedEffect(teamId) { try { load() } catch (e: Exception) { error = e.userMessage() } }
    val kids = vm.household?.players.orEmpty()

    Column(Modifier.fillMaxSize()) {
        BackBar(team?.name ?: tr("Team"), onBack)
        val t = team ?: run { ErrorText(error); return@Column }
        val s = Sport.of(t.sport)
        val eligible = kids.filter { it.id !in t.myPlayerIds && !t.pending(it.id) }
        LaunchedEffect(eligible.size) { if (eligible.size == 1) chosen = setOf(eligible[0].id) }
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Box(Modifier.fillMaxWidth().background(hex(t.color), RoundedCornerShape(topStart = 12.dp, topEnd = 12.dp)).padding(3.dp))
            Text("${s.emoji}  ${s.label}".uppercase(), style = kicker(14), color = MaterialTheme.colorScheme.secondary)
            Text(t.name, fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = 28.sp, lineHeight = 30.sp)
            Text(listOfNotNull(t.city, t.clubName).joinToString(" · "), color = MaterialTheme.colorScheme.onSurfaceVariant)

            SectionLabel(tr("Joining"))
            kids.filter { it.id in t.myPlayerIds || t.pending(it.id) }.forEach { k ->
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Dot(hex(k.color)); Text(k.firstName, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                    if (k.id in t.myPlayerIds) Text(tr("On the team"), color = MaterialTheme.colorScheme.primary)
                    else {
                        Text(tr("Waiting for the coach"), color = MaterialTheme.colorScheme.secondary)
                        TextButton(onClick = { scope.launch { runCatching { vm.api.call("DELETE", "/teams/${t.id}/join?playerId=${k.id}"); load() }.onFailure { error = it.userMessage() } } }) { Text(tr("Withdraw")) }
                    }
                }
            }
            when {
                vm.user?.isGuardian != true -> Text(tr("A parent or guardian can ask for you to join from their Somos Sports account."), color = MaterialTheme.colorScheme.onSurfaceVariant)
                !t.recruiting -> Text(tr("This team isn't taking new players right now."), color = MaterialTheme.colorScheme.onSurfaceVariant)
                kids.isEmpty() -> Text(tr("Add your child on the Me tab first, then ask to join."), color = MaterialTheme.colorScheme.onSurfaceVariant)
                eligible.isNotEmpty() -> {
                    Text(tr("Who wants to join?"), fontWeight = FontWeight.SemiBold)
                    eligible.forEach { k ->
                        Row(Modifier.fillMaxWidth().clickable { chosen = if (k.id in chosen) chosen - k.id else chosen + k.id }, verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(k.id in chosen, null); Dot(hex(k.color)); Text("  ${k.firstName} · ${k.age}")
                        }
                    }
                    OutlinedTextField(note, { note = it }, label = { Text(tr("Note to the coach (optional)")) }, minLines = 2, modifier = Modifier.fillMaxWidth())
                    Button(enabled = chosen.isNotEmpty() && !busy, modifier = Modifier.fillMaxWidth(), onClick = {
                        busy = true
                        scope.launch {
                            try {
                                vm.api.call("POST", "/teams/${t.id}/join", body("playerIds" to chosen.toList(), "message" to note))
                                load(); chosen = emptySet(); note = ""
                            } catch (e: Exception) { error = e.userMessage() } finally { busy = false }
                        }
                    }) { Text(tr("Ask to join")) }
                    Text(tr("The coach sees your child's name and age and your note. If they accept, the schedule and team chat appear in Somos Sports."),
                        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            ErrorText(error)
            t.about?.let { SectionLabel(tr("About")); Text(it) }
            SectionLabel(tr("Details"))
            Fact(tr("Level"), "${levelLabel(t.level)}: ${LEVEL_HINTS[t.level] ?: ""}")
            t.ageGroup?.let { Fact(tr("Ages"), it) }
            t.gender?.let { g -> Fact(tr("Who plays"), GENDERS.firstOrNull { it.first == g }?.second ?: g) }
            Fact(tr("Season"), t.season)
            if (t.coaches.isNotEmpty()) Fact(if (t.coaches.size == 1) tr("Coach") else tr("Coaches"), t.coaches.joinToString(", "))
            Fact(tr("Team size"), if (t.rosterCount == 0) tr("New this season") else "${t.rosterCount} players")
        }
    }
}

@Composable
private fun Fact(label: String, value: String) {
    Row(Modifier.fillMaxWidth().padding(vertical = 2.dp)) {
        Text(label, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(0.35f))
        Text(value, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(0.65f))
    }
}
