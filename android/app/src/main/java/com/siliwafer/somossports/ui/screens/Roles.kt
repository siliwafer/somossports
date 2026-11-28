@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class, androidx.compose.foundation.layout.ExperimentalLayoutApi::class)

package com.siliwafer.somossports.ui.screens

import com.siliwafer.somossports.ui.trn

import com.siliwafer.somossports.ui.L10n

import com.siliwafer.somossports.ui.tr

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.siliwafer.somossports.data.MyRoles
import com.siliwafer.somossports.data.OrgGame
import com.siliwafer.somossports.data.OrgSchedule
import com.siliwafer.somossports.data.OrgToday
import com.siliwafer.somossports.data.SetupStep
import com.siliwafer.somossports.data.Sport
import com.siliwafer.somossports.data.body
import com.siliwafer.somossports.data.money
import com.siliwafer.somossports.ui.AppViewModel
import com.siliwafer.somossports.ui.Display
import com.siliwafer.somossports.ui.components.ErrorText
import com.siliwafer.somossports.ui.components.SectionLabel
import com.siliwafer.somossports.ui.kicker
import com.siliwafer.somossports.ui.timeOf
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter

private val CHOICES = listOf(
    Triple("parent", tr("I'm a parent or guardian"), tr("Schedules, RSVPs, rides and payments for my kids")),
    Triple("player", tr("I play"), tr("Rec leagues, pickup teams, subbing for teams that are short")),
    Triple("coach", tr("I coach or manage a team"), tr("Schedule, roster, dues, live scores")),
    Triple("ref", tr("I ref"), tr("See my games and answer requests from leagues")),
    Triple("organizer", tr("I run a league or rec center"), tr("Divisions, brackets, fields, refs, registration fees")),
)

/** tr("What brings you here?") for new accounts (and from Me → What you do here), then the setup checklist. */
@Composable
fun WelcomeScreen(vm: AppViewModel, onDone: (MyRoles?) -> Unit) {
    val scope = rememberCoroutineScope()
    var picked by remember { mutableStateOf(vm.roles?.picked?.toSet() ?: emptySet()) }
    var saved by remember { mutableStateOf<MyRoles?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).padding(16.dp).systemBarsPadding(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(if (saved == null) tr("What brings you here?") else tr("Where to start"), fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = 30.sp)
        ErrorText(error)
        val s = saved
        if (s == null) {
            Text(tr("Pick all that fit. Somos Sports puts what you need first, and you can change this anytime from Me."), color = MaterialTheme.colorScheme.onSurfaceVariant)
            CHOICES.forEach { (id, title, detail) ->
                val on = id in picked
                Row(
                    Modifier.fillMaxWidth().border(2.dp, if (on) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(14.dp))
                        .clickable { picked = if (on) picked - id else picked + id }.padding(14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f)) {
                        Text(title, fontWeight = FontWeight.SemiBold)
                        Text(detail, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    if (on) Icon(Icons.Default.Check, contentDescription = tr("Selected"), tint = MaterialTheme.colorScheme.primary)
                }
            }
            Spacer(Modifier.weight(1f))
            Button(onClick = {
                scope.launch {
                    try {
                        val order = CHOICES.map { it.first }.filter { it in picked }
                        saved = vm.api.send("PUT", "/me/roles", body("roles" to order))
                    } catch (e: Exception) { error = e.userMessage() }
                }
            }, enabled = picked.isNotEmpty(), modifier = Modifier.fillMaxWidth()) { Text(tr("Continue")) }
        } else {
            s.setup.forEach { SetupRow(it) }
            Text(tr("You'll find each of these under Me. The checklist stays on Today until it's done."), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(Modifier.weight(1f))
            Button(onClick = { onDone(saved) }, modifier = Modifier.fillMaxWidth()) { Text(tr("Done")) }
        }
    }
}

@Composable
fun SetupRow(step: SetupStep) {
    Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(if (step.done) "☑" else "☐", fontSize = 20.sp, color = if (step.done) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant)
        Column {
            Text(step.title, fontWeight = FontWeight.SemiBold, color = if (step.done) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface)
            Text(step.detail, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

/** Switch between your own view and organizer mode. */
@Composable
fun OrgModeMenu(vm: AppViewModel) {
    val orgs = vm.roles?.orgs.orEmpty()
    if (orgs.isEmpty()) return
    var open by remember { mutableStateOf(false) }
    Box {
        TextButton(onClick = { open = true }) { Text(orgs.firstOrNull { it.id == vm.orgMode }?.name ?: tr("Viewing as you"), maxLines = 1) }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            DropdownMenuItem(text = { Text((vm.user?.name?.substringBefore(' ') ?: tr("Me")) + tr(" (you)")) }, onClick = { vm.chooseOrgMode(""); open = false })
            orgs.forEach { o -> DropdownMenuItem(text = { Text(tr("Organizer: {0}", o.name)) }, onClick = { vm.chooseOrgMode(o.id); open = false }) }
        }
    }
}

/** Organizer mode's Today: every game on every field, and what needs the organizer. */
@Composable
fun OrgTodayScreen(vm: AppViewModel, orgId: String, onOrg: (String) -> Unit, onChat: (String) -> Unit) {
    val scope = rememberCoroutineScope()
    var t by remember { mutableStateOf<OrgToday?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    val scores = remember { mutableStateMapOf<String, Pair<String, String>>() }
    suspend fun load() {
        val start = LocalDate.now().atStartOfDay(ZoneId.systemDefault()).toInstant()
        try { t = vm.api.get("/orgs/$orgId/today?from=$start&to=${start.plusSeconds(86400)}"); error = null } catch (e: Exception) { error = e.userMessage() }
    }
    fun act(op: suspend () -> Unit) = scope.launch { try { op(); load() } catch (e: Exception) { error = e.userMessage() } }
    LaunchedEffect(orgId) { while (true) { load(); delay(30_000) } }
    Column(Modifier.fillMaxSize()) {
        TopAppBar(title = { Text(t?.org?.name ?: tr("Organizer"), fontWeight = FontWeight.Bold, maxLines = 1) }, actions = { OrgModeMenu(vm) })
        LazyColumn(Modifier.fillMaxSize()) {
            item { ErrorText(error) }
            val d = t ?: return@LazyColumn
            item {
                FlowRow(Modifier.padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Tile("${d.games.size}", tr("games today"))
                    Tile("${d.scoresToEnter.size}", tr("scores to enter"), d.scoresToEnter.isNotEmpty())
                    Tile("${d.needRefs.size}", tr("games without a ref"), d.needRefs.isNotEmpty())
                    Tile(money(d.unpaid.cents), trn(d.unpaid.count, "1 league fee unpaid", "{0} league fees unpaid"), d.unpaid.count > 0)
                }
                Row(Modifier.padding(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = { onOrg(d.org.id) }) { Text(tr("Leagues")) }
                    d.channelId?.let { c -> OutlinedButton(onClick = { onChat(c) }) { Text(tr("Coaches channel")) } }
                }
            }
            val fields = d.games.groupBy { it.locationName ?: tr("No field set") }
            item { SectionLabel(tr("Today on every field")) }
            if (fields.isEmpty()) item { Text(tr("No league games today."), Modifier.padding(16.dp), color = MaterialTheme.colorScheme.onSurfaceVariant) }
            fields.toSortedMap().forEach { (field, games) ->
                item { Text(field.uppercase(), style = kicker(12), modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp)) }
                items(games, key = { it.matchId }) { OrgGameRow(it) }
            }
            if (d.scoresToEnter.isNotEmpty()) {
                item { SectionLabel(tr("Scores to enter · {0}", d.scoresToEnter.size)) }
                items(d.scoresToEnter, key = { "s" + it.matchId }) { g ->
                    Column(Modifier.padding(horizontal = 16.dp, vertical = 6.dp)) {
                        Text(g.label, fontWeight = FontWeight.SemiBold)
                        Text(g.divisionName, style = MaterialTheme.typography.bodySmall)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                            val cur = scores[g.matchId] ?: ("" to "")
                            OutlinedTextField(cur.first, { scores[g.matchId] = it to cur.second }, Modifier.weight(1f), label = { Text(g.home?.name ?: tr("Home"), maxLines = 1) }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true)
                            OutlinedTextField(cur.second, { scores[g.matchId] = cur.first to it }, Modifier.weight(1f), label = { Text(g.away?.name ?: tr("Away"), maxLines = 1) }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true)
                            Button(onClick = {
                                val h = cur.first.toIntOrNull(); val a = cur.second.toIntOrNull()
                                if (h == null || a == null) error = tr("Enter both scores") else act { vm.api.call("POST", "/matches/${g.matchId}/score", body("homeScore" to h, "awayScore" to a)) }
                            }) { Text(tr("Save")) }
                        }
                    }
                }
            }
            if (d.needRefs.isNotEmpty()) {
                item { SectionLabel(tr("Games without a ref · {0}", d.needRefs.size)) }
                items(d.needRefs, key = { "r" + it.matchId }) { g ->
                    Column(Modifier.fillMaxWidth().clickable { onOrg(d.org.id) }.padding(horizontal = 16.dp, vertical = 8.dp)) {
                        Text(g.label, fontWeight = FontWeight.SemiBold)
                        Text("${g.startsAt?.let { dayTime(it) } ?: tr("TBD")} · ${g.locationName ?: ""}", style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
            if (d.registrations.isNotEmpty()) {
                item { SectionLabel(tr("Teams waiting to join")) }
                items(d.registrations, key = { it.divisionId + it.teamId }) { r ->
                    Row(Modifier.padding(horizontal = 16.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Column(Modifier.weight(1f)) { Text(r.teamName, fontWeight = FontWeight.SemiBold); Text("${r.leagueName} · ${r.divisionName}", style = MaterialTheme.typography.bodySmall) }
                        Button(onClick = { act { vm.api.call("POST", "/divisions/${r.divisionId}/teams/${r.teamId}", body("action" to "accept")) } }) { Text(tr("Accept")) }
                        OutlinedButton(onClick = { act { vm.api.call("POST", "/divisions/${r.divisionId}/teams/${r.teamId}", body("action" to "decline")) } }) { Text(tr("Decline")) }
                    }
                }
            }
            if (d.freeAgents.isNotEmpty()) {
                item { SectionLabel(tr("Players looking for a team")) }
                items(d.freeAgents, key = { it.id }) { f ->
                    Column(Modifier.fillMaxWidth().clickable { onOrg(d.org.id) }.padding(horizontal = 16.dp, vertical = 8.dp)) {
                        Text("${f.playerName} · ${f.age}", fontWeight = FontWeight.SemiBold)
                        Text("${f.leagueName} · ${f.divisionName} · ${f.positions ?: tr("Any position")}", style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
            item { Spacer(Modifier.height(24.dp)) }
        }
    }
}

@Composable
private fun Tile(value: String, label: String, warn: Boolean = false) {
    Card(Modifier.width(160.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)) {
        Column(Modifier.padding(12.dp)) {
            if (warn) Box(Modifier.fillMaxWidth().height(3.dp).background(MaterialTheme.colorScheme.secondary))
            Text(value, fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = 26.sp)
            Text(label, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
fun OrgGameRow(g: OrgGame) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(g.startsAt?.let { timeOf(it) } ?: tr("TBD"), fontWeight = FontWeight.Bold, modifier = Modifier.width(72.dp))
        Column(Modifier.weight(1f)) {
            Text(g.label, fontWeight = FontWeight.SemiBold)
            Text("${Sport.of(g.sport).label} · ${g.leagueName} · ${g.divisionName}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            val bits = listOfNotNull(
                g.live?.let { tr("● Live {0}–{1}{2}", it.home, it.away, it.period?.let { p -> " · $p" } ?: "") },
                if (g.status == "final") tr("Final {0}–{1}", g.homeScore ?: 0, g.awayScore ?: 0) else null,
                if (g.refs.isEmpty()) tr("No ref") else tr("Ref: {0}", g.refs.joinToString { it.name }),
            )
            Text(bits.joinToString("  ·  "), style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold,
                color = if (g.live != null) Color(0xFFE11D48) else if (g.refs.isEmpty()) MaterialTheme.colorScheme.secondary else MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

/** Organizer mode's Schedule: a day at a time, games grouped by field. */
@Composable
fun OrgScheduleScreen(vm: AppViewModel, orgId: String) {
    var weekStart by remember { mutableStateOf(LocalDate.now()) }
    var selected by remember { mutableIntStateOf(0) }
    var week by remember { mutableStateOf<OrgSchedule?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(orgId, weekStart) {
        val from = weekStart.atStartOfDay(ZoneId.systemDefault()).toInstant()
        try { week = vm.api.get("/orgs/$orgId/schedule?from=$from&to=${from.plusSeconds(7 * 86400)}"); error = null } catch (e: Exception) { error = e.userMessage() }
    }
    val days = (0 until 7).map { weekStart.plusDays(it.toLong()) }
    fun on(d: LocalDate) = week?.games.orEmpty().filter { g -> g.startsAt?.let { Instant.parse(it).atZone(ZoneId.systemDefault()).toLocalDate() == d } ?: false }
    Column(Modifier.fillMaxSize()) {
        TopAppBar(title = { Text(tr("Fields"), fontWeight = FontWeight.Bold) }, actions = { OrgModeMenu(vm) })
        Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 8.dp), horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
            TextButton(onClick = { weekStart = weekStart.minusDays(7); selected = 0 }) { Text("‹") }
            days.forEachIndexed { i, d ->
                val sel = i == selected
                Column(
                    Modifier.background(if (sel) MaterialTheme.colorScheme.primary else Color.Transparent, RoundedCornerShape(8.dp)).clickable { selected = i }.padding(horizontal = 10.dp, vertical = 6.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    val c = if (sel) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface
                    Text(d.format(DateTimeFormatter.ofPattern("EEE", L10n.locale)), color = c, fontSize = 12.sp)
                    Text("${d.dayOfMonth}", color = c, fontWeight = FontWeight.Bold)
                    Text(on(d).size.takeIf { it > 0 }?.toString() ?: " ", color = if (sel) c else MaterialTheme.colorScheme.secondary, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                }
            }
            TextButton(onClick = { weekStart = weekStart.plusDays(7); selected = 0 }) { Text("›") }
        }
        ErrorText(error)
        val games = on(days[selected])
        LazyColumn(Modifier.fillMaxSize()) {
            if (games.isEmpty()) item { Text(tr("No games on {0}.", days[selected].format(DateTimeFormatter.ofPattern("EEEE, MMMM d", L10n.locale))), Modifier.padding(16.dp), color = MaterialTheme.colorScheme.onSurfaceVariant) }
            games.groupBy { it.locationName ?: tr("No field set") }.toSortedMap().forEach { (field, gs) ->
                item { SectionLabel(field) }
                items(gs.sortedBy { it.startsAt }, key = { it.matchId }) { OrgGameRow(it) }
            }
        }
    }
}

fun dayTime(iso: String): String = DateTimeFormatter.ofPattern("EEE MMM d, h:mm a", L10n.locale).withZone(ZoneId.systemDefault()).format(Instant.parse(iso))
