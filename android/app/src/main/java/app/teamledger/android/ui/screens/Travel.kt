package app.teamledger.android.ui.screens

import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Base64
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.teamledger.android.data.PlayerProfile
import app.teamledger.android.data.RosterProfile
import app.teamledger.android.data.Scout
import app.teamledger.android.data.ScoutList
import app.teamledger.android.data.Team
import app.teamledger.android.data.TeamEvent
import app.teamledger.android.data.Trip
import app.teamledger.android.data.TripEnvelope
import app.teamledger.android.data.TripPerson
import app.teamledger.android.data.body
import app.teamledger.android.ui.AppViewModel
import app.teamledger.android.ui.Display
import app.teamledger.android.ui.components.BackBar
import app.teamledger.android.ui.components.ErrorText
import app.teamledger.android.ui.components.SectionLabel
import app.teamledger.android.ui.dateTimeOf
import app.teamledger.android.ui.hex
import app.teamledger.android.ui.kicker
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.io.ByteArrayOutputStream
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter

// ---------- Photos ----------

/** A photo from a signed URL the server handed out (no session needed). */
@Composable
fun RemotePhoto(vm: AppViewModel, url: String?, initials: String, size: Int = 36) {
    var bmp by remember(url) { mutableStateOf<android.graphics.Bitmap?>(null) }
    LaunchedEffect(url) {
        bmp = if (url == null) null else withContext(Dispatchers.IO) {
            runCatching { java.net.URL(vm.absolute(url)).openStream().use { BitmapFactory.decodeStream(it) } }.getOrNull()
        }
    }
    Box(Modifier.size(size.dp).clip(CircleShape).background(MaterialTheme.colorScheme.surfaceVariant), contentAlignment = Alignment.Center) {
        val b = bmp
        if (b != null) Image(b.asImageBitmap(), null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
        else Text(initials, fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = (size * 0.38).sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

// ---------- Private player profile ----------

/** Contact, school, graduation, GPA and photo. Private: only the player, their family and coaches of teams they pick. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun PlayerProfileScreen(vm: AppViewModel, playerId: String, onBack: () -> Unit) {
    var p by remember { mutableStateOf<PlayerProfile?>(null) }
    var email by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var school by remember { mutableStateOf("") }
    var grad by remember { mutableStateOf("") }
    var gpa by remember { mutableStateOf("") }
    val shared = remember { mutableStateListOf<String>() }
    var error by remember { mutableStateOf<String?>(null) }
    var saved by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current

    fun fill(x: PlayerProfile) {
        p = x; email = x.email.orEmpty(); phone = x.phone.orEmpty(); school = x.school.orEmpty()
        grad = x.gradDate?.take(7).orEmpty(); gpa = x.gpa?.let { "%.2f".format(it) }.orEmpty()
        shared.clear(); shared.addAll(x.teams.filter { it.shared }.map { it.id })
    }
    LaunchedEffect(playerId) { try { fill(vm.api.get("/players/$playerId/profile")) } catch (e: Exception) { error = e.message } }

    // Shrinks to 512px on the longest side and sends a JPEG.
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri: Uri? ->
        if (uri != null) scope.launch {
            try {
                val b64 = withContext(Dispatchers.IO) {
                    val src = ctx.contentResolver.openInputStream(uri)!!.use { BitmapFactory.decodeStream(it) }
                    val scale = minOf(1f, 512f / maxOf(src.width, src.height))
                    val out = Bitmap.createScaledBitmap(src, (src.width * scale).toInt(), (src.height * scale).toInt(), true)
                    val bytes = ByteArrayOutputStream().also { out.compress(Bitmap.CompressFormat.JPEG, 82, it) }.toByteArray()
                    Base64.encodeToString(bytes, Base64.NO_WRAP)
                }
                fill(vm.api.send("PUT", "/players/$playerId/photo", body("photo" to b64)))
            } catch (e: Exception) { error = e.message }
        }
    }

    Column(Modifier.fillMaxSize()) {
        BackBar("Private details", onBack)
        val x = p
        if (x == null) { ErrorText(error); return@Column }
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                RemotePhoto(vm, x.photoUrl, "${x.firstName.take(1)}${x.lastName.take(1)}", 72)
                if (x.canEdit) Column {
                    TextButton(onClick = { picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }) { Text(if (x.photoUrl == null) "Add a photo" else "Change photo") }
                    if (x.photoUrl != null) TextButton(onClick = { scope.launch { try { fill(vm.api.send("DELETE", "/players/$playerId/photo")) } catch (e: Exception) { error = e.message } } }) {
                        Text("Remove photo", color = MaterialTheme.colorScheme.error)
                    }
                }
            }
            Text("🔒 Private. Only you, your family, and the coaches of teams you pick below can see this.",
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            OutlinedTextField(email, { email = it }, label = { Text("Email") }, enabled = x.canEdit, singleLine = true, modifier = Modifier.fillMaxWidth(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email))
            OutlinedTextField(phone, { phone = it }, label = { Text("Phone") }, enabled = x.canEdit, singleLine = true, modifier = Modifier.fillMaxWidth(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone))
            OutlinedTextField(school, { school = it }, label = { Text("School") }, enabled = x.canEdit, singleLine = true, modifier = Modifier.fillMaxWidth())
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedTextField(grad, { grad = it }, label = { Text("Graduation (YYYY-MM)") }, enabled = x.canEdit, singleLine = true, modifier = Modifier.weight(1f))
                OutlinedTextField(gpa, { gpa = it }, label = { Text("GPA") }, enabled = x.canEdit, singleLine = true, modifier = Modifier.weight(0.6f),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal))
            }
            if (x.teams.isNotEmpty()) {
                SectionLabel("Share with")
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    x.teams.forEach { t ->
                        FilterChip(selected = t.id in shared, enabled = x.canEdit, onClick = { if (t.id in shared) shared.remove(t.id) else shared.add(t.id) },
                            label = { Text(t.name) }, leadingIcon = { app.teamledger.android.ui.components.Dot(hex(t.color)) })
                    }
                }
                Text("Shared teams' coaches and managers see these details and can include them on roster sheets. Teammates and other families never do.",
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            ErrorText(error)
            if (x.canEdit) Button(onClick = {
                scope.launch {
                    try {
                        error = null
                        fill(vm.api.send("PATCH", "/players/$playerId/profile", body(
                            "email" to email, "phone" to phone, "school" to school, "gradDate" to grad, "gpa" to gpa.replace(',', '.'),
                            "sharedTeamIds" to shared.toList(),
                        )))
                        saved = true
                    } catch (e: Exception) { error = e.message }
                }
            }) { Text(if (saved) "Saved" else "Save details") }
        }
    }
}

// ---------- Team: player details and roster PDF ----------

private val PDF_FIELDS = listOf("position" to "Position", "photo" to "Photo", "birthdate" to "Birthday", "school" to "School", "grad" to "Graduation", "gpa" to "GPA", "email" to "Email", "phone" to "Phone")

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun RosterTools(vm: AppViewModel, teamId: String, teamName: String) {
    var rows by remember { mutableStateOf<List<RosterProfile>>(emptyList()) }
    var showDetails by remember { mutableStateOf(false) }
    var showPdf by remember { mutableStateOf(false) }
    val fields = remember { mutableStateListOf("position") }
    var note by remember { mutableStateOf("") }
    val ctx = LocalContext.current
    LaunchedEffect(teamId) { rows = runCatching { vm.api.get<List<RosterProfile>>("/teams/$teamId/profiles") }.getOrDefault(emptyList()) }
    val sharedCount = rows.count { it.shared }

    SectionLabel("Roster sheet")
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Players and parents choose whether to share contact, school, graduation, GPA and photo with this team. Only coaches and managers see them.",
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { showDetails = !showDetails }) { Text(if (showDetails) "Hide details" else "Player details ($sharedCount of ${rows.size})") }
                Button(onClick = { showPdf = true }) { Text("Roster PDF") }
            }
            if (showDetails) rows.forEach { r ->
                HorizontalDivider()
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.Top) {
                    Text(r.jersey ?: "", fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = 20.sp, modifier = Modifier.padding(top = 4.dp).size(30.dp))
                    RemotePhoto(vm, r.photoUrl, "${r.firstName.take(1)}${r.lastName.take(1)}")
                    Column(Modifier.weight(1f)) {
                        Text("${r.firstName} ${r.lastName}", fontWeight = FontWeight.SemiBold)
                        if (r.shared) {
                            val line = listOfNotNull(r.school, r.gradDate?.let { "Class of ${it.take(4)}" }, r.gpa?.let { "%.2f GPA".format(it) }).joinToString(" · ")
                            if (line.isNotEmpty()) Text(line, style = MaterialTheme.typography.bodySmall)
                            listOfNotNull(r.email, r.phone).forEach { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary) }
                        } else Text("Not shared with the team", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
    }

    if (showPdf) AlertDialog(
        onDismissRequest = { showPdf = false },
        title = { Text("Roster PDF") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("Jersey and name are always on it.", style = MaterialTheme.typography.bodySmall)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    PDF_FIELDS.forEach { (k, label) -> FilterChip(selected = k in fields, onClick = { if (k in fields) fields.remove(k) else fields.add(k) }, label = { Text(label) }) }
                }
                OutlinedTextField(note, { note = it }, label = { Text("Note at the top") }, singleLine = true)
                if (fields.any { it !in listOf("position", "birthdate") }) Text("Private details print only for the $sharedCount player${if (sharedCount == 1) "" else "s"} who shared them with the team.",
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        },
        confirmButton = {
            Button(onClick = {
                val order = PDF_FIELDS.map { it.first }.filter { it in fields }
                val q = if (note.isBlank()) "" else "&note=" + Uri.encode(note)
                vm.downloadPdf(ctx, "/teams/$teamId/roster-pdf?fields=${order.joinToString(",")}$q&download=1", "${teamName.replace(Regex("[^\\w -]"), "").trim().replace(' ', '-')}-roster.pdf")
                Toast.makeText(ctx, "Saving to Downloads. Tap the notification to open it.", Toast.LENGTH_LONG).show()
                showPdf = false
            }) { Text("Download") }
        },
        dismissButton = { TextButton(onClick = { showPdf = false }) { Text("Cancel") } },
    )
}

// ---------- Trips ----------

@Composable
fun TeamTrips(vm: AppViewModel, teamId: String, staff: Boolean, mine: List<String>, onEdit: (String?) -> Unit) {
    var trips by remember { mutableStateOf<List<Trip>>(emptyList()) }
    var open by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(teamId) { trips = runCatching { vm.api.get<List<Trip>>("/teams/$teamId/trips") }.getOrDefault(emptyList()) }
    val cutoff = java.time.Instant.now().minusSeconds(3 * 86400)
    val upcoming = trips.filter { t -> t.events.isEmpty() || t.events.any { java.time.Instant.parse(it.startsAt).isAfter(cutoff) } }
    if (!staff && upcoming.isEmpty()) return
    SectionLabel("Travel")
    upcoming.forEach { t ->
        Card(Modifier.fillMaxWidth().clickable { open = if (open == t.id) null else t.id }) {
            Column(Modifier.padding(14.dp)) {
                if (open == t.id) TripCard(t, mine) { onEdit(t.id) }
                else {
                    Text(t.title, fontWeight = FontWeight.SemiBold)
                    Text(listOfNotNull(t.hotel?.name, t.flights.size.takeIf { it > 0 }?.let { "$it flight${if (it == 1) "" else "s"}" }, t.rooms.size.takeIf { it > 0 }?.let { "$it rooms" }).joinToString(" · "),
                        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
    if (upcoming.isEmpty()) Text("Going somewhere overnight? Post the hotel, who's rooming together, flights and chaperones.",
        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(horizontal = 4.dp))
    if (staff) OutlinedButton(onClick = { onEdit(null) }) { Text("+ Plan a trip") }
}

@Composable
fun TripCard(trip: Trip, mine: List<String>, onEdit: (() -> Unit)?) {
    val ctx = LocalContext.current
    val myRoom = trip.rooms.firstOrNull { r -> r.playerIds.any { it in mine } }
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("TRAVEL", style = kicker(13), color = MaterialTheme.colorScheme.secondary)
                Text(trip.title, fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = 22.sp)
            }
            if (trip.canEdit && onEdit != null) OutlinedButton(onClick = onEdit) { Text("Edit") }
        }
        trip.notes?.let { Text(it, modifier = Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(6.dp)).padding(10.dp)) }
        trip.hotel?.let { h ->
            HorizontalDivider(); Text("HOTEL", style = kicker(13), color = muted)
            Text(h.name ?: "Hotel", fontWeight = FontWeight.SemiBold)
            h.address?.let { a -> Text(a, color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodySmall,
                modifier = Modifier.clickable { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=" + Uri.encode(a)))) }) }
            h.checkIn?.let { Text("Check in ${dateTimeOf(it)}", style = MaterialTheme.typography.bodySmall, color = muted) }
            h.checkOut?.let { Text("Check out ${dateTimeOf(it)}", style = MaterialTheme.typography.bodySmall, color = muted) }
            h.phone?.let { ph -> Text(ph, color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodySmall,
                modifier = Modifier.clickable { ctx.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:$ph"))) }) }
        }
        if (trip.flights.isNotEmpty()) {
            HorizontalDivider(); Text("FLIGHTS", style = kicker(13), color = muted)
            trip.flights.forEach { f ->
                Row { Text(listOfNotNull(f.airline, f.number).joinToString(" ").ifEmpty { "Flight" }, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f)); Text("${f.from ?: "?"} → ${f.to ?: "?"}", fontWeight = FontWeight.Bold) }
                val whenText = listOfNotNull(f.departsAt?.let { "Departs ${dateTimeOf(it)}" }, f.arrivesAt?.let { "arrives ${app.teamledger.android.ui.timeOf(it)}" }).joinToString(" · ")
                if (whenText.isNotEmpty()) Text(whenText, style = MaterialTheme.typography.bodySmall, color = muted)
                Text(if (f.everyone) "Whole team" else f.people.joinToString { it.name }.ifEmpty { "No one assigned yet" }, style = MaterialTheme.typography.bodySmall)
                f.notes?.let { Text(it, style = MaterialTheme.typography.labelSmall, color = muted) }
            }
        }
        if (trip.rooms.isNotEmpty()) {
            HorizontalDivider(); Text("ROOMS", style = kicker(13), color = muted)
            myRoom?.let { Text("Your player is in ${it.name}", fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodySmall) }
            trip.rooms.forEach { r ->
                Column(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.6f), RoundedCornerShape(6.dp))
                    .then(if (r.id == myRoom?.id) Modifier.border(2.dp, MaterialTheme.colorScheme.primary, RoundedCornerShape(6.dp)) else Modifier).padding(8.dp)) {
                    Text(r.name, fontWeight = FontWeight.SemiBold)
                    r.chaperone?.let { Text("Chaperone: $it", style = MaterialTheme.typography.labelSmall, color = muted) }
                    Text(r.people.joinToString { it.name }.ifEmpty { "—" }, style = MaterialTheme.typography.bodySmall)
                }
            }
        }
        if (trip.chaperones.isNotEmpty()) {
            HorizontalDivider(); Text("CHAPERONES", style = kicker(13), color = muted)
            trip.chaperones.forEach { c ->
                Row {
                    Text(c.name + (c.role?.let { " · $it" } ?: ""), modifier = Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
                    c.phone?.let { ph -> Text(ph, color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.clickable { ctx.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:$ph"))) }) }
                }
            }
        }
    }
}

// Date-times are typed as "2026-12-08 17:00" in the phone's time zone.
private val LOCAL = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")
private fun toLocal(iso: String?) = iso?.let { LOCAL.format(java.time.Instant.parse(it).atZone(ZoneId.systemDefault())) }.orEmpty()
private fun fromLocal(s: String): String? = s.trim().takeIf { it.isNotEmpty() }?.let {
    runCatching { LocalDateTime.parse(it, LOCAL).atZone(ZoneId.systemDefault()).toInstant().toString() }.getOrNull()
}

private class RoomDraft(val id: String, name: String, chaperone: String, ids: List<String>) {
    var name by mutableStateOf(name); var chaperone by mutableStateOf(chaperone); val playerIds = mutableStateListOf<String>().apply { addAll(ids) }
}
private class FlightDraft(val id: String, airline: String, number: String, from: String, to: String, departs: String, arrives: String, notes: String, everyone: Boolean, ids: List<String>) {
    var airline by mutableStateOf(airline); var number by mutableStateOf(number); var from by mutableStateOf(from); var to by mutableStateOf(to)
    var departs by mutableStateOf(departs); var arrives by mutableStateOf(arrives); var notes by mutableStateOf(notes); var everyone by mutableStateOf(everyone)
    val playerIds = mutableStateListOf<String>().apply { addAll(ids) }
}
private class ChaperoneDraft(name: String, phone: String, role: String) { var name by mutableStateOf(name); var phone by mutableStateOf(phone); var role by mutableStateOf(role) }

/** Create or edit a trip: events, hotel, flights, rooms, chaperones. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun TripEditorScreen(vm: AppViewModel, teamId: String, tripId: String?, eventId: String?, onBack: () -> Unit) {
    var loaded by remember { mutableStateOf(false) }
    var title by remember { mutableStateOf("") }
    var notes by remember { mutableStateOf("") }
    var hotelName by remember { mutableStateOf("") }
    var hotelAddress by remember { mutableStateOf("") }
    var hotelPhone by remember { mutableStateOf("") }
    var checkIn by remember { mutableStateOf("") }
    var checkOut by remember { mutableStateOf("") }
    val rooms = remember { mutableStateListOf<RoomDraft>() }
    val flights = remember { mutableStateListOf<FlightDraft>() }
    val chaperones = remember { mutableStateListOf<ChaperoneDraft>() }
    val eventIds = remember { mutableStateListOf<String>() }
    var roster by remember { mutableStateOf<List<TripPerson>>(emptyList()) }
    var events by remember { mutableStateOf<List<TeamEvent>>(emptyList()) }
    var error by remember { mutableStateOf<String?>(null) }
    var confirmDelete by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val key = { java.util.UUID.randomUUID().toString().take(8) }

    LaunchedEffect(tripId) {
        try {
            events = vm.api.get("/events?scope=team&scopeId=$teamId")
            if (tripId != null) {
                val t = vm.api.get<Trip>("/trips/$tripId")
                title = t.title; notes = t.notes.orEmpty()
                hotelName = t.hotel?.name.orEmpty(); hotelAddress = t.hotel?.address.orEmpty(); hotelPhone = t.hotel?.phone.orEmpty()
                checkIn = toLocal(t.hotel?.checkIn); checkOut = toLocal(t.hotel?.checkOut)
                rooms.addAll(t.rooms.map { RoomDraft(it.id, it.name, it.chaperone.orEmpty(), it.playerIds) })
                flights.addAll(t.flights.map { FlightDraft(it.id, it.airline.orEmpty(), it.number.orEmpty(), it.from.orEmpty(), it.to.orEmpty(), toLocal(it.departsAt), toLocal(it.arrivesAt), it.notes.orEmpty(), it.everyone, it.playerIds) })
                chaperones.addAll(t.chaperones.map { ChaperoneDraft(it.name, it.phone.orEmpty(), it.role.orEmpty()) })
                eventIds.addAll(t.eventIds); roster = t.roster
            } else {
                eventId?.let { eventIds.add(it) }
                roster = vm.api.get<Team>("/teams/$teamId").roster.map { TripPerson(it.playerId, "${it.firstName} ${it.lastName}") }
            }
            loaded = true
        } catch (e: Exception) { error = e.message }
    }

    fun save() = scope.launch {
        try {
            val payload = JsonObject(mapOf(
                "title" to JsonPrimitive(title), "notes" to JsonPrimitive(notes),
                "hotel" to body("name" to hotelName, "address" to hotelAddress, "phone" to hotelPhone, "checkIn" to fromLocal(checkIn), "checkOut" to fromLocal(checkOut)),
                "rooms" to JsonArray(rooms.map { body("id" to it.id, "name" to it.name, "chaperone" to it.chaperone, "playerIds" to it.playerIds.toList()) }),
                "flights" to JsonArray(flights.map { body("id" to it.id, "airline" to it.airline, "number" to it.number, "from" to it.from, "to" to it.to,
                    "departsAt" to fromLocal(it.departs), "arrivesAt" to fromLocal(it.arrives), "notes" to it.notes, "everyone" to it.everyone, "playerIds" to it.playerIds.toList()) }),
                "chaperones" to JsonArray(chaperones.filter { it.name.isNotBlank() }.map { body("name" to it.name, "phone" to it.phone, "role" to it.role) }),
                "eventIds" to JsonArray(eventIds.map { JsonPrimitive(it) }),
                "notify" to JsonPrimitive(true),
            ))
            if (tripId == null) vm.api.call("POST", "/teams/$teamId/trips", payload) else vm.api.call("PATCH", "/trips/$tripId", payload)
            onBack()
        } catch (e: Exception) { error = e.message }
    }

    Column(Modifier.fillMaxSize()) {
        BackBar(if (tripId == null) "Plan a trip" else "Edit trip", onBack) {
            TextButton(onClick = { save() }, enabled = loaded && title.isNotBlank()) { Text(if (tripId == null) "Post" else "Save") }
        }
        ErrorText(error)
        if (!loaded) return@Column
        val roomed = rooms.flatMap { it.playerIds }.toSet()
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(title, { title = it }, label = { Text("Trip name, e.g. Surf Cup weekend") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            val pick = events.filter { java.time.Instant.parse(it.endsAt).isAfter(java.time.Instant.now().minusSeconds(86400)) || it.id in eventIds }
            if (pick.isNotEmpty()) {
                SectionLabel("Events on this trip")
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    pick.forEach { e -> FilterChip(selected = e.id in eventIds, onClick = { if (e.id in eventIds) eventIds.remove(e.id) else eventIds.add(e.id) },
                        label = { Text("${app.teamledger.android.ui.dayOf(e.startsAt).substringAfter(", ")} · ${e.opponent?.let { "vs. $it" } ?: e.title ?: e.type}") }) }
                }
            }
            SectionLabel("Hotel")
            OutlinedTextField(hotelName, { hotelName = it }, label = { Text("Name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(hotelAddress, { hotelAddress = it }, label = { Text("Address") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(hotelPhone, { hotelPhone = it }, label = { Text("Phone") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(checkIn, { checkIn = it }, label = { Text("Check in") }, placeholder = { Text("2026-12-08 15:00") }, singleLine = true, modifier = Modifier.weight(1f))
                OutlinedTextField(checkOut, { checkOut = it }, label = { Text("Check out") }, placeholder = { Text("2026-12-10 11:00") }, singleLine = true, modifier = Modifier.weight(1f))
            }

            SectionLabel("Flights")
            flights.forEach { f ->
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(f.airline, { f.airline = it }, label = { Text("Airline") }, singleLine = true, modifier = Modifier.weight(1f))
                            OutlinedTextField(f.number, { f.number = it }, label = { Text("Flight") }, singleLine = true, modifier = Modifier.weight(1f))
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(f.from, { f.from = it }, label = { Text("From") }, singleLine = true, modifier = Modifier.weight(1f))
                            OutlinedTextField(f.to, { f.to = it }, label = { Text("To") }, singleLine = true, modifier = Modifier.weight(1f))
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(f.departs, { f.departs = it }, label = { Text("Departs") }, placeholder = { Text("2026-12-08 17:00") }, singleLine = true, modifier = Modifier.weight(1f))
                            OutlinedTextField(f.arrives, { f.arrives = it }, label = { Text("Arrives") }, placeholder = { Text("2026-12-08 18:35") }, singleLine = true, modifier = Modifier.weight(1f))
                        }
                        OutlinedTextField(f.notes, { f.notes = it }, label = { Text("Notes") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                        Row(verticalAlignment = Alignment.CenterVertically) { Text("Whole team on this flight", Modifier.weight(1f)); Switch(f.everyone, { f.everyone = it }) }
                        if (!f.everyone) FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            roster.forEach { p -> FilterChip(selected = p.playerId in f.playerIds, onClick = { if (p.playerId in f.playerIds) f.playerIds.remove(p.playerId) else f.playerIds.add(p.playerId) }, label = { Text(p.name) }) }
                        }
                        TextButton(onClick = { flights.remove(f) }) { Text("Remove flight", color = MaterialTheme.colorScheme.error) }
                    }
                }
            }
            OutlinedButton(onClick = { flights.add(FlightDraft(key(), "", "", "", "", "", "", "", true, emptyList())) }) { Text("+ Add a flight") }

            SectionLabel("Rooms")
            rooms.forEach { r ->
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(r.name, { r.name = it }, label = { Text("Room") }, singleLine = true, modifier = Modifier.weight(1f))
                            OutlinedTextField(r.chaperone, { r.chaperone = it }, label = { Text("Chaperone") }, singleLine = true, modifier = Modifier.weight(1f))
                        }
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            roster.filter { it.playerId in r.playerIds || it.playerId !in roomed }.forEach { p ->
                                FilterChip(selected = p.playerId in r.playerIds, onClick = { if (p.playerId in r.playerIds) r.playerIds.remove(p.playerId) else r.playerIds.add(p.playerId) }, label = { Text(p.name) })
                            }
                        }
                        TextButton(onClick = { rooms.remove(r) }) { Text("Remove room", color = MaterialTheme.colorScheme.error) }
                    }
                }
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedButton(onClick = { rooms.add(RoomDraft(key(), "Room ${rooms.size + 1}", "", emptyList())) }) { Text("+ Add a room") }
                if (rooms.isNotEmpty() && roster.size > roomed.size) Text("${roster.size - roomed.size} not in a room yet", style = MaterialTheme.typography.bodySmall)
            }

            SectionLabel("Chaperones")
            chaperones.forEach { c ->
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(c.name, { c.name = it }, label = { Text("Name") }, singleLine = true, modifier = Modifier.weight(1f))
                    OutlinedTextField(c.phone, { c.phone = it }, label = { Text("Phone") }, singleLine = true, modifier = Modifier.weight(1f))
                    OutlinedTextField(c.role, { c.role = it }, label = { Text("Role") }, singleLine = true, modifier = Modifier.weight(1f))
                }
            }
            OutlinedButton(onClick = { chaperones.add(ChaperoneDraft("", "", "")) }) { Text("+ Add a chaperone") }

            OutlinedTextField(notes, { notes = it }, label = { Text("Notes for families") }, modifier = Modifier.fillMaxWidth(), minLines = 2)
            Text("Saving tells the team.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (tripId != null) TextButton(onClick = { confirmDelete = true }) { Text("Delete trip", color = MaterialTheme.colorScheme.error) }
        }
    }
    if (confirmDelete) AlertDialog(
        onDismissRequest = { confirmDelete = false },
        title = { Text("Delete this trip?") },
        text = { Text("Families won't see the hotel, rooms or flights any more.") },
        confirmButton = { TextButton(onClick = { scope.launch { try { vm.api.call("DELETE", "/trips/$tripId"); onBack() } catch (e: Exception) { error = e.message } } }) { Text("Delete", color = MaterialTheme.colorScheme.error) } },
        dismissButton = { TextButton(onClick = { confirmDelete = false }) { Text("Cancel") } },
    )
}

// ---------- Event: trip and scouts ----------

@Composable
fun EventTravel(vm: AppViewModel, e: app.teamledger.android.data.EventDetail, onTrip: (String?) -> Unit) {
    var trip by remember { mutableStateOf<Trip?>(null) }
    var scouts by remember { mutableStateOf<List<Scout>>(emptyList()) }
    var canEdit by remember { mutableStateOf(false) }
    var adding by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    LaunchedEffect(e.id) {
        trip = runCatching { vm.api.get<TripEnvelope>("/events/${e.id}/trip").trip }.getOrNull()
        runCatching { vm.api.get<ScoutList>("/events/${e.id}/scouts") }.getOrNull()?.let { scouts = it.scouts; canEdit = it.canEdit }
    }
    trip?.let { t -> Card(Modifier.fillMaxWidth()) { Column(Modifier.padding(14.dp)) { TripCard(t, e.players.map { it.id }) { onTrip(t.id) } } } }
    if (trip == null && e.canManage && !e.isCancelled && (e.travel || e.homeAway == "away" || e.type == "tournament" || e.type == "expo")) {
        OutlinedButton(onClick = { onTrip(null) }) { Text("✈ Plan a trip") }
    }
    if (scouts.isNotEmpty() || canEdit) {
        SectionLabel("Scouts coming" + if (scouts.isEmpty()) "" else " · ${scouts.size}")
        Card(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                scouts.forEach { s ->
                    Row(verticalAlignment = Alignment.Top) {
                        Column(Modifier.weight(1f)) {
                            Text(s.name + (s.title?.let { " · $it" } ?: ""), fontWeight = FontWeight.SemiBold)
                            s.organization?.let { Text(it) }
                            s.email?.let { Text(it, color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodySmall) }
                            s.notes?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                        }
                        if (canEdit) TextButton(onClick = { scope.launch { runCatching { vm.api.call("DELETE", "/scouts/${s.id}") }; scouts = scouts.filter { it.id != s.id } } }) {
                            Text("Remove", color = MaterialTheme.colorScheme.error)
                        }
                    }
                }
                if (scouts.isEmpty()) Text("Know which colleges or clubs are sending someone? Add them so players know who's watching.",
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                if (canEdit) OutlinedButton(onClick = { adding = true }) { Text("+ Add a scout") }
            }
        }
    }
    if (adding) {
        var name by remember { mutableStateOf("") }
        var org by remember { mutableStateOf("") }
        var title by remember { mutableStateOf("") }
        var email by remember { mutableStateOf("") }
        var notes by remember { mutableStateOf("") }
        var err by remember { mutableStateOf<String?>(null) }
        AlertDialog(
            onDismissRequest = { adding = false },
            title = { Text("Add a scout") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedTextField(name, { name = it }, label = { Text("Name") }, singleLine = true)
                    OutlinedTextField(org, { org = it }, label = { Text("School or club") }, singleLine = true)
                    OutlinedTextField(title, { title = it }, label = { Text("Title") }, singleLine = true)
                    OutlinedTextField(email, { email = it }, label = { Text("Email") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email))
                    OutlinedTextField(notes, { notes = it }, label = { Text("Notes") })
                    ErrorText(err)
                }
            },
            confirmButton = {
                Button(enabled = name.isNotBlank(), onClick = {
                    scope.launch {
                        try {
                            scouts = vm.api.send<ScoutList>("POST", "/events/${e.id}/scouts", body("name" to name, "organization" to org, "title" to title, "email" to email, "notes" to notes)).scouts
                            adding = false
                        } catch (ex: Exception) { err = ex.message }
                    }
                }) { Text("Add") }
            },
            dismissButton = { TextButton(onClick = { adding = false }) { Text("Cancel") } },
        )
    }
}
