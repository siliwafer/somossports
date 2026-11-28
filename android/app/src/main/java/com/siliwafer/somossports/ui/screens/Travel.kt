package com.siliwafer.somossports.ui.screens

import com.siliwafer.somossports.data.moneyCents
import com.siliwafer.somossports.ui.trv
import com.siliwafer.somossports.ui.trn

import com.siliwafer.somossports.ui.tr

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
import androidx.compose.foundation.layout.width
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
import com.siliwafer.somossports.data.PlayerProfile
import com.siliwafer.somossports.data.RosterProfile
import com.siliwafer.somossports.data.Scout
import com.siliwafer.somossports.data.ScoutList
import com.siliwafer.somossports.data.Team
import com.siliwafer.somossports.data.TeamEvent
import com.siliwafer.somossports.data.Trip
import com.siliwafer.somossports.data.TripEnvelope
import com.siliwafer.somossports.data.TripPerson
import com.siliwafer.somossports.data.body
import com.siliwafer.somossports.ui.AppViewModel
import com.siliwafer.somossports.ui.Display
import com.siliwafer.somossports.ui.components.BackBar
import com.siliwafer.somossports.ui.components.ErrorText
import com.siliwafer.somossports.ui.components.SectionLabel
import com.siliwafer.somossports.ui.dateTimeOf
import com.siliwafer.somossports.ui.hex
import com.siliwafer.somossports.ui.kicker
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
    var instagram by remember { mutableStateOf("") }
    val shared = remember { mutableStateListOf<String>() }
    val jerseys = remember { androidx.compose.runtime.mutableStateMapOf<String, String>() }
    var error by remember { mutableStateOf<String?>(null) }
    var saved by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current

    fun fill(x: PlayerProfile) {
        p = x; email = x.email.orEmpty(); phone = x.phone.orEmpty(); school = x.school.orEmpty()
        grad = x.gradDate?.take(7).orEmpty(); gpa = x.gpa?.let { "%.2f".format(it) }.orEmpty()
        instagram = x.instagram?.let { "@$it" }.orEmpty()
        shared.clear(); shared.addAll(x.teams.filter { it.shared }.map { it.id })
        jerseys.clear(); x.teams.forEach { jerseys[it.id] = it.jersey.orEmpty() }
    }
    LaunchedEffect(playerId) { try { fill(vm.api.get("/players/$playerId/profile")) } catch (e: Exception) { error = e.userMessage() } }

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
            } catch (e: Exception) { error = e.userMessage() }
        }
    }

    Column(Modifier.fillMaxSize()) {
        BackBar(tr("Private details"), onBack)
        val x = p
        if (x == null) { ErrorText(error); return@Column }
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                RemotePhoto(vm, x.photoUrl, "${x.firstName.take(1)}${x.lastName.take(1)}", 72)
                if (x.canEdit) Column {
                    TextButton(onClick = { picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }) { Text(if (x.photoUrl == null) tr("Add a photo") else tr("Change photo")) }
                    if (x.photoUrl != null) TextButton(onClick = { scope.launch { try { fill(vm.api.send("DELETE", "/players/$playerId/photo")) } catch (e: Exception) { error = e.userMessage() } } }) {
                        Text(tr("Remove photo"), color = MaterialTheme.colorScheme.error)
                    }
                }
            }
            Text(tr("🔒 Private. Only you, your family, and the coaches of teams you pick below can see this."),
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            OutlinedTextField(email, { email = it }, label = { Text(tr("Email")) }, enabled = x.canEdit, singleLine = true, modifier = Modifier.fillMaxWidth(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email))
            OutlinedTextField(phone, { phone = it }, label = { Text(tr("Phone")) }, enabled = x.canEdit, singleLine = true, modifier = Modifier.fillMaxWidth(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone))
            OutlinedTextField(instagram, { instagram = it }, label = { Text(tr("Instagram (optional)")) }, placeholder = { Text("@username") }, enabled = x.canEdit, singleLine = true, modifier = Modifier.fillMaxWidth(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri))
            OutlinedTextField(school, { school = it }, label = { Text(tr("School")) }, enabled = x.canEdit, singleLine = true, modifier = Modifier.fillMaxWidth())
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedTextField(grad, { grad = it }, label = { Text(tr("Graduation (YYYY-MM)")) }, enabled = x.canEdit, singleLine = true, modifier = Modifier.weight(1f))
                OutlinedTextField(gpa, { gpa = it }, label = { Text("GPA") }, enabled = x.canEdit, singleLine = true, modifier = Modifier.weight(0.6f),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal))
            }
            if (x.teams.isNotEmpty()) {
                SectionLabel(tr("Jersey numbers"))
                x.teams.forEach { t ->
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        com.siliwafer.somossports.ui.components.Dot(hex(t.color))
                        Text(t.name, Modifier.weight(1f))
                        OutlinedTextField(jerseys[t.id].orEmpty(), { jerseys[t.id] = it.take(10) }, placeholder = { Text("#") }, enabled = x.canEdit, singleLine = true,
                            modifier = Modifier.width(90.dp), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number))
                    }
                }
                Text(tr("Shown on each team’s roster. The coach can change it too."),
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                SectionLabel(tr("Share with"))
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    x.teams.forEach { t ->
                        FilterChip(selected = t.id in shared, enabled = x.canEdit, onClick = { if (t.id in shared) shared.remove(t.id) else shared.add(t.id) },
                            label = { Text(t.name) }, leadingIcon = { com.siliwafer.somossports.ui.components.Dot(hex(t.color)) })
                    }
                }
                Text(tr("Shared teams' coaches and managers see these details and can include them on roster sheets. Teammates and other families never do."),
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            ErrorText(error)
            if (x.canEdit) Button(onClick = {
                scope.launch {
                    try {
                        error = null
                        fill(vm.api.send("PATCH", "/players/$playerId/profile", body(
                            "email" to email, "phone" to phone, "instagram" to instagram, "school" to school, "gradDate" to grad, "gpa" to gpa.replace(',', '.'),
                            "sharedTeamIds" to shared.toList(),
                            "jerseys" to jerseys.mapValues { it.value.trim() },
                        )))
                        saved = true
                    } catch (e: Exception) { error = e.userMessage() }
                }
            }) { Text(if (saved) tr("Saved") else tr("Save details")) }
            if (x.canEdit && x.teams.isNotEmpty()) ShareLinksSection(vm, playerId, x.firstName)
        }
    }
}

// ---------- Team: player details and roster PDF ----------

private val PDF_FIELDS = listOf("position" to tr("Position"), "photo" to tr("Photo"), "birthdate" to tr("Birthday"), "school" to tr("School"), "grad" to tr("Graduation"), "gpa" to "GPA", "email" to tr("Email"), "phone" to tr("Phone"))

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

    SectionLabel(tr("Roster sheet"))
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(tr("Players and parents choose whether to share contact, school, graduation, GPA and photo with this team. Only coaches and managers see them."),
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { showDetails = !showDetails }) { Text(if (showDetails) tr("Hide details") else tr("Player details ({0} of {1})", sharedCount, rows.size)) }
                Button(onClick = { showPdf = true }) { Text(tr("Roster PDF")) }
            }
            if (showDetails) rows.forEach { r ->
                HorizontalDivider()
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.Top) {
                    Text(r.jersey ?: "", fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = 20.sp, modifier = Modifier.padding(top = 4.dp).size(30.dp))
                    RemotePhoto(vm, r.photoUrl, "${r.firstName.take(1)}${r.lastName.take(1)}")
                    Column(Modifier.weight(1f)) {
                        Text("${r.firstName} ${r.lastName}", fontWeight = FontWeight.SemiBold)
                        if (r.shared) {
                            val line = listOfNotNull(r.school, r.gradDate?.let { tr("Class of {0}", it.take(4)) }, r.gpa?.let { "%.2f GPA".format(it) }).joinToString(" · ")
                            if (line.isNotEmpty()) Text(line, style = MaterialTheme.typography.bodySmall)
                            listOfNotNull(r.email, r.phone).forEach { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary) }
                        } else Text(tr("Not shared with the team"), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
    }

    if (showPdf) AlertDialog(
        onDismissRequest = { showPdf = false },
        title = { Text(tr("Roster PDF")) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(tr("Jersey and name are always on it."), style = MaterialTheme.typography.bodySmall)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    PDF_FIELDS.forEach { (k, label) -> FilterChip(selected = k in fields, onClick = { if (k in fields) fields.remove(k) else fields.add(k) }, label = { Text(label) }) }
                }
                OutlinedTextField(note, { note = it }, label = { Text(tr("Note at the top")) }, singleLine = true)
                if (fields.any { it !in listOf("position", "birthdate") }) Text(tr("Private details print only for the {0} player{1} who shared them with the team.", sharedCount, if (sharedCount == 1) "" else "s"),
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        },
        confirmButton = {
            Button(onClick = {
                val order = PDF_FIELDS.map { it.first }.filter { it in fields }
                val q = if (note.isBlank()) "" else "&note=" + Uri.encode(note)
                vm.downloadPdf(ctx, "/teams/$teamId/roster-pdf?fields=${order.joinToString(",")}$q&download=1", "${teamName.replace(Regex("[^\\w -]"), "").trim().replace(' ', '-')}-roster.pdf")
                Toast.makeText(ctx, tr("Saving to Downloads. Tap the notification to open it."), Toast.LENGTH_LONG).show()
                showPdf = false
            }) { Text(tr("Download")) }
        },
        dismissButton = { TextButton(onClick = { showPdf = false }) { Text(tr("Cancel")) } },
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
    SectionLabel(tr("Travel"))
    upcoming.forEach { t ->
        Card(Modifier.fillMaxWidth().clickable { open = if (open == t.id) null else t.id }) {
            Column(Modifier.padding(14.dp)) {
                if (open == t.id) TripCard(t, mine, vm) { onEdit(t.id) }
                else {
                    Text(t.title, fontWeight = FontWeight.SemiBold)
                    Text(listOfNotNull(t.hotel?.name, t.flights.size.takeIf { it > 0 }?.let { trn(it, "1 flight", "{0} flights") }, t.rooms.size.takeIf { it > 0 }?.let { trn(it, "1 room", "{0} rooms") }).joinToString(" · "),
                        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
    if (upcoming.isEmpty()) Text(tr("Going somewhere overnight? Post the hotel, who's rooming together, flights and chaperones."),
        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(horizontal = 4.dp))
    if (staff) OutlinedButton(onClick = { onEdit(null) }) { Text(tr("+ Plan a trip")) }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun TripCard(initial: Trip, mine: List<String>, vm: AppViewModel? = null, onEdit: (() -> Unit)?) {
    var live by remember(initial.id, initial.updatedAt) { mutableStateOf(initial) }
    val trip = live
    var err by remember { mutableStateOf<String?>(null) }
    var asking by remember { mutableStateOf(false) }
    var charging by remember { mutableStateOf(false) }
    var amount by remember { mutableStateOf("") }
    var split by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val stages = listOf("departed" to tr("On the way"), "landed" to tr("Landed"), "hotel" to tr("At the hotel"), "home" to tr("Home"))
    fun has(p: String, s: String) = trip.checkins.any { it.playerId == p && it.stage == s }
    fun act(op: suspend () -> Trip) { scope.launch { try { live = op(); err = null } catch (e: Exception) { err = e.userMessage() } } }
    val ctx = LocalContext.current
    val myRoom = trip.rooms.firstOrNull { r -> r.playerIds.any { it in mine } }
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(tr("Travel").uppercase(), style = kicker(13), color = MaterialTheme.colorScheme.secondary)
                Text(trip.title, fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = 22.sp)
            }
            if (trip.canEdit && onEdit != null) OutlinedButton(onClick = onEdit) { Text(tr("Edit")) }
        }
        trip.notes?.let { Text(it, modifier = Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(6.dp)).padding(10.dp)) }
        trip.hotel?.let { h ->
            HorizontalDivider(); Text(tr("Hotel").uppercase(), style = kicker(13), color = muted)
            Text(h.name ?: tr("Hotel"), fontWeight = FontWeight.SemiBold)
            h.address?.let { a -> Text(a, color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodySmall,
                modifier = Modifier.clickable { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=" + Uri.encode(a)))) }) }
            h.checkIn?.let { Text(tr("Check in {0}", dateTimeOf(it)), style = MaterialTheme.typography.bodySmall, color = muted) }
            h.checkOut?.let { Text(tr("Check out {0}", dateTimeOf(it)), style = MaterialTheme.typography.bodySmall, color = muted) }
            h.phone?.let { ph -> Text(ph, color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodySmall,
                modifier = Modifier.clickable { ctx.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:$ph"))) }) }
        }
        if (trip.flights.isNotEmpty()) {
            HorizontalDivider(); Text(tr("Flights").uppercase(), style = kicker(13), color = muted)
            trip.flights.forEach { f ->
                Row { Text(listOfNotNull(f.airline, f.number).joinToString(" ").ifEmpty { tr("Flight") }, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f)); Text("${f.from ?: "?"} → ${f.to ?: "?"}", fontWeight = FontWeight.Bold) }
                val whenText = listOfNotNull(f.departsAt?.let { tr("Departs {0}", dateTimeOf(it)) }, f.arrivesAt?.let { "arrives ${com.siliwafer.somossports.ui.timeOf(it)}" }).joinToString(" · ")
                if (whenText.isNotEmpty()) Text(whenText, style = MaterialTheme.typography.bodySmall, color = muted)
                Text(if (f.everyone) tr("Whole team") else f.people.joinToString { it.name }.ifEmpty { tr("No one assigned yet") }, style = MaterialTheme.typography.bodySmall)
                f.notes?.let { Text(it, style = MaterialTheme.typography.labelSmall, color = muted) }
            }
        }
        if (trip.rooms.isNotEmpty()) {
            HorizontalDivider(); Text(tr("Rooms").uppercase(), style = kicker(13), color = muted)
            myRoom?.let { Text(tr("Your player is in {0}", it.name), fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodySmall) }
            trip.rooms.forEach { r ->
                Column(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.6f), RoundedCornerShape(6.dp))
                    .then(if (r.id == myRoom?.id) Modifier.border(2.dp, MaterialTheme.colorScheme.primary, RoundedCornerShape(6.dp)) else Modifier).padding(8.dp)) {
                    Text(r.name, fontWeight = FontWeight.SemiBold)
                    r.chaperone?.let { Text(tr("Chaperone: {0}", it), style = MaterialTheme.typography.labelSmall, color = muted) }
                    Text(r.people.joinToString { it.name }.ifEmpty { "—" }, style = MaterialTheme.typography.bodySmall)
                }
            }
        }
        if (trip.chaperones.isNotEmpty()) {
            HorizontalDivider(); Text(tr("Chaperones").uppercase(), style = kicker(13), color = muted)
            trip.chaperones.forEach { c ->
                Row {
                    Text(c.name + (c.role?.let { " · $it" } ?: ""), modifier = Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
                    c.phone?.let { ph -> Text(ph, color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.clickable { ctx.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:$ph"))) }) }
                }
            }
        }
        ErrorText(err)
        if (trip.itinerary.isNotEmpty()) {
            HorizontalDivider(); Text(tr("Weekend plan").uppercase(), style = kicker(13), color = muted)
            trip.itinerary.forEachIndexed { i, it ->
                if (i == 0 || com.siliwafer.somossports.ui.dayOf(it.at) != com.siliwafer.somossports.ui.dayOf(trip.itinerary[i - 1].at))
                    Text(com.siliwafer.somossports.ui.dayOf(it.at).uppercase(), style = kicker(12), color = muted, modifier = Modifier.padding(top = 4.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(com.siliwafer.somossports.ui.timeOf(it.at), style = MaterialTheme.typography.bodySmall, color = muted, modifier = Modifier.padding(top = 2.dp).size(width = 64.dp, height = 18.dp))
                    Column(Modifier.weight(1f)) {
                        Text(it.title, fontWeight = FontWeight.SemiBold)
                        it.detail?.let { d -> Text(d, style = MaterialTheme.typography.bodySmall, color = muted) }
                        if (it.leaveAt != null && it.driveMinutes != null) Text(tr("Leave the hotel by {0} · about {1} min drive", com.siliwafer.somossports.ui.timeOf(it.leaveAt), it.driveMinutes),
                            style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.secondary)
                    }
                }
            }
        }
        if (vm != null && trip.travelers.isNotEmpty() && (trip.canEdit || trip.checkins.any { it.playerId in mine })) {
            HorizontalDivider(); Text(tr("Check-in").uppercase(), style = kicker(13), color = muted)
            if (trip.canEdit) {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    stages.forEach { (s, label) -> OutlinedButton(onClick = { act { vm.api.send("POST", "/trips/${trip.id}/checkins", body("stage" to s)) } }) { Text(tr("Everyone: {0}", label.lowercase())) } }
                }
                trip.travelers.forEach { p ->
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(p.name, style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f), maxLines = 1)
                        stages.forEach { (s, label) ->
                            val on = has(p.playerId, s)
                            FilterChip(selected = on, onClick = {
                                act { if (on) vm.api.send("DELETE", "/trips/${trip.id}/checkins/${p.playerId}/$s") else vm.api.send("POST", "/trips/${trip.id}/checkins", body("stage" to s, "playerIds" to listOf(p.playerId))) }
                            }, label = { Text(label.take(6), fontSize = 11.sp) })
                        }
                    }
                }
                Text(tr("Each player's parents get a notification as you tick them off."), style = MaterialTheme.typography.labelSmall, color = muted)
            } else trip.travelers.filter { it.playerId in mine }.forEach { p ->
                Text("${p.name}: ${stages.lastOrNull { has(p.playerId, it.first) }?.second ?: tr("not checked in yet")}")
            }
        }
        if (vm != null && trip.checklist.isNotEmpty()) {
            HorizontalDivider(); Text(tr("Packing list").uppercase(), style = kicker(13), color = muted)
            trip.checklist.forEach { c ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(c.label, modifier = Modifier.weight(1f))
                    c.mine.forEach { m ->
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(m.checked, { v -> act { vm.api.send("POST", "/trips/${trip.id}/checks", body("itemId" to c.id, "playerId" to m.playerId, "checked" to v)) } })
                            if (c.mine.size > 1) Text(m.name.substringBefore(' '), style = MaterialTheme.typography.labelSmall)
                        }
                    }
                    if (trip.canEdit) Text("${c.done}/${trip.travelers.size}", style = MaterialTheme.typography.labelSmall, color = muted)
                }
            }
        }
        if (vm != null && trip.canEdit) {
            HorizontalDivider(); Text(tr("Costs").uppercase(), style = kicker(13), color = muted)
            when {
                trip.chargeId != null -> Text(tr("Families have been asked to pay. See who's paid under Dues and costs."), style = MaterialTheme.typography.bodySmall, color = muted)
                asking -> {
                    OutlinedTextField(amount, { amount = it }, label = { Text(tr("Amount ($)")) }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal))
                    Row(verticalAlignment = Alignment.CenterVertically) { Checkbox(split, { split = it }); Text(tr("That's the total. It's split between the families of the {0} travelers.", trip.travelers.size), style = MaterialTheme.typography.bodySmall) }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(enabled = amount.isNotBlank(), onClick = {
                            val cents = moneyCents(amount)?.takeIf { it > 0 } ?: return@Button
                            // One tap: the form closes before the request so it can't be sent twice.
                            asking = false; charging = true
                            scope.launch { try { live = vm.api.send("POST", "/trips/${trip.id}/charge", body("amountCents" to cents, "split" to split)); err = null } catch (e: Exception) { err = e.userMessage() }; charging = false }
                        }) { Text(tr("Ask families")) }
                        TextButton(onClick = { asking = false }) { Text(tr("Cancel")) }
                    }
                }
                charging -> androidx.compose.material3.CircularProgressIndicator()
                else -> OutlinedButton(onClick = { asking = true }) { Text(tr("Request trip costs")) }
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
        } catch (e: Exception) { error = e.userMessage() }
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
        } catch (e: Exception) { error = e.userMessage() }
    }

    Column(Modifier.fillMaxSize()) {
        BackBar(if (tripId == null) tr("Plan a trip") else tr("Edit trip"), onBack) {
            TextButton(onClick = { save() }, enabled = loaded && title.isNotBlank()) { Text(if (tripId == null) tr("Post") else tr("Save")) }
        }
        ErrorText(error)
        if (!loaded) return@Column
        val roomed = rooms.flatMap { it.playerIds }.toSet()
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(title, { title = it }, label = { Text(tr("Trip name, e.g. Surf Cup weekend")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
            val pick = events.filter { java.time.Instant.parse(it.endsAt).isAfter(java.time.Instant.now().minusSeconds(86400)) || it.id in eventIds }
            if (pick.isNotEmpty()) {
                SectionLabel(tr("Events on this trip"))
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    pick.forEach { e -> FilterChip(selected = e.id in eventIds, onClick = { if (e.id in eventIds) eventIds.remove(e.id) else eventIds.add(e.id) },
                        label = { Text("${com.siliwafer.somossports.ui.dayOf(e.startsAt).substringAfter(", ")} · ${e.opponent?.let { tr("vs. {0}", it) } ?: e.title ?: trv(e.type)}") }) }
                }
            }
            SectionLabel(tr("Hotel"))
            OutlinedTextField(hotelName, { hotelName = it }, label = { Text(tr("Name")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(hotelAddress, { hotelAddress = it }, label = { Text(tr("Address")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(hotelPhone, { hotelPhone = it }, label = { Text(tr("Phone")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(checkIn, { checkIn = it }, label = { Text(tr("Check in")) }, placeholder = { Text("2026-12-08 15:00") }, singleLine = true, modifier = Modifier.weight(1f))
                OutlinedTextField(checkOut, { checkOut = it }, label = { Text(tr("Check out")) }, placeholder = { Text("2026-12-10 11:00") }, singleLine = true, modifier = Modifier.weight(1f))
            }

            SectionLabel(tr("Flights"))
            flights.forEach { f ->
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(f.airline, { f.airline = it }, label = { Text(tr("Airline")) }, singleLine = true, modifier = Modifier.weight(1f))
                            OutlinedTextField(f.number, { f.number = it }, label = { Text(tr("Flight")) }, singleLine = true, modifier = Modifier.weight(1f))
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(f.from, { f.from = it }, label = { Text(tr("From")) }, singleLine = true, modifier = Modifier.weight(1f))
                            OutlinedTextField(f.to, { f.to = it }, label = { Text(tr("To")) }, singleLine = true, modifier = Modifier.weight(1f))
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(f.departs, { f.departs = it }, label = { Text(tr("Departs")) }, placeholder = { Text("2026-12-08 17:00") }, singleLine = true, modifier = Modifier.weight(1f))
                            OutlinedTextField(f.arrives, { f.arrives = it }, label = { Text(tr("Arrives")) }, placeholder = { Text("2026-12-08 18:35") }, singleLine = true, modifier = Modifier.weight(1f))
                        }
                        OutlinedTextField(f.notes, { f.notes = it }, label = { Text(tr("Notes")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                        Row(verticalAlignment = Alignment.CenterVertically) { Text(tr("Whole team on this flight"), Modifier.weight(1f)); Switch(f.everyone, { f.everyone = it }) }
                        if (!f.everyone) FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            roster.forEach { p -> FilterChip(selected = p.playerId in f.playerIds, onClick = { if (p.playerId in f.playerIds) f.playerIds.remove(p.playerId) else f.playerIds.add(p.playerId) }, label = { Text(p.name) }) }
                        }
                        TextButton(onClick = { flights.remove(f) }) { Text(tr("Remove flight"), color = MaterialTheme.colorScheme.error) }
                    }
                }
            }
            OutlinedButton(onClick = { flights.add(FlightDraft(key(), "", "", "", "", "", "", "", true, emptyList())) }) { Text(tr("+ Add a flight")) }

            SectionLabel(tr("Rooms"))
            rooms.forEach { r ->
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(r.name, { r.name = it }, label = { Text(tr("Room")) }, singleLine = true, modifier = Modifier.weight(1f))
                            OutlinedTextField(r.chaperone, { r.chaperone = it }, label = { Text(tr("Chaperone")) }, singleLine = true, modifier = Modifier.weight(1f))
                        }
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            roster.filter { it.playerId in r.playerIds || it.playerId !in roomed }.forEach { p ->
                                FilterChip(selected = p.playerId in r.playerIds, onClick = { if (p.playerId in r.playerIds) r.playerIds.remove(p.playerId) else r.playerIds.add(p.playerId) }, label = { Text(p.name) })
                            }
                        }
                        TextButton(onClick = { rooms.remove(r) }) { Text(tr("Remove room"), color = MaterialTheme.colorScheme.error) }
                    }
                }
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedButton(onClick = { rooms.add(RoomDraft(key(), tr("Room {0}", rooms.size + 1), "", emptyList())) }) { Text(tr("+ Add a room")) }
                if (rooms.isNotEmpty() && roster.size > roomed.size) Text(trn(roster.size - roomed.size, "1 not in a room yet", "{0} not in a room yet"), style = MaterialTheme.typography.bodySmall)
            }

            SectionLabel(tr("Chaperones"))
            chaperones.forEach { c ->
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(c.name, { c.name = it }, label = { Text(tr("Name")) }, singleLine = true, modifier = Modifier.weight(1f))
                    OutlinedTextField(c.phone, { c.phone = it }, label = { Text(tr("Phone")) }, singleLine = true, modifier = Modifier.weight(1f))
                    OutlinedTextField(c.role, { c.role = it }, label = { Text(tr("Role")) }, singleLine = true, modifier = Modifier.weight(1f))
                }
            }
            OutlinedButton(onClick = { chaperones.add(ChaperoneDraft("", "", "")) }) { Text(tr("+ Add a chaperone")) }

            OutlinedTextField(notes, { notes = it }, label = { Text(tr("Notes for families")) }, modifier = Modifier.fillMaxWidth(), minLines = 2)
            Text(tr("Saving notifies the team."), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (tripId != null) TextButton(onClick = { confirmDelete = true }) { Text(tr("Delete trip"), color = MaterialTheme.colorScheme.error) }
        }
    }
    if (confirmDelete) AlertDialog(
        onDismissRequest = { confirmDelete = false },
        title = { Text(tr("Delete this trip?")) },
        text = { Text(tr("Families won't see the hotel, rooms or flights any more.")) },
        confirmButton = { TextButton(onClick = { scope.launch { try { vm.api.call("DELETE", "/trips/$tripId"); onBack() } catch (e: Exception) { error = e.userMessage() } } }) { Text(tr("Delete"), color = MaterialTheme.colorScheme.error) } },
        dismissButton = { TextButton(onClick = { confirmDelete = false }) { Text(tr("Cancel")) } },
    )
}

// ---------- Event: trip and scouts ----------

@Composable
fun EventTravel(vm: AppViewModel, e: com.siliwafer.somossports.data.EventDetail, onTrip: (String?) -> Unit) {
    var trip by remember { mutableStateOf<Trip?>(null) }
    var scouts by remember { mutableStateOf<List<Scout>>(emptyList()) }
    var canEdit by remember { mutableStateOf(false) }
    var adding by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    LaunchedEffect(e.id) {
        trip = runCatching { vm.api.get<TripEnvelope>("/events/${e.id}/trip").trip }.getOrNull()
        runCatching { vm.api.get<ScoutList>("/events/${e.id}/scouts") }.getOrNull()?.let { scouts = it.scouts; canEdit = it.canEdit }
    }
    trip?.let { t -> Card(Modifier.fillMaxWidth()) { Column(Modifier.padding(14.dp)) { TripCard(t, e.players.map { it.id }, vm) { onTrip(t.id) } } } }
    if (trip == null && e.canManage && !e.isCancelled && (e.travel || e.homeAway == "away" || e.type == "tournament" || e.type == "expo")) {
        OutlinedButton(onClick = { onTrip(null) }) { Text(tr("✈ Plan a trip")) }
    }
    if (e.canManage && !e.isCancelled && e.type != "practice") RosterEmailButton(vm, e.id)
    if (scouts.isNotEmpty() || canEdit) {
        SectionLabel(tr("Scouts coming") + if (scouts.isEmpty()) "" else " · ${scouts.size}")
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
                            Text(tr("Remove"), color = MaterialTheme.colorScheme.error)
                        }
                    }
                }
                if (scouts.isEmpty()) Text(tr("Know which colleges or clubs are sending someone? Add them so players know who's watching."),
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                if (canEdit) OutlinedButton(onClick = { adding = true }) { Text(tr("+ Add a scout")) }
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
            title = { Text(tr("Add a scout")) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedTextField(name, { name = it }, label = { Text(tr("Name")) }, singleLine = true)
                    OutlinedTextField(org, { org = it }, label = { Text(tr("School or club")) }, singleLine = true)
                    OutlinedTextField(title, { title = it }, label = { Text(tr("Title")) }, singleLine = true)
                    OutlinedTextField(email, { email = it }, label = { Text(tr("Email")) }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email))
                    OutlinedTextField(notes, { notes = it }, label = { Text(tr("Notes")) })
                    ErrorText(err)
                }
            },
            confirmButton = {
                Button(enabled = name.isNotBlank(), onClick = {
                    scope.launch {
                        try {
                            scouts = vm.api.send<ScoutList>("POST", "/events/${e.id}/scouts", body("name" to name, "organization" to org, "title" to title, "email" to email, "notes" to notes)).scouts
                            adding = false
                        } catch (ex: Exception) { err = ex.userMessage() }
                    }
                }) { Text(tr("Add")) }
            },
            dismissButton = { TextButton(onClick = { adding = false }) { Text(tr("Cancel")) } },
        )
    }
}

// ---------- Recruiting links ----------

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ShareLinksSection(vm: AppViewModel, playerId: String, firstName: String) {
    var links by remember { mutableStateOf<List<com.siliwafer.somossports.data.ProfileLink>>(emptyList()) }
    var scouts by remember { mutableStateOf<List<com.siliwafer.somossports.data.ScoutOption>>(emptyList()) }
    var clips by remember { mutableStateOf<List<com.siliwafer.somossports.data.ShareableClip>>(emptyList()) }
    var creating by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    suspend fun load() { links = runCatching { vm.api.get<List<com.siliwafer.somossports.data.ProfileLink>>("/players/$playerId/share-links") }.getOrDefault(emptyList()) }
    LaunchedEffect(playerId) {
        load()
        scouts = runCatching { vm.api.get<List<com.siliwafer.somossports.data.ScoutOption>>("/players/$playerId/scouts") }.getOrDefault(emptyList())
        clips = runCatching { vm.api.get<List<com.siliwafer.somossports.data.ShareableClip>>("/players/$playerId/shareable-clips") }.getOrDefault(emptyList())
    }
    SectionLabel(tr("Shared with scouts"))
    links.forEach { l ->
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(l.recipientName + (l.recipientOrg?.let { " · $it" } ?: ""), fontWeight = FontWeight.SemiBold)
                Text(if (!l.active) tr("Turned off") else if (l.views > 0) tr("Opened {0} time{1}", l.views, if (l.views == 1) "" else "s") else tr("Not opened yet"),
                    style = MaterialTheme.typography.bodySmall, color = if (l.views > 0 && l.active) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (l.active) {
                TextButton(onClick = { ctx.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, l.url), tr("Send link"))) }) { Text(tr("Send")) }
                TextButton(onClick = { scope.launch { runCatching { vm.api.call("DELETE", "/share-links/${l.id}") }; load() } }) { Text(tr("Turn off"), color = MaterialTheme.colorScheme.error) }
            }
        }
    }
    Text(tr("A private link to {0}'s profile, stats and highlights. You'll see when it's opened.", firstName), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    OutlinedButton(onClick = { creating = true }) { Text(tr("Share {0}'s profile with a scout", firstName)) }

    if (creating) {
        var scoutId by remember { mutableStateOf("") }
        var name by remember { mutableStateOf("") }
        var org by remember { mutableStateOf("") }
        var email by remember { mutableStateOf("") }
        var note by remember { mutableStateOf("") }
        val include = remember { mutableStateListOf("photo", "school", "grad", "gpa", "stats", "clips") }
        val clipIds = remember { mutableStateListOf<String>() }
        var err by remember { mutableStateOf<String?>(null) }
        AlertDialog(
            onDismissRequest = { creating = false },
            title = { Text(tr("Share with a scout")) },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    if (scouts.isNotEmpty()) FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        scouts.forEach { s -> FilterChip(selected = scoutId == s.id, onClick = { scoutId = s.id; name = s.name; org = s.organization.orEmpty(); email = s.email.orEmpty() }, label = { Text(s.organization ?: s.name) }) }
                    }
                    OutlinedTextField(name, { name = it }, label = { Text(tr("Name")) }, singleLine = true)
                    OutlinedTextField(org, { org = it }, label = { Text(tr("School or club")) }, singleLine = true)
                    OutlinedTextField(email, { email = it }, label = { Text(tr("Email (we'll send the link)")) }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email))
                    Text(tr("Include"), style = MaterialTheme.typography.labelLarge)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf("photo" to tr("Photo"), "school" to tr("School"), "grad" to tr("Graduation"), "gpa" to "GPA", "stats" to tr("Stats"), "clips" to tr("Highlights"), "email" to tr("Email"), "phone" to tr("Phone"), "instagram" to "Instagram").forEach { (k, label) ->
                            FilterChip(selected = k in include, onClick = { if (k in include) include.remove(k) else include.add(k) }, label = { Text(label) })
                        }
                    }
                    if ("clips" in include) clips.forEach { c ->
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(c.id in clipIds, { if (it) clipIds.add(c.id) else clipIds.remove(c.id) })
                            Text("${c.title} · ${c.eventLabel}", style = MaterialTheme.typography.bodySmall)
                        }
                    }
                    OutlinedTextField(note, { note = it }, label = { Text(tr("Note")) })
                    ErrorText(err)
                }
            },
            confirmButton = {
                Button(enabled = name.isNotBlank(), onClick = {
                    scope.launch {
                        try {
                            vm.api.call("POST", "/players/$playerId/share-links", body("scoutId" to scoutId.ifEmpty { null }, "recipientName" to name, "recipientOrg" to org,
                                "recipientEmail" to email, "note" to note, "include" to include.toList(), "clipIds" to clipIds.toList()))
                            creating = false; load()
                        } catch (e: Exception) { err = e.userMessage() }
                    }
                }) { Text(tr("Create")) }
            },
            dismissButton = { TextButton(onClick = { creating = false }) { Text(tr("Cancel")) } },
        )
    }
}

// ---------- Roster sheet by email ----------

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun RosterEmailButton(vm: AppViewModel, eventId: String) {
    var open by remember { mutableStateOf(false) }
    var sent by remember { mutableStateOf<Int?>(null) }
    OutlinedButton(onClick = { open = true }) { Text(sent?.let { tr("Roster sent to {0}", it) } ?: tr("Email the roster")) }
    if (open) {
        var to by remember { mutableStateOf("") }
        var note by remember { mutableStateOf("") }
        val fields = remember { mutableStateListOf("position") }
        var err by remember { mutableStateOf<String?>(null) }
        val scope = rememberCoroutineScope()
        AlertDialog(
            onDismissRequest = { open = false },
            title = { Text(tr("Email the roster")) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedTextField(to, { to = it }, label = { Text(tr("To (comma-separated)")) }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email))
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf("position" to tr("Position"), "photo" to tr("Photo"), "birthdate" to tr("Birthday"), "school" to tr("School"), "grad" to tr("Graduation")).forEach { (k, label) ->
                            FilterChip(selected = k in fields, onClick = { if (k in fields) fields.remove(k) else fields.add(k) }, label = { Text(label) })
                        }
                    }
                    OutlinedTextField(note, { note = it }, label = { Text(tr("Note")) }, singleLine = true)
                    Text(tr("The PDF has jersey numbers and names, plus what you pick. Replies come to you."), style = MaterialTheme.typography.bodySmall)
                    ErrorText(err)
                }
            },
            confirmButton = {
                Button(enabled = to.isNotBlank(), onClick = {
                    scope.launch {
                        try {
                            sent = vm.api.send<com.siliwafer.somossports.data.SentCount>("POST", "/events/$eventId/roster-email", body("to" to to, "note" to note, "fields" to fields.toList())).sent
                            open = false
                        } catch (e: Exception) { err = e.userMessage() }
                    }
                }) { Text(tr("Send")) }
            },
            dismissButton = { TextButton(onClick = { open = false }) { Text(tr("Cancel")) } },
        )
    }
}
