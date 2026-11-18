@file:OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class, androidx.compose.material3.ExperimentalMaterial3Api::class)

package app.teamledger.android.ui.screens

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
import app.teamledger.android.data.EventDetail
import app.teamledger.android.data.EventPlayer
import app.teamledger.android.data.TeamEvent
import app.teamledger.android.data.body
import app.teamledger.android.ui.AppViewModel
import app.teamledger.android.ui.components.Dot
import app.teamledger.android.ui.components.ErrorText
import app.teamledger.android.ui.components.Pill
import app.teamledger.android.ui.dayKey
import app.teamledger.android.ui.dayOf
import app.teamledger.android.ui.hex
import app.teamledger.android.ui.rsvpColor
import app.teamledger.android.ui.rsvpLabel
import app.teamledger.android.ui.timeOf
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
fun ScheduleScreen(vm: AppViewModel, onOpen: (String) -> Unit, onNew: () -> Unit, onNotifications: () -> Unit) {
    var events by remember { mutableStateOf<List<TeamEvent>>(emptyList()) }
    var mine by remember { mutableStateOf<Set<String>>(emptySet()) }
    var filter by remember { mutableStateOf<Filter>(Filter.All) }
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
        } catch (e: Exception) { error = e.message }
    }
    LaunchedEffect(Unit) { load() }

    val shown = events.filter { e ->
        when (val f = filter) {
            Filter.All -> true
            Filter.Mine -> e.id in mine
            is Filter.Player -> e.players.any { it.id == f.id }
            is Filter.Team -> e.teamId == f.id
        }
    }
    val needsReply = events.count { !it.isCancelled && it.players.any { p -> p.canRsvp && p.rsvp == null } }

    Column(Modifier.fillMaxSize()) {
        TopAppBar(
            title = { Text(vm.household?.name?.removeSuffix(" family") ?: "Schedule", fontWeight = FontWeight.Bold) },
            actions = {
                IconButton(onClick = onNotifications) {
                    BadgedBox(badge = { if (vm.unreadNotifications > 0) Badge { Text("${vm.unreadNotifications}") } }) {
                        Icon(Icons.Filled.Notifications, "Notifications")
                    }
                }
                if (staffTeams.isNotEmpty()) IconButton(onClick = onNew) { Icon(Icons.Filled.Add, "New event") }
            },
        )
        LazyRow(contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            item { FilterChip(filter == Filter.All, { filter = Filter.All }, label = { Text("Everyone") }) }
            items(vm.household?.players.orEmpty(), key = { it.id }) { p ->
                FilterChip(filter == Filter.Player(p.id), { filter = Filter.Player(p.id) }, label = { Text(p.firstName) }, leadingIcon = { Dot(hex(p.color)) })
            }
            items(staffTeams, key = { it.id }) { t ->
                FilterChip(filter == Filter.Team(t.id), { filter = Filter.Team(t.id) }, label = { Text(t.name) }, leadingIcon = { Dot(hex(t.color)) })
            }
            item { FilterChip(filter == Filter.Mine, { filter = Filter.Mine }, label = { Text("My days") }) }
        }
        if (needsReply > 0) {
            Text("$needsReply event${if (needsReply == 1) "" else "s"} need${if (needsReply == 1) "s" else ""} an RSVP",
                color = Color(0xFFD97706), fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp))
        }
        Box(Modifier.padding(horizontal = 16.dp)) { ErrorText(error) }
        PullToRefreshBox(isRefreshing = refreshing, onRefresh = { scope.launch { refreshing = true; load(sync = true); refreshing = false } }) {
            val days = shown.groupBy { dayKey(it.startsAt) }.toSortedMap()
            LazyColumn(Modifier.fillMaxSize(), contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (events.isEmpty()) item {
                    Text(
                        if (vm.household?.players.isNullOrEmpty()) "Nothing scheduled yet. Add your kids on the Family tab, then join their teams with the coach's invite code."
                        else "Nothing scheduled yet. Join a team with an invite code on the Teams tab.",
                        color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(24.dp),
                    )
                }
                days.forEach { (_, list) ->
                    item(key = "h-" + list.first().startsAt) {
                        Text(dayOf(list.first().startsAt), style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 10.dp))
                    }
                    items(list, key = { it.id }) { e ->
                        EventCard(vm, e, onClick = { onOpen(e.id) }) { updated -> events = events.map { if (it.id == updated.id) updated else it } }
                    }
                }
            }
        }
    }
}

@Composable
fun EventCard(vm: AppViewModel, e: TeamEvent, onClick: () -> Unit, onChange: (TeamEvent) -> Unit) {
    val colors = e.players.map { hex(it.color) }.ifEmpty { listOf(hex(e.teamColor)) }
    ElevatedCard(Modifier.fillMaxWidth().clickable(onClick = onClick)) {
        Row(Modifier.height(androidx.compose.foundation.layout.IntrinsicSize.Min)) {
            Box(Modifier.width(5.dp).fillMaxHeight().background(if (colors.size > 1) Brush.verticalGradient(colors) else Brush.verticalGradient(listOf(colors[0], colors[0]))))
            Column(Modifier.width(76.dp).padding(12.dp)) {
                Text(timeOf(e.startsAt), fontWeight = FontWeight.Bold, style = MaterialTheme.typography.bodyMedium)
                e.arriveAt?.let { Text("arrive ${timeOf(it)}", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
            }
            Column(Modifier.padding(top = 12.dp, bottom = 12.dp, end = 12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(
                    e.displayTitle.removePrefix("CANCELLED: "), fontWeight = FontWeight.SemiBold,
                    textDecoration = if (e.isCancelled) TextDecoration.LineThrough else null,
                )
                Text(e.locationName ?: e.address ?: "Location TBD", style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    if (e.isCancelled) Pill("Cancelled", Color(0xFFDC2626))
                    if (e.conflicts.isNotEmpty()) Pill("⚠ Overlaps ${e.conflicts.size}", Color(0xFFD97706))
                    if (e.drivers.isNotEmpty()) Pill("🚗 ${e.drivers.joinToString()}", MaterialTheme.colorScheme.onSurfaceVariant)
                }
                e.notes?.let { Text("📝 $it", style = MaterialTheme.typography.bodySmall) }
                if (!e.isCancelled) e.players.forEach { p ->
                    RsvpControl(vm, e.id, p) { s -> onChange(e.copy(players = e.players.map { if (it.id == p.id) it.copy(rsvp = s) else it })) }
                }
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
            Text(rsvpLabel(p.rsvp) + if (p.canRsvp) " ▾" else "", color = rsvpColor(p.rsvp), style = MaterialTheme.typography.labelLarge,
                modifier = Modifier.background(rsvpColor(p.rsvp).copy(alpha = 0.1f), RoundedCornerShape(50)).padding(horizontal = 8.dp, vertical = 2.dp))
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
