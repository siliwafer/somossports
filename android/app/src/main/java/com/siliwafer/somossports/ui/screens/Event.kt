@file:OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class, androidx.compose.material3.ExperimentalMaterial3Api::class)

package com.siliwafer.somossports.ui.screens

import com.siliwafer.somossports.ui.trv

import com.siliwafer.somossports.ui.tr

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
import androidx.compose.material.icons.filled.Share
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
import com.siliwafer.somossports.data.EventDetail
import com.siliwafer.somossports.data.Ride
import com.siliwafer.somossports.data.body
import com.siliwafer.somossports.ui.AppViewModel
import com.siliwafer.somossports.ui.components.BackBar
import com.siliwafer.somossports.ui.components.Dot
import com.siliwafer.somossports.ui.components.ErrorText
import com.siliwafer.somossports.ui.components.Labeled
import com.siliwafer.somossports.ui.components.SectionLabel
import com.siliwafer.somossports.ui.dateTimeOf
import com.siliwafer.somossports.ui.hex
import com.siliwafer.somossports.ui.rsvpColor
import com.siliwafer.somossports.ui.rsvpLabel
import com.siliwafer.somossports.ui.timeOf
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
        } catch (e: Exception) { error = e.userMessage() }
    }
    LaunchedEffect(eventId) { act { null } }

    Column(Modifier.fillMaxSize()) {
        BackBar(event?.teamName ?: tr("Event"), onBack) {
            event?.let { ev ->
                IconButton(onClick = {
                    val send = Intent(Intent.ACTION_SEND).setType("text/plain")
                        .putExtra(Intent.EXTRA_SUBJECT, ev.displayTitle)
                        .putExtra(Intent.EXTRA_TEXT, eventShareText(ev))
                    ctx.startActivity(Intent.createChooser(send, tr("Share details")))
                }) { Icon(Icons.Filled.Share, tr("Share details")) }
            }
            if (event?.canManage == true) IconButton(onClick = { onEdit(eventId) }) { Icon(Icons.Filled.Edit, tr("Edit")) }
        }
        val e = event ?: run { ErrorText(error); return@Column }
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(e.displayTitle.removePrefix(tr("CANCELLED") + ": "), style = MaterialTheme.typography.headlineMedium,
                textDecoration = if (e.isCancelled) TextDecoration.LineThrough else null)
            if (e.isCancelled) Text(tr("Cancelled") + (e.cancelReason?.let { " · $it" } ?: ""), color = Color(0xFFDC2626), fontWeight = FontWeight.SemiBold)
            Labeled(tr("When"), "${dateTimeOf(e.startsAt)} – ${timeOf(e.endsAt)}")
            e.arriveAt?.let { Labeled(tr("Arrive by"), timeOf(it)) }
            if (e.locationName != null || e.address != null) {
                Column(Modifier.clickable(enabled = e.address != null) {
                    ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=" + Uri.encode(e.address ?: e.locationName))))
                }) {
                    Labeled(tr("Where"), e.locationName ?: "")
                    e.address?.let { Text("$it  ›  " + tr("Open in Maps"), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary) }
                }
            }
            e.notes?.let { Text(it, modifier = Modifier.background(MaterialTheme.colorScheme.secondaryContainer.copy(alpha = 0.6f), androidx.compose.foundation.shape.RoundedCornerShape(3.dp)).padding(horizontal = 8.dp, vertical = 4.dp)) }
            e.conflicts.forEach { Text(tr("Overlaps with {0}", it.displayTitle), color = com.siliwafer.somossports.ui.Maybe) }
            ErrorText(error)

            if (e.canManage) FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (e.isCancelled) OutlinedButton(onClick = { act { vm.api.send("POST", "/events/$eventId/restore") } }) { Text(tr("Restore")) }
                else {
                    // A league game is moved or called off by the league, except for weather.
                    if (e.matchId == null) OutlinedButton(onClick = { cancelDialog = false }) { Text(tr("Cancel event")) }
                    OutlinedButton(onClick = { cancelDialog = true }) { Text(tr("Weather")) }
                }
                OutlinedButton(onClick = { attendance = !attendance }) { Text(if (attendance) tr("Done") else tr("Attendance")) }
            }

            if (e.type == "game" || e.type == "tournament") GameScore(vm, e.id)
            EventTravel(vm, e) { tripId -> onTrip(e.teamId, tripId) }
            EventExtras(vm, e) { onVideo(e.id) }

            if (e.players.isNotEmpty() && !e.isCancelled && !e.hasStarted) {
                SectionLabel(tr("Your RSVP"))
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

            SectionLabel(tr("Who's coming · {0} going · {1} maybe · {2} out", e.counts.yes, e.counts.maybe, e.counts.no))
            Card { Column(Modifier.padding(horizontal = 12.dp)) {
                e.rsvps.forEachIndexed { i, r ->
                    if (i > 0) HorizontalDivider()
                    Row(Modifier.padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text("${r.firstName} ${r.lastName}", modifier = Modifier.weight(1f))
                        if (attendance) {
                            val mark = { present: Boolean -> act { vm.api.send("PUT", "/events/$eventId/attendance", body("marks" to listOf(mapOf("playerId" to r.playerId, "present" to present)))) } }
                            TextButton(onClick = { mark(true) }) { Text(if (r.present == true) tr("Present ✓") else tr("Present")) }
                            TextButton(onClick = { mark(false) }) { Text(if (r.present == false) "✗ " + tr("Absent") else tr("Absent")) }
                        } else {
                            r.present?.let { Text(if (it) tr("Attended  ") else tr("Absent  "), color = if (it) Color(0xFF16A34A) else Color(0xFFDC2626)) }
                            Text(if (r.status == null) "—" else rsvpLabel(r.status), color = rsvpColor(r.status))
                        }
                    }
                }
            } }

            SectionLabel(tr("Rides"))
            e.rides.forEach { RideCard(vm, it, e) { updated -> event = updated } }
            if (e.rides.isEmpty()) Text(tr("No one has offered a ride yet."), color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (e.canDrive && !e.isCancelled && e.rides.none { it.isMine }) Button(onClick = { rideDialog = true }) { Text("🚗 " + tr("I can drive")) }
            Spacer(Modifier.padding(24.dp))
        }

        cancelDialog?.let { weather ->
            var reason by remember { mutableStateOf("") }
            AlertDialog(
                onDismissRequest = { cancelDialog = null },
                title = { Text(if (weather) tr("Weather cancellation") else tr("Cancel event")) },
                text = { OutlinedTextField(reason, { reason = it }, label = { Text(tr("Note for families (optional)")) }) },
                confirmButton = { TextButton(onClick = {
                    cancelDialog = null
                    act { vm.api.send("POST", "/events/$eventId/cancel", body("reason" to reason, "weather" to weather)) }
                }) { Text(tr("Notify families")) } },
                dismissButton = { TextButton(onClick = { cancelDialog = null }) { Text(tr("Back")) } },
            )
        }
        if (rideDialog) {
            var seats by remember { mutableStateOf("3") }
            var direction by remember { mutableStateOf("both") }
            var note by remember { mutableStateOf("") }
            AlertDialog(
                onDismissRequest = { rideDialog = false },
                title = { Text(tr("Offer a ride")) },
                text = {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        val dirs = listOf("both" to tr("There & back"), "to" to tr("There"), "from" to tr("Home"))
                        SingleChoiceSegmentedButtonRow {
                            dirs.forEachIndexed { i, (k, label) ->
                                SegmentedButton(direction == k, { direction = k }, SegmentedButtonDefaults.itemShape(i, dirs.size)) { Text(label) }
                            }
                        }
                        OutlinedTextField(seats, { seats = it.filter(Char::isDigit) }, label = { Text(tr("Free seats")) },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number))
                        OutlinedTextField(note, { note = it }, label = { Text(tr("Note")) })
                    }
                },
                confirmButton = { TextButton(onClick = {
                    rideDialog = false
                    act { vm.api.send("POST", "/events/$eventId/rides", body("direction" to direction, "seats" to (seats.toIntOrNull() ?: 1), "note" to note)) }
                }) { Text(tr("Offer")) } },
                dismissButton = { TextButton(onClick = { rideDialog = false }) { Text(tr("Cancel")) } },
            )
        }
    }
}

@Composable
private fun RideCard(vm: AppViewModel, ride: Ride, e: EventDetail, onUpdate: (EventDetail) -> Unit) {
    val scope = rememberCoroutineScope()
    fun go(op: suspend () -> EventDetail) = scope.launch { runCatching { op() }.onSuccess(onUpdate) }
    val dir = when (ride.direction) { "to" -> tr("There"); "from" -> tr("Home"); else -> tr("There & back") }
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(ride.driverName, fontWeight = FontWeight.Bold)
                Text(" · $dir · " + tr("{0} of {1} free", ride.seatsLeft, ride.seats), style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f))
                if (ride.isMine) TextButton(onClick = { go { vm.api.send("DELETE", "/rides/${ride.id}") } }) { Text(tr("Can't drive")) }
            }
            ride.note?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                ride.passengers.forEach { AssistChip(onClick = {}, label = { Text(it.firstName) }) }
                if (!ride.isMine && ride.seatsLeft > 0) {
                    e.players.filter { p -> p.canRsvp && ride.passengers.none { it.playerId == p.id } }.forEach { p ->
                        AssistChip(onClick = { go { vm.api.send("POST", "/rides/${ride.id}/passengers", body("playerId" to p.id)) } },
                            label = { Text(tr("+ Seat for {0}", p.firstName)) })
                    }
                }
            }
        }
    }
}

/** Create (eventId == null) or edit an event. Coaches, managers and club schedulers only. */
@Composable
fun EventFormScreen(vm: AppViewModel, eventId: String?, onBack: () -> Unit, presetTeam: String? = null) {
    val teams = vm.teams.filter { it.canManage }
    var teamId by remember { mutableStateOf(presetTeam?.takeIf { p -> teams.any { it.id == p } } ?: teams.firstOrNull()?.id ?: "") }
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
        BackBar(if (eventId == null) tr("New event") else tr("Edit event"), onBack)
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (eventId == null) {
                Text(tr("Team"), style = MaterialTheme.typography.labelLarge)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    teams.forEach { t -> androidx.compose.material3.FilterChip(teamId == t.id, { teamId = t.id }, label = { Text(t.name) }) }
                }
            }
            val types = listOf("game", "practice", "tournament", "expo", "event")
            // The chosen team's sport, so a swim team schedules a "Meet" rather than a "Game".
            val teamSport = vm.teams.firstOrNull { it.id == teamId }?.sport.orEmpty()
            SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
                types.forEachIndexed { i, t ->
                    SegmentedButton(type == t, { type = t }, SegmentedButtonDefaults.itemShape(i, types.size)) { Text(if (t == "game") com.siliwafer.somossports.data.Sport.of(teamSport).game else trv(t)) }
                }
            }
            if (type == "game") {
                OutlinedTextField(opponent, { opponent = it }, label = { Text(if (com.siliwafer.somossports.data.Sport.of(teamSport).solo) tr("Opponent or meet name (optional)") else tr("Opponent")) }, modifier = Modifier.fillMaxWidth())
                val ha = listOf("home", "away", "neutral")
                SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
                    ha.forEachIndexed { i, h -> SegmentedButton(homeAway == h, { homeAway = h }, SegmentedButtonDefaults.itemShape(i, ha.size)) { Text(trv(h)) } }
                }
            } else {
                OutlinedTextField(title, { title = it }, label = { Text(if (type == "expo") tr("Title, e.g. College ID Showcase") else tr("Title")) }, modifier = Modifier.fillMaxWidth())
                if (type == "tournament") {
                    val ha = listOf("home", "away", "neutral")
                    SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
                        ha.forEachIndexed { i, h -> SegmentedButton(homeAway == h, { homeAway = h }, SegmentedButtonDefaults.itemShape(i, ha.size)) { Text(trv(h)) } }
                    }
                }
                if (type == "expo" || type == "practice") Text(tr("On the schedule only: never in standings or brackets. Add the scouts coming once it's saved."),
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            OutlinedTextField(start, { start = it }, label = { Text(tr("Starts (YYYY-MM-DD HH:MM)")) }, modifier = Modifier.fillMaxWidth())
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(duration, { duration = it.filter(Char::isDigit) }, label = { Text(tr("Length (min)")) }, modifier = Modifier.weight(1f),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number))
                OutlinedTextField(arrive, { arrive = it.filter(Char::isDigit) }, label = { Text(tr("Arrive early (min)")) }, modifier = Modifier.weight(1f),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number))
            }
            OutlinedTextField(location, { location = it }, label = { Text(tr("Field or venue")) }, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(address, { address = it }, label = { Text(tr("Address")) }, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(notes, { notes = it }, label = { Text(tr("Notes for families")) }, modifier = Modifier.fillMaxWidth())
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
                        error = tr("Start must look like 2026-11-21 09:00")
                    } catch (e: Exception) { error = e.userMessage() }
                }
            }) { Text(if (eventId == null) tr("Add to schedule") else tr("Save changes")) }
            Text(if (eventId == null) tr("Families get a notification.") else tr("Families are told what changed."),
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

/** Plain-text details for a message: what, when, where, and the map link. */
private fun eventShareText(e: EventDetail): String = buildList {
    add(e.displayTitle.removePrefix(tr("CANCELLED") + ": "))
    if (e.isCancelled) add(e.cancelReason?.let { tr("Cancelled: {0}", it) } ?: tr("Cancelled"))
    add("${dateTimeOf(e.startsAt)} – ${timeOf(e.endsAt)}")
    e.arriveAt?.let { add(tr("Arrive by {0}", timeOf(it))) }
    listOfNotNull(e.locationName, e.address).joinToString(", ").takeIf { it.isNotEmpty() }?.let { add(it) }
    e.mapsUrl?.let { add(it) }
    e.notes?.let { add(it) }
}.joinToString("\n")
