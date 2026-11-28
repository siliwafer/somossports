@file:OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class, androidx.compose.material3.ExperimentalMaterial3Api::class)

package com.siliwafer.somossports.ui.screens

import com.siliwafer.somossports.ui.familyName
import com.siliwafer.somossports.ui.L10n

import com.siliwafer.somossports.ui.tr

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Badge
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ElevatedCard
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.siliwafer.somossports.data.EventDetail
import com.siliwafer.somossports.data.EventPlayer
import com.siliwafer.somossports.data.TeamEvent
import com.siliwafer.somossports.data.body
import com.siliwafer.somossports.ui.AppViewModel
import com.siliwafer.somossports.ui.components.Dot
import com.siliwafer.somossports.ui.components.ErrorText
import com.siliwafer.somossports.ui.components.Pill
import com.siliwafer.somossports.ui.dayKey
import com.siliwafer.somossports.ui.dayOf
import com.siliwafer.somossports.ui.hex
import com.siliwafer.somossports.ui.rsvpColor
import com.siliwafer.somossports.ui.rsvpLabel
import com.siliwafer.somossports.ui.timeOf
import com.siliwafer.somossports.ui.clockOf
import com.siliwafer.somossports.ui.periodOf
import com.siliwafer.somossports.ui.instant
import com.siliwafer.somossports.ui.kicker
import com.siliwafer.somossports.ui.Display
import androidx.compose.foundation.border
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.sp
import androidx.compose.ui.graphics.Color
import kotlinx.coroutines.launch
import java.time.Instant

private sealed interface Filter {
    data object All : Filter
    data object Mine : Filter
    data class Player(val id: String) : Filter
    data class Team(val id: String) : Filter
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ScheduleScreen(vm: AppViewModel, onOpen: (String) -> Unit, onNew: () -> Unit, onNotifications: () -> Unit, onSearch: () -> Unit = {}) {
    var events by remember { mutableStateOf<List<TeamEvent>>(emptyList()) }
    var mine by remember { mutableStateOf<Set<String>>(emptySet()) }
    var filter by remember { mutableStateOf<Filter>(Filter.All) }
    // Where: home, away, or travel (a trip was posted, or it's over three hours' drive from home).
    var place by remember { mutableStateOf("any") }
    var refreshing by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val staffTeams = vm.teams.filter { it.access == "staff" }

    suspend fun load(sync: Boolean = false) {
        try {
            val from = Instant.now().minusSeconds(6 * 3600)
            val to = Instant.now().plusSeconds(90L * 86400)
            events = vm.api.get("/events?scope=all&from=$from&to=$to")
            mine = vm.api.get<List<TeamEvent>>("/events?scope=mine&from=$from&to=$to").map { it.id }.toSet()
            error = null
            if (sync) { vm.refreshMe(); vm.syncCalendar() }
        } catch (e: Exception) { error = e.userMessage() }
    }
    LaunchedEffect(Unit) { load() }

    val shown = events.filter { e ->
        when (place) {
            "home" -> if (e.homeAway != "home") return@filter false
            "away" -> if (e.homeAway != "away" && !e.travel) return@filter false
            "travel" -> if (!e.travel) return@filter false
        }
        when (val f = filter) {
            Filter.All -> true
            Filter.Mine -> e.id in mine
            is Filter.Player -> e.players.any { it.id == f.id }
            is Filter.Team -> e.teamId == f.id
        }
    }
    val needsReply = events.count { !it.isCancelled && it.players.any { p -> p.canRsvp && p.rsvp == null } }

    Column(Modifier.fillMaxSize()) {
        com.siliwafer.somossports.ui.components.PageHeader(tr("Schedule"), vm.household?.name?.let { familyName(if (it.endsWith(" family")) it else "$it family") }, Modifier.padding(bottom = 10.dp)) {
            com.siliwafer.somossports.ui.components.HeaderButton("search", tr("Search the schedule"), onClick = onSearch)
            com.siliwafer.somossports.ui.components.HeaderButton("bell", tr("Notifications"), badge = vm.unreadNotifications, onClick = onNotifications)
            // Coaches and managers, and club directors and schedulers.
            if (vm.teams.any { it.canManage }) com.siliwafer.somossports.ui.components.HeaderButton("plus", tr("New event"), filled = true, onClick = onNew)
        }
        if (events.isNotEmpty()) {
            val overlaps = (shown.count { it.conflicts.isNotEmpty() } + 1) / 2
            Tally(listOf(Triple(shown.size, tr("Upcoming"), false), Triple(needsReply, tr("Needs a reply"), needsReply > 0), Triple(overlaps, if (overlaps == 1) tr("Overlap") else tr("Overlaps"), overlaps > 0)))
        }
        LazyRow(contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 16.dp, vertical = 10.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            item { Armband(tr("Everyone"), filter == Filter.All) { filter = Filter.All } }
            items(vm.household?.players.orEmpty(), key = { it.id }) { p ->
                Armband(p.firstName, filter == Filter.Player(p.id), hex(p.color)) { filter = Filter.Player(p.id) }
            }
            items(staffTeams, key = { it.id }) { t ->
                Armband(t.name, filter == Filter.Team(t.id), hex(t.color)) { filter = Filter.Team(t.id) }
            }
            item { Armband(tr("My days"), filter == Filter.Mine) { filter = Filter.Mine } }
        }
        LazyRow(contentPadding = androidx.compose.foundation.layout.PaddingValues(start = 16.dp, end = 16.dp, bottom = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            items(listOf("any" to tr("All"), "home" to tr("Home"), "away" to tr("Away"), "travel" to tr("Travel")), key = { it.first }) { (k, label) ->
                Armband(label, place == k) { place = k }
            }
        }
        if (place == "travel" && vm.roles?.homeAddress == null && events.none { it.driveMinutes != null }) {
            Text(tr("Add your home address in Settings to spot games over 3 hours away."), style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(horizontal = 16.dp))
        }
        Box(Modifier.padding(horizontal = 16.dp)) { ErrorText(error) }
        PullToRefreshBox(isRefreshing = refreshing, onRefresh = { scope.launch { refreshing = true; load(sync = true); refreshing = false } }) {
            val days = shown.groupBy { dayKey(it.startsAt) }.toSortedMap()
            LazyColumn(Modifier.fillMaxSize(), contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (events.isEmpty()) item {
                    Text(
                        if (vm.household?.players.isNullOrEmpty()) tr("Nothing scheduled yet. Add your kids on the Me tab, then join a team with the coach's invite code or find one near you.")
                        else tr("Nothing scheduled yet. On the Me tab, join a team with an invite code or find one near you."),
                        color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(24.dp),
                    )
                }
                days.forEach { (_, list) ->
                    item(key = "h-" + list.first().startsAt) { DayHeader(list.first().startsAt) }
                    items(list, key = { it.id }) { e ->
                        EventCard(vm, e, onClick = { onOpen(e.id) }) { updated -> events = events.map { if (it.id == updated.id) updated else it } }
                    }
                }
            }
        }
    }
}

/** Three-box scoreboard under the title: upcoming, needing a reply, overlaps. */
@Composable
private fun Tally(boxes: List<Triple<Int, String, Boolean>>) {
    val rule = MaterialTheme.colorScheme.outlineVariant
    Row(
        Modifier.padding(horizontal = 16.dp).fillMaxWidth().height(androidx.compose.foundation.layout.IntrinsicSize.Min)
            .border(1.dp, rule, RoundedCornerShape(16.dp)).background(MaterialTheme.colorScheme.surfaceContainerLow, RoundedCornerShape(16.dp)),
    ) {
        boxes.forEachIndexed { i, (n, label, hot) ->
            if (i > 0) Box(Modifier.width(1.dp).fillMaxHeight().background(rule))
            Column(Modifier.weight(1f).padding(horizontal = 12.dp, vertical = 9.dp)) {
                Text("$n", style = com.siliwafer.somossports.ui.heavy(32), lineHeight = 34.sp, color = if (hot) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface)
                Text(label.uppercase(), style = kicker(12), color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
            }
        }
    }
}

/** Filter chip: condensed caps, ink fill when selected. */
@Composable
private fun Armband(text: String, selected: Boolean, dot: Color? = null, onClick: () -> Unit) {
    val ink = MaterialTheme.colorScheme.onSurface
    Row(
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp),
        modifier = Modifier
            .background(if (selected) ink else MaterialTheme.colorScheme.surfaceContainerLowest, RoundedCornerShape(50))
            .border(1.5.dp, if (selected) ink else MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(50))
            .clickable(onClick = onClick).padding(horizontal = 13.dp, vertical = 7.dp),
    ) {
        dot?.let { Dot(it, 9.dp) }
        Text(text.uppercase(), style = kicker(15), color = if (selected) MaterialTheme.colorScheme.background else ink)
    }
}

/** Programme-style day divider: "SATURDAY  NOV 21 ———", with today in cone orange. */
@Composable
internal fun DayHeader(iso: String) {
    val date = instant(iso).atZone(java.time.ZoneId.systemDefault()).toLocalDate()
    val today = java.time.LocalDate.now()
    val rel = when (date) { today -> tr("Today"); today.plusDays(1) -> tr("Tomorrow"); else -> null }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 14.dp, bottom = 2.dp)) {
        Text((rel ?: date.format(java.time.format.DateTimeFormatter.ofPattern("EEEE", L10n.locale))).uppercase(), fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = 24.sp,
            color = if (date == today) MaterialTheme.colorScheme.secondary else MaterialTheme.colorScheme.onSurface)
        Text(date.format(java.time.format.DateTimeFormatter.ofPattern(if (rel != null) "EEE MMM d" else "MMM d")).uppercase(), style = kicker(16),
            color = MaterialTheme.colorScheme.onSurfaceVariant)
        Box(Modifier.weight(1f).height(1.5.dp).background(MaterialTheme.colorScheme.outline))
    }
}

/** Ticket stub: kid colours down the edge, kick-off time big, a perforation, then the details. */
@Composable
fun EventCard(vm: AppViewModel, e: TeamEvent, onClick: () -> Unit, onChange: (TeamEvent) -> Unit) {
    val colors = e.players.map { hex(it.color) }.ifEmpty { listOf(hex(e.teamColor)) }
    val line = MaterialTheme.colorScheme.outlineVariant
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    Row(
        Modifier.fillMaxWidth().height(androidx.compose.foundation.layout.IntrinsicSize.Min)
            .background(MaterialTheme.colorScheme.surfaceContainerLowest, RoundedCornerShape(6.dp))
            .border(1.dp, line, RoundedCornerShape(6.dp))
            .clip(RoundedCornerShape(6.dp))
            .clickable(onClick = onClick),
    ) {
        Column(Modifier.width(6.dp).fillMaxHeight()) { colors.forEach { Box(Modifier.weight(1f).fillMaxWidth().background(it)) } }
        Column(Modifier.width(86.dp).padding(start = 12.dp, top = 12.dp, end = 6.dp, bottom = 12.dp)) {
            Text(clockOf(e.startsAt), fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = 25.sp, lineHeight = 28.sp, maxLines = 1, softWrap = false,
                color = if (e.isCancelled) muted else MaterialTheme.colorScheme.onSurface,
                textDecoration = if (e.isCancelled) TextDecoration.LineThrough else null)
            Text(periodOf(e.startsAt).uppercase(), style = kicker(13), color = muted)
            e.arriveAt?.let { Text(tr("Arrive {0}", timeOf(it)), style = MaterialTheme.typography.labelSmall, color = muted, modifier = Modifier.padding(top = 6.dp)) }
        }
        // Perforation
        androidx.compose.foundation.Canvas(Modifier.width(2.dp).fillMaxHeight()) {
            drawLine(line, androidx.compose.ui.geometry.Offset(size.width / 2, 0f), androidx.compose.ui.geometry.Offset(size.width / 2, size.height),
                strokeWidth = size.width, pathEffect = androidx.compose.ui.graphics.PathEffect.dashPathEffect(floatArrayOf(10f, 8f)))
        }
        Column(Modifier.padding(start = 12.dp, top = 12.dp, bottom = 12.dp, end = 12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                Text((if (e.type == "game") com.siliwafer.somossports.data.Sport.of(e.sport).game else e.type).uppercase(), style = kicker(13), color = if (e.type == "game" || e.type == "tournament") MaterialTheme.colorScheme.secondary else muted)
                if (e.homeAway == "home" || e.homeAway == "away") Text(e.homeAway.uppercase(), style = kicker(12), color = muted)
                if (e.isCancelled) Pill(tr("Cancelled"), MaterialTheme.colorScheme.error)
            }
            if (e.travel || e.conflicts.isNotEmpty()) Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                if (e.travel) Pill(if (e.tripId != null) tr("✈ Trip posted") else tr("✈ Travel"), MaterialTheme.colorScheme.secondary)
                if (e.conflicts.isNotEmpty()) Pill(tr("Overlaps {0}", e.conflicts.size), com.siliwafer.somossports.ui.Maybe)
            }
            Text(
                e.displayTitle.removePrefix(tr("CANCELLED") + ": "), fontWeight = FontWeight.SemiBold,
                textDecoration = if (e.isCancelled) TextDecoration.LineThrough else null,
            )
            Text(e.locationName ?: e.address ?: tr("Location TBD"), style = MaterialTheme.typography.bodySmall,
                color = muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (e.drivers.isNotEmpty()) Text(tr("Driving: {0}", e.drivers.joinToString()), style = MaterialTheme.typography.bodySmall, color = muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
            e.notes?.let { Text(it, style = MaterialTheme.typography.bodySmall, modifier = Modifier.background(MaterialTheme.colorScheme.secondaryContainer.copy(alpha = 0.6f), RoundedCornerShape(3.dp)).padding(horizontal = 6.dp, vertical = 2.dp)) }
            if (!e.isCancelled && !e.hasStarted) e.players.forEach { p ->
                RsvpControl(vm, e.id, p) { s -> onChange(e.copy(players = e.players.map { if (it.id == p.id) it.copy(rsvp = s) else it })) }
            }
        }
    }
}

@Composable
fun RsvpControl(vm: AppViewModel, eventId: String, p: EventPlayer, onDetail: (EventDetail) -> Unit = {}, onChange: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    Box {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp),
            modifier = Modifier.clickable(enabled = p.canRsvp) { open = true }.padding(vertical = 2.dp)) {
            Dot(hex(p.color), 8.dp)
            Text(p.firstName, style = MaterialTheme.typography.labelLarge)
            val c = rsvpColor(p.rsvp)
            Text(rsvpLabel(p.rsvp).uppercase() + if (p.canRsvp) " ▾" else "", style = kicker(14),
                color = if (p.rsvp == null) c else Color.White,
                modifier = Modifier.background(if (p.rsvp == null) Color.Transparent else c, RoundedCornerShape(3.dp))
                    .border(1.2.dp, if (p.rsvp == null) c else Color.Transparent, RoundedCornerShape(3.dp)).padding(horizontal = 6.dp, vertical = 2.dp))
        }
        DropdownMenu(open, { open = false }) {
            listOf("yes", "maybe", "no").forEach { s ->
                DropdownMenuItem(text = { Text(rsvpLabel(s)) }, onClick = {
                    open = false
                    onChange(s)
                    scope.launch { runCatching { vm.api.send<EventDetail>("PUT", "/events/$eventId/rsvps/${p.id}", body("status" to s)) }.onSuccess(onDetail) }
                })
            }
        }
    }
}

@Composable
internal fun TextLink(text: String, onClick: () -> Unit) = TextButton(onClick = onClick) { Text(text) }
