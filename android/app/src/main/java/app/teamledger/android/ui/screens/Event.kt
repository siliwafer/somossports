@file:OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class, androidx.compose.material3.ExperimentalMaterial3Api::class)

package app.teamledger.android.ui.screens

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.clickable
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import app.teamledger.android.data.EventDetail
import app.teamledger.android.data.Ride
import app.teamledger.android.data.body
import app.teamledger.android.ui.AppViewModel
import app.teamledger.android.ui.components.BackBar
import app.teamledger.android.ui.components.Dot
import app.teamledger.android.ui.components.ErrorText
import app.teamledger.android.ui.components.Labeled
import app.teamledger.android.ui.components.SectionLabel
import app.teamledger.android.ui.dateTimeOf
import app.teamledger.android.ui.hex
import app.teamledger.android.ui.rsvpColor
import app.teamledger.android.ui.rsvpLabel
import app.teamledger.android.ui.timeOf
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter

@Composable
fun EventDetailScreen(vm: AppViewModel, eventId: String, onBack: () -> Unit, onEdit: (String) -> Unit, onVideo: (String) -> Unit = {}, onTrip: (String, String?) -> Unit = { _, _ -> }) {
    var event by remember { mutableStateOf<EventDetail?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var attendance by remember { mutableStateOf(false) }
    var cancelDialog by remember { mutableStateOf<Boolean?>(null) } // true = weather
    var rideDialog by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current

    fun act(op: suspend () -> EventDetail?) = scope.launch {
        try {
            event = op() ?: vm.api.get("/events/$eventId")
            error = null
        } catch (e: Exception) { error = e.message }
    }
    LaunchedEffect(eventId) { act { null } }

    Column(Modifier.fillMaxSize()) {
        BackBar(event?.teamName ?: "Event", onBack) {
            if (event?.canManage == true) IconButton(onClick = { onEdit(eventId) }) { Icon(Icons.Filled.Edit, "Edit") }
        }
        val e = event ?: run { ErrorText(error); return@Column }
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(e.displayTitle.removePrefix("CANCELLED: "), style = MaterialTheme.typography.headlineMedium,
                textDecoration = if (e.isCancelled) TextDecoration.LineThrough else null)
            if (e.isCancelled) Text("Cancelled" + (e.cancelReason?.let { " · $it" } ?: ""), color = Color(0xFFDC2626), fontWeight = FontWeight.SemiBold)
            Labeled("When", "${dateTimeOf(e.startsAt)} – ${timeOf(e.endsAt)}")
            e.arriveAt?.let { Labeled("Arrive by", timeOf(it)) }
            if (e.locationName != null || e.address != null) {
                Column(Modifier.clickable(enabled = e.address != null) {
                    ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=" + Uri.encode(e.address ?: e.locationName))))
                }) {
                    Labeled("Where", e.locationName ?: "")
                    e.address?.let { Text("$it  ›  Open in Maps", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary) }
                }
            }
            e.notes?.let { Text(it, modifier = Modifier.background(MaterialTheme.colorScheme.secondaryContainer.copy(alpha = 0.6f), androidx.compose.foundation.shape.RoundedCornerShape(3.dp)).padding(horizontal = 8.dp, vertical = 4.dp)) }
            e.conflicts.forEach { Text("Overlaps with ${it.displayTitle}", color = app.teamledger.android.ui.Maybe) }
            ErrorText(error)

            if (e.canManage) FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (e.isCancelled) OutlinedButton(onClick = { act { vm.api.send("POST", "/events/$eventId/restore") } }) { Text("Restore") }
                else {
                    OutlinedButton(onClick = { cancelDialog = false }) { Text("Cancel event") }
                    OutlinedButton(onClick = { cancelDialog = true }) { Text("Weather") }
                }
                OutlinedButton(onClick = { attendance = !attendance }) { Text(if (attendance) "Done" else "Attendance") }
            }

            if (e.type == "game" || e.type == "tournament") GameScore(vm, e.id)
            EventTravel(vm, e) { tripId -> onTrip(e.teamId, tripId) }
            EventExtras(vm, e) { onVideo(e.id) }

            if (e.players.isNotEmpty() && !e.isCancelled) {
                SectionLabel("Your RSVP")
                e.players.forEach { p ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Dot(hex(p.color)); Text("  ${p.firstName}", fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                        if (p.canRsvp) {
                            val opts = listOf("yes", "maybe", "no")
                            SingleChoiceSegmentedButtonRow {
                                opts.forEachIndexed { i, s ->
                                    SegmentedButton(
                                        selected = p.rsvp == s,
                                        onClick = { act { vm.api.send("PUT", "/events/$eventId/rsvps/${p.id}", body("status" to s)) } },
                                        shape = SegmentedButtonDefaults.itemShape(i, opts.size),
                                    ) { Text(rsvpLabel(s)) }
                                }
                            }
                        } else Text(rsvpLabel(p.rsvp), color = rsvpColor(p.rsvp))
                    }
                }
            }

            SectionLabel("Who's coming · ${e.counts.yes} going · ${e.counts.maybe} maybe · ${e.counts.no} out")
            Card { Column(Modifier.padding(horizontal = 12.dp)) {
                e.rsvps.forEachIndexed { i, r ->
                    if (i > 0) HorizontalDivider()
                    Row(Modifier.padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text("${r.firstName} ${r.lastName}", modifier = Modifier.weight(1f))
                        if (attendance) {
                            val mark = { present: Boolean -> act { vm.api.send("PUT", "/events/$eventId/attendance", body("marks" to listOf(mapOf("playerId" to r.playerId, "present" to present)))) } }
                            TextButton(onClick = { mark(true) }) { Text(if (r.present == true) "Present ✓" else "Present") }
                            TextButton(onClick = { mark(false) }) { Text(if (r.present == false) "✗ Absent" else "Absent") }
                        } else {
                            r.present?.let { Text(if (it) "Attended  " else "Absent  ", color = if (it) Color(0xFF16A34A) else Color(0xFFDC2626)) }
                            Text(if (r.status == null) "—" else rsvpLabel(r.status), color = rsvpColor(r.status))
                        }
                    }
                }
            } }

            SectionLabel("Rides")
            e.rides.forEach { RideCard(vm, it, e) { updated -> event = updated } }
            if (e.rides.isEmpty()) Text("No one has offered a ride yet.", color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (e.canDrive && !e.isCancelled && e.rides.none { it.isMine }) Button(onClick = { rideDialog = true }) { Text("🚗 I can drive") }
            Spacer(Modifier.padding(24.dp))
        }

        cancelDialog?.let { weather ->
            var reason by remember { mutableStateOf("") }
            AlertDialog(
                onDismissRequest = { cancelDialog = null },
                title = { Text(if (weather) "Weather cancellation" else "Cancel event") },
                text = { OutlinedTextField(reason, { reason = it }, label = { Text("Note for families (optional)") }) },
                confirmButton = { TextButton(onClick = {
                    cancelDialog = null
                    act { vm.api.send("POST", "/events/$eventId/cancel", body("reason" to reason, "weather" to weather)) }
                }) { Text("Notify families") } },
                dismissButton = { TextButton(onClick = { cancelDialog = null }) { Text("Back") } },
            )
        }
        if (rideDialog) {
            var seats by remember { mutableStateOf("3") }
            var direction by remember { mutableStateOf("both") }
            var note by remember { mutableStateOf("") }
            AlertDialog(
                onDismissRequest = { rideDialog = false },
                title = { Text("Offer a ride") },
                text = {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        val dirs = listOf("both" to "There & back", "to" to "There", "from" to "Home")
                        SingleChoiceSegmentedButtonRow {
                            dirs.forEachIndexed { i, (k, label) ->
                                SegmentedButton(direction == k, { direction = k }, SegmentedButtonDefaults.itemShape(i, dirs.size)) { Text(label) }
                            }
                        }
                        OutlinedTextField(seats, { seats = it.filter(Char::isDigit) }, label = { Text("Free seats") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number))
                        OutlinedTextField(note, { note = it }, label = { Text("Note") })
                    }
                },
                confirmButton = { TextButton(onClick = {
                    rideDialog = false
                    act { vm.api.send("POST", "/events/$eventId/rides", body("direction" to direction, "seats" to (seats.toIntOrNull() ?: 1), "note" to note)) }
                }) { Text("Offer") } },
                dismissButton = { TextButton(onClick = { rideDialog = false }) { Text("Cancel") } },
            )
        }
    }
}

@Composable
private fun RideCard(vm: AppViewModel, ride: Ride, e: EventDetail, onUpdate: (EventDetail) -> Unit) {
    val scope = rememberCoroutineScope()
    fun go(op: suspend () -> EventDetail) = scope.launch { runCatching { op() }.onSuccess(onUpdate) }
    val dir = when (ride.direction) { "to" -> "There"; "from" -> "Home"; else -> "There & back" }
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(ride.driverName, fontWeight = FontWeight.Bold)
                Text(" · $dir · ${ride.seatsLeft} of ${ride.seats} free", style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f))
                if (ride.isMine) TextButton(onClick = { go { vm.api.send("DELETE", "/rides/${ride.id}") } }) { Text("Can't drive") }
            }
            ride.note?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                ride.passengers.forEach { AssistChip(onClick = {}, label = { Text(it.firstName) }) }
                if (!ride.isMine && ride.seatsLeft > 0) {
                    e.players.filter { p -> p.canRsvp && ride.passengers.none { it.playerId == p.id } }.forEach { p ->
                        AssistChip(onClick = { go { vm.api.send("POST", "/rides/${ride.id}/passengers", body("playerId" to p.id)) } },
                            label = { Text("+ Seat for ${p.firstName}") })
                    }
                }
            }
        }
    }
}

/** Create (eventId == null) or edit an event. Coaches, managers and club schedulers only. */
@Composable
fun EventFormScreen(vm: AppViewModel, eventId: String?, onBack: () -> Unit) {
    val teams = vm.teams.filter { it.canManage }
    var teamId by remember { mutableStateOf(teams.firstOrNull()?.id ?: "") }
    var type by remember { mutableStateOf("practice") }
    var title by remember { mutableStateOf("") }
    var opponent by remember { mutableStateOf("") }
    var homeAway by remember { mutableStateOf("home") }
    val fmt = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")
    var start by remember { mutableStateOf(LocalDateTime.now().plusDays(1).withHour(17).withMinute(0).format(fmt)) }
    var duration by remember { mutableStateOf("90") }
    var arrive by remember { mutableStateOf("15") }
    var location by remember { mutableStateOf("") }
    var address by remember { mutableStateOf("") }
    var notes by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    LaunchedEffect(eventId) {
        if (eventId == null) return@LaunchedEffect
        runCatching { vm.api.get<EventDetail>("/events/$eventId") }.onSuccess { e ->
            teamId = e.teamId; type = e.type; title = e.title.orEmpty(); opponent = e.opponent.orEmpty(); homeAway = e.homeAway ?: "home"
            val s = Instant.parse(e.startsAt)
            start = LocalDateTime.ofInstant(s, ZoneId.systemDefault()).format(fmt)
            duration = ((Instant.parse(e.endsAt).epochSecond - s.epochSecond) / 60).toString()
            arrive = e.arriveAt?.let { ((s.epochSecond - Instant.parse(it).epochSecond) / 60).toString() } ?: "0"
            location = e.locationName.orEmpty(); address = e.address.orEmpty(); notes = e.notes.orEmpty()
        }
    }

    Column(Modifier.fillMaxSize()) {
        BackBar(if (eventId == null) "New event" else "Edit event", onBack)
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (eventId == null) {
                Text("Team", style = MaterialTheme.typography.labelLarge)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    teams.forEach { t -> androidx.compose.material3.FilterChip(teamId == t.id, { teamId = t.id }, label = { Text(t.name) }) }
                }
            }
            val types = listOf("game", "practice", "tournament", "expo", "event")
            // The chosen team's sport, so a swim team schedules a "Meet" rather than a "Game".
            val teamSport = vm.teams.firstOrNull { it.id == teamId }?.sport.orEmpty()
            SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
                types.forEachIndexed { i, t ->
                    SegmentedButton(type == t, { type = t }, SegmentedButtonDefaults.itemShape(i, types.size)) { Text(if (t == "game") app.teamledger.android.data.Sport.of(teamSport).game else t.replaceFirstChar(Char::uppercase)) }
                }
            }
            if (type == "game") {
                OutlinedTextField(opponent, { opponent = it }, label = { Text(if (app.teamledger.android.data.Sport.of(teamSport).solo) "Opponent or meet name (optional)" else "Opponent") }, modifier = Modifier.fillMaxWidth())
                val ha = listOf("home", "away", "neutral")
                SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
                    ha.forEachIndexed { i, h -> SegmentedButton(homeAway == h, { homeAway = h }, SegmentedButtonDefaults.itemShape(i, ha.size)) { Text(h.replaceFirstChar(Char::uppercase)) } }
                }
            } else {
                OutlinedTextField(title, { title = it }, label = { Text(if (type == "expo") "Title, e.g. College ID Showcase" else "Title") }, modifier = Modifier.fillMaxWidth())
                if (type == "tournament") {
                    val ha = listOf("home", "away", "neutral")
                    SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
                        ha.forEachIndexed { i, h -> SegmentedButton(homeAway == h, { homeAway = h }, SegmentedButtonDefaults.itemShape(i, ha.size)) { Text(h.replaceFirstChar(Char::uppercase)) } }
                    }
                }
                if (type == "expo" || type == "practice") Text("On the schedule only: never in standings or brackets. Add the scouts coming once it's saved.",
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            OutlinedTextField(start, { start = it }, label = { Text("Starts (YYYY-MM-DD HH:MM)") }, modifier = Modifier.fillMaxWidth())
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(duration, { duration = it.filter(Char::isDigit) }, label = { Text("Length (min)") }, modifier = Modifier.weight(1f),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number))
                OutlinedTextField(arrive, { arrive = it.filter(Char::isDigit) }, label = { Text("Arrive early (min)") }, modifier = Modifier.weight(1f),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number))
            }
            OutlinedTextField(location, { location = it }, label = { Text("Field or venue") }, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(address, { address = it }, label = { Text("Address") }, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(notes, { notes = it }, label = { Text("Notes for families") }, modifier = Modifier.fillMaxWidth())
            ErrorText(error)
            Button(modifier = Modifier.fillMaxWidth(), enabled = teamId.isNotEmpty(), onClick = {
                scope.launch {
                    try {
                        val s = LocalDateTime.parse(start.trim(), fmt).atZone(ZoneId.systemDefault()).toInstant()
                        val mins = (duration.toLongOrNull() ?: 90)
                        val early = (arrive.toLongOrNull() ?: 0)
                        val payload = body(
                            "type" to type,
                            "title" to if (type == "game") null else title,
                            "opponent" to if (type == "game") opponent else null,
                            "homeAway" to if (type == "game" || type == "tournament") homeAway else null,
                            "startsAt" to s.toString(),
                            "endsAt" to s.plusSeconds(mins * 60).toString(),
                            "arriveAt" to if (early > 0) s.minusSeconds(early * 60).toString() else null,
                            "locationName" to location, "address" to address, "notes" to notes,
                        )
                        if (eventId == null) vm.api.call("POST", "/teams/$teamId/events", payload)
                        else vm.api.call("PATCH", "/events/$eventId", payload)
                        onBack()
                    } catch (e: java.time.format.DateTimeParseException) {
                        error = "Start must look like 2026-11-21 09:00"
                    } catch (e: Exception) { error = e.message }
                }
            }) { Text(if (eventId == null) "Add to schedule" else "Save changes") }
            Text(if (eventId == null) "Families get a notification." else "Families are told what changed.",
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}
