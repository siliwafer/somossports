@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)

package com.siliwafer.somossports.ui.screens

import com.siliwafer.somossports.ui.trv
import com.siliwafer.somossports.ui.trn
import com.siliwafer.somossports.ui.L10n

import com.siliwafer.somossports.ui.tr

import android.Manifest
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.siliwafer.somossports.data.CheckoutUrl
import com.siliwafer.somossports.data.DriveTime
import com.siliwafer.somossports.data.NeedsAnswer
import com.siliwafer.somossports.data.Sport
import com.siliwafer.somossports.data.TodayEvent
import com.siliwafer.somossports.data.TodayResponse
import com.siliwafer.somossports.data.body
import com.siliwafer.somossports.data.money
import com.siliwafer.somossports.data.summary
import androidx.compose.animation.core.animateFloat
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.draw.alpha
import com.siliwafer.somossports.push.LeaveAlarm
import com.siliwafer.somossports.ui.AppViewModel
import com.siliwafer.somossports.ui.Display
import com.siliwafer.somossports.ui.components.ErrorText
import com.siliwafer.somossports.ui.components.SectionLabel
import com.siliwafer.somossports.ui.components.*
import com.siliwafer.somossports.ui.Tl
import androidx.compose.foundation.lazy.items
import com.siliwafer.somossports.ui.hex
import com.siliwafer.somossports.ui.kicker
import com.siliwafer.somossports.ui.timeOf
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/** Today: what's on, who's live, what needs you, games you ref, when to leave. In organizer mode, the organization's day. */
@Composable
fun TodayScreen(
    vm: AppViewModel, onEvent: (String) -> Unit, onVideo: (String) -> Unit, onRefs: () -> Unit, onSubs: () -> Unit, onMe: () -> Unit,
    onForm: (String, String?) -> Unit, onPayments: () -> Unit, onOrg: (String) -> Unit, onChat: (String) -> Unit,
    onRoute: (String) -> Unit = {},
) {
    if (vm.orgMode.isNotEmpty()) { OrgTodayScreen(vm, vm.orgMode, onOrg, onChat); return }
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var today by remember { mutableStateOf<TodayResponse?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var kid by remember { mutableStateOf("") }
    val answered = remember { mutableStateMapOf<String, String>() }
    val drives = remember { mutableStateMapOf<String, DriveTime?>() }
    var locating by remember { mutableStateOf(false) }
    val prefs = remember { context.getSharedPreferences("somossports", 0) }
    var hideSetup by remember { mutableStateOf(prefs.getBoolean("hideSetup", false)) }
    suspend fun load() {
        val start = LocalDate.now().atStartOfDay(ZoneId.systemDefault()).toInstant()
        // Midnight to midnight on the calendar (a daylight-saving day is 23 or 25 hours).
        val end = LocalDate.now().plusDays(1).atStartOfDay(ZoneId.systemDefault()).toInstant()
        try {
            today = vm.api.get<TodayResponse>("/today?from=$start&to=$end").also { vm.needs = it.needs }; error = null
            today?.let { t -> LeaveAlarm.reconcile(context, t.events.map { Triple(it.id, it.status != "scheduled", it.startsAt) }) }
        } catch (e: Exception) { error = e.userMessage() }
    }
    LaunchedEffect(Unit) { while (true) { load(); delay(30_000) } }

    fun driveTimes(events: List<TodayEvent>) = scope.launch {
        locating = true
        val here = LeaveAlarm.location(context)
        val q = here?.let { "?lat=${it.latitude}&lng=${it.longitude}" } ?: ""
        for (e in events.filter { it.status == "scheduled" && Instant.parse(it.startsAt).isAfter(Instant.now()) }) {
            val d = runCatching { vm.api.get<DriveTime?>("/events/${e.id}/drive$q") }.getOrNull()
            drives[e.id] = d
            if (d != null) LeaveAlarm.schedule(context, d, e.displayTitle, e.startsAt)
        }
        locating = false
    }
    // What needs you sits behind the "!" in the top bar, in a sheet.
    val needs = today?.needs.orEmpty().filter { kid.isEmpty() || it.playerId == null || it.playerId == kid }
    var showNeeds by remember { mutableStateOf(false) }
    if (showNeeds) NeedsSheet(vm, kid, onDismiss = { showNeeds = false; scope.launch { load() } }) { n ->
        showNeeds = false
        when (n.kind) {
            "form" -> n.id.split(":").let { onForm(it[0], it.getOrNull(1)) }
            "ref_request" -> onRefs()
            "sub_offer" -> n.eventId?.let(onEvent)
            "report" -> onChat("reports")
            "family_link" -> onRoute("link/" + n.id.removePrefix("link:"))
            "families" -> onRoute("families/" + n.id.removePrefix("families:"))
            // Join requests, registrations, free agents and the rest open their own page.
            else -> routeForPath(n.href)?.let(onRoute) ?: onMe()
        }
    }
    val askLocation = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { today?.let { driveTimes(it.events) } }

    // Answers given from the cards, until the next refresh brings them back from the server.
    val rsvps = remember { mutableStateMapOf<String, String>() }
    fun rsvpable(e: TodayEvent) = e.players.filter { it.canRsvp && (kid.isEmpty() || it.id == kid) }
    fun answer(e: TodayEvent) = rsvpable(e).singleOrNull()?.let { p -> rsvps["${e.id}:${p.id}"] ?: p.rsvp }
    fun setRsvp(e: TodayEvent, status: String) {
        val p = rsvpable(e).firstOrNull() ?: return
        scope.launch {
            try {
                vm.api.call("PUT", "/events/${e.id}/rsvps/${p.id}", body("status" to status))
                rsvps["${e.id}:${p.id}"] = status
                vm.needs = vm.needs.filter { !(it.kind == "rsvp" && it.eventId == e.id && it.playerId == p.id) }
            } catch (x: Exception) { error = x.userMessage() }
        }
    }
    val leave = { askLocation.launch(Manifest.permission.ACCESS_COARSE_LOCATION) }
    val now = Instant.now()

    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
        item {
            PageHeader(tr("Today"), LocalDate.now().let { d ->
                DateTimeFormatter.ofPattern("EEE", L10n.locale).format(d) + " · " + DateTimeFormatter.ofPattern(if (L10n.language == "zh") "M月d日" else "MMM d", L10n.locale).format(d)
            }) {
                OrgModeMenu(vm)
                HeaderButton("inbox", tr("Needs you"), badge = needs.size) { showNeeds = true }
            }
        }
        item { ErrorText(error) }
        val t = today ?: return@LazyColumn
        if (t.kids.size > 1) item {
            Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(top = 10.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                KidChip(tr("Everyone"), null, kid.isEmpty()) { kid = "" }
                t.kids.forEach { k -> KidChip(k.firstName, hex(k.color), kid == k.id) { kid = if (kid == k.id) "" else k.id } }
            }
        }
        val setup = vm.roles?.setup.orEmpty()
        if (!hideSetup && setup.any { !it.done }) {
            item {
                Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp, top = 22.dp), verticalAlignment = Alignment.CenterVertically) {
                    SectionCaps(tr("Getting started"), modifier = Modifier.weight(1f))
                    TextButton(onClick = { hideSetup = true; prefs.edit().putBoolean("hideSetup", true).apply() }) { Text(tr("Hide this").uppercase(), style = kicker(15), color = Tl.accentText) }
                }
            }
            item { CardStack(Modifier.padding(horizontal = 16.dp)) { setup.forEachIndexed { i, st -> if (i > 0) CardDivider(); Box(Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) { SetupRow(st) } } } }
        }
        if (t.liveNow.isNotEmpty()) {
            item { SectionCaps(tr("Live now"), t.liveNow.size, Modifier.padding(start = 16.dp, top = 22.dp, bottom = 10.dp)) }
            item {
                CardStack(Modifier.padding(horizontal = 16.dp)) {
                    t.liveNow.forEachIndexed { i, s ->
                        if (i > 0) CardDivider()
                        Row(Modifier.fillMaxWidth().clickable { onVideo(s.eventId) }.padding(14.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                            IconTile("live", tint = Color(0xFFE11D48))
                            Column(Modifier.weight(1f)) {
                                Text(s.title, fontWeight = FontWeight.SemiBold, color = Tl.text)
                                Text(tr("{0} is streaming · since {1}", s.startedBy ?: tr("Someone"), timeOf(s.startedAt)), style = MaterialTheme.typography.bodyMedium, color = Tl.muted)
                            }
                            Chevron()
                        }
                    }
                }
            }
        }
        val events = t.events.filter { e -> kid.isEmpty() || e.players.any { it.id == kid } }
        val next = events.firstOrNull { it.status != "cancelled" && Instant.parse(it.endsAt).isAfter(now) }
        val later = events.filter { it.id != next?.id && Instant.parse(it.endsAt).isAfter(now) }
        val earlier = events.filter { it.id != next?.id && !Instant.parse(it.endsAt).isAfter(now) }
        fun tagOf(e: TodayEvent): Pair<String, Color> {
            val ps = e.players.filter { kid.isEmpty() || it.id == kid }
            val what = if (e.type == "game") Sport.of(e.sport).game else tr(e.type.replaceFirstChar { it.uppercase() })
            return (listOfNotNull(ps.joinToString(" & ") { it.firstName }.ifEmpty { null }, what).joinToString(" · ")) to hex(ps.firstOrNull()?.color ?: e.teamColor)
        }
        // Ticketed events today you can scan for: staff can be players too, so they show here.
        if (t.scanEvents.isNotEmpty()) {
            item { SectionCaps(tr("Scanning tickets"), modifier = Modifier.padding(start = 16.dp, top = 22.dp, bottom = 10.dp)) }
            item {
                CardStack(Modifier.padding(horizontal = 16.dp)) {
                    t.scanEvents.forEachIndexed { i, s ->
                        if (i > 0) CardDivider()
                        Row(Modifier.fillMaxWidth().clickable { onRoute("scan/${s.id}?title=${android.net.Uri.encode(s.title)}") }.padding(14.dp),
                            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                            IconTile("ticket")
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                SlantTag(s.orgName)
                                Text(s.title, fontWeight = FontWeight.SemiBold, color = Tl.text)
                                Text(listOfNotNull(timeOf(s.startsAt), s.venueName, tr("{0} of {1} in", s.checkedIn, s.sold),
                                    if (s.parkingSold > 0) tr("{0} of {1} cars", s.parkingIn, s.parkingSold) else null).joinToString(" · "),
                                    style = MaterialTheme.typography.bodyMedium, color = Tl.muted)
                            }
                            BlockButton(tr("Scan"), kind = BlockKind.Primary, onClick = { onRoute("scan/${s.id}?title=${android.net.Uri.encode(s.title)}") })
                        }
                    }
                }
            }
        }
        next?.let { e ->
            item(key = "next") {
                val (tag, color) = tagOf(e)
                val happening = now.isAfter(Instant.parse(e.startsAt))
                val canLeave = Instant.parse(e.startsAt).isAfter(now) && e.locationName != null
                Column(Modifier.padding(horizontal = 16.dp).padding(top = 22.dp).fillMaxWidth().card().kitStripes(Tl.stripe).padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    Row(Modifier.padding(start = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        SlantTag(if (happening) tr("On now") else tr("Next up"), solid = true)
                        SlantTag(tag, color)
                        if (e.asSub) SlantTag(tr("Subbing"), plain = true)
                    }
                    Row(Modifier.fillMaxWidth().clickable { onEvent(e.id) }, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                        TimeTile(e.startsAt)
                        Column(Modifier.weight(1f)) {
                            Text(e.displayTitle, style = MaterialTheme.typography.titleMedium, color = Tl.text)
                            Text(e.locationName ?: tr("Location TBD"), style = MaterialTheme.typography.bodyMedium, color = Tl.muted)
                        }
                    }
                    if (rsvpable(e).isNotEmpty() || canLeave) Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        if (rsvpable(e).isNotEmpty()) RsvpButton(rsvpable(e).size, answer(e), BlockKind.Primary, Modifier.weight(1f), onOpen = { onEvent(e.id) }) { setRsvp(e, it) }
                        if (canLeave) BlockButton(if (locating) tr("Checking the drive…") else tr("When to leave"), Modifier.weight(1f), BlockKind.Secondary, icon = "navigate", enabled = !locating, onClick = leave)
                    }
                    EventExtras(e, drives[e.id])
                }
            }
        }
        listOf(tr("Later today") to later, tr("Earlier today") to earlier).forEach { (label, list) ->
            if (list.isNotEmpty()) {
                item { SectionCaps(label, modifier = Modifier.padding(start = 16.dp, top = 22.dp, bottom = 10.dp)) }
                items(list, key = { it.id }) { e ->
                    val (tag, color) = tagOf(e)
                    val past = list === earlier
                    val cx = e.status == "cancelled"
                    Column(Modifier.padding(horizontal = 16.dp, vertical = 5.dp).fillMaxWidth().card().alpha(if (past) 0.7f else 1f).padding(12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                            Row(Modifier.weight(1f).clickable { onEvent(e.id) }, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                                TimeTile(e.startsAt, 72.dp, 78.dp, 29)
                                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Box(Modifier.padding(start = 3.dp)) { SlantTag(tag, color) }
                                    Text(e.displayTitle, style = MaterialTheme.typography.titleMedium, color = if (cx) Tl.muted else Tl.text,
                                        textDecoration = if (cx) androidx.compose.ui.text.style.TextDecoration.LineThrough else null)
                                    Text(if (cx) tr("Cancelled") else e.locationName ?: tr("Location TBD"), style = MaterialTheme.typography.bodyMedium, color = Tl.muted)
                                }
                            }
                            if (!past && !cx && rsvpable(e).isNotEmpty()) RsvpButton(rsvpable(e).size, answer(e), BlockKind.Outline, onOpen = { onEvent(e.id) }) { setRsvp(e, it) }
                        }
                        EventExtras(e, drives[e.id])
                    }
                }
            }
        }
        if (events.isEmpty() && t.scanEvents.isEmpty()) item {
            Text(tr("No events today. Rest and reset"), color = Tl.muted, textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                modifier = Modifier.padding(horizontal = 16.dp).padding(top = 22.dp).fillMaxWidth().card().padding(vertical = 36.dp))
        }
        if (t.refGames.isNotEmpty()) {
            item { SectionCaps(tr("You're reffing"), modifier = Modifier.padding(start = 16.dp, top = 22.dp, bottom = 10.dp)) }
            item {
                CardStack(Modifier.padding(horizontal = 16.dp)) {
                    t.refGames.forEachIndexed { i, g ->
                        if (i > 0) CardDivider()
                        Row(Modifier.fillMaxWidth().clickable(onClick = onRefs).padding(14.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                            IconTile("whistle")
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                SlantTag(listOfNotNull(Sport.of(g.sport).label, trv(g.role), if (g.status == "requested") tr("needs your answer") else null).joinToString(" · "))
                                Text(g.title, fontWeight = FontWeight.SemiBold, color = Tl.text)
                                Text("${timeOf(g.startsAt)} · ${g.locationName ?: ""}", style = MaterialTheme.typography.bodyMedium, color = Tl.muted)
                            }
                            Chevron()
                        }
                    }
                }
            }
        }
        if (t.openSubRequests > 0) item {
            Row(Modifier.padding(horizontal = 16.dp).padding(top = 22.dp).fillMaxWidth().card().clickable(onClick = onSubs).padding(14.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                IconTile("hand")
                Column(Modifier.weight(1f)) {
                    Text(trn(t.openSubRequests, "1 team needs subs", "{0} teams need subs"), style = MaterialTheme.typography.titleMedium, color = Tl.text)
                    Text(tr("This week · tap to volunteer"), style = MaterialTheme.typography.bodyMedium, color = Tl.muted)
                }
                Chevron()
            }
        }
    }
}

/** RSVP: a menu for one kid, the event for several, the answer once given (tap to change). */
@Composable
private fun RsvpButton(players: Int, answer: String?, kind: BlockKind, modifier: Modifier = Modifier, onOpen: () -> Unit, onAnswer: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    val fill = if (kind == BlockKind.Outline) Modifier else Modifier.fillMaxWidth()
    Box(modifier) {
        if (answer != null) {
            BlockButton(com.siliwafer.somossports.ui.rsvpLabel(answer), fill, if (kind == BlockKind.Outline) BlockKind.Outline else BlockKind.Secondary,
                color = when (answer) { "yes" -> Tl.going; "no" -> Tl.out; else -> Tl.maybe }, icon = if (answer == "yes") "check" else if (answer == "no") "x" else "clock") { open = true }
        } else {
            BlockButton(tr("RSVP"), fill, kind) { if (players > 1) onOpen() else open = true }
        }
        DropdownMenu(open, { open = false }) {
            DropdownMenuItem(text = { Text(tr("Going")) }, onClick = { open = false; onAnswer("yes") })
            DropdownMenuItem(text = { Text(tr("Maybe")) }, onClick = { open = false; onAnswer("maybe") })
            DropdownMenuItem(text = { Text(tr("Can't go")) }, onClick = { open = false; onAnswer("no") })
        }
    }
}

/** Score, drive time and video, under an event when there are any. */
@Composable
private fun EventExtras(e: TodayEvent, drive: DriveTime?) {
    val now = Instant.now()
    e.score?.let { s ->
        Text("${if (s.isLive) tr("● Live") else tr("Final")} · ${s.us}–${s.them}${if (s.isLive) s.period?.let { " · " + tr(it) } ?: "" else ""}".uppercase(),
            style = kicker(16), color = if (s.isLive) Color(0xFFE11D48) else Tl.text)
    }
    drive?.let { d ->
        val leave = Instant.parse(d.leaveAt)
        Text("🚗 " + d.summary(), fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.bodyMedium,
            color = if (d.minutes <= com.siliwafer.somossports.data.LONG_DRIVE_MINUTES && leave.epochSecond - now.epochSecond < 900) Tl.maybe else Tl.accentText)
    }
    val bits = listOfNotNull(
        if (e.liveStreams > 0) tr("● Live ({0})", e.liveStreams) else null,
        if (e.canGoLive) tr("You can go live") else null,
        if (e.recordings > 0) tr("Video ({0})", e.recordings) else null,
    )
    if (bits.isNotEmpty()) Text(bits.joinToString("  ·  "), style = MaterialTheme.typography.labelMedium, color = Tl.accentText, fontWeight = FontWeight.Bold)
}

@Composable
private fun NeedCard(n: NeedsAnswer, answered: String?, onRsvp: (String) -> Unit, onPay: () -> Unit, onOpen: () -> Unit) {
    TodayCard(n.color?.let { hex(it) } ?: MaterialTheme.colorScheme.outlineVariant, Modifier) {
        Text(if (n.kind == "rsvp") n.detail else n.title, fontWeight = FontWeight.SemiBold)
        val sub = if (n.kind == "rsvp") "${n.title} · ${n.startsAt?.let { dayTime(it) } ?: ""}" else n.detail + (n.startsAt?.let { " · " + dayTime(it).substringBeforeLast(',').let { d -> if (n.kind == "payment") tr("due {0}", d) else d } } ?: "")
        Text(sub, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
            when (n.kind) {
                "rsvp" -> if (answered != null) Text(when (answered) { "yes" -> tr("Going"); "no" -> tr("Can't go"); else -> tr("Maybe") }, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
                    else {
                        Button(onClick = { onRsvp("yes") }) { Text(tr("Going")) }
                        OutlinedButton(onClick = { onRsvp("no") }) { Text(tr("Can't")) }
                        TextButton(onClick = { onRsvp("maybe") }) { Text(tr("Maybe")) }
                    }
                "payment" -> Button(onClick = onPay) { Text(tr("Pay {0}", money(n.amountCents ?: 0))) }
                "form" -> OutlinedButton(onClick = onOpen) { Text(tr("Fill in and sign")) }
                else -> OutlinedButton(onClick = onOpen) { Text(tr("Open")) }
            }
        }
    }
}

@Composable
private fun TodayCard(stripe: Color, modifier: Modifier, content: @Composable () -> Unit) {
    Card(modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)) {
        Row(Modifier.padding(12.dp).height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(Modifier.width(5.dp).fillMaxHeight().background(stripe))
            Column(verticalArrangement = Arrangement.spacedBy(3.dp)) { content() }
        }
    }
}

/**
 * RSVPs, payments, forms and requests waiting on you, answered right here. Opened from the "!" on
 * Today and from Needs you on Me. [onOpen] goes to the screen for items answered elsewhere.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NeedsSheet(vm: AppViewModel, kid: String = "", onDismiss: () -> Unit, onOpen: (NeedsAnswer) -> Unit) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val answered = remember { mutableStateMapOf<String, String>() }
    var error by remember { mutableStateOf<String?>(null) }
    // Answered RSVPs stay in the list, marked, while the sheet is open.
    val shown = remember { mutableStateListOf<NeedsAnswer>() }
    fun fill() {
        val current = vm.needs.filter { kid.isEmpty() || it.playerId == null || it.playerId == kid }
        val keep = shown.filter { s -> answered[s.id] != null && current.none { it.id == s.id } }
        shown.clear(); shown.addAll(current + keep)
    }
    LaunchedEffect(Unit) { fill(); vm.refreshNeeds(); fill() }
    ModalBottomSheet(onDismissRequest = onDismiss) {
        Text(tr("Needs you"), fontFamily = com.siliwafer.somossports.ui.Display, fontWeight = FontWeight.Bold, fontSize = 22.sp, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp))
        ErrorText(error)
        if (shown.isEmpty()) Text(tr("You're all caught up"), Modifier.padding(16.dp))
        LazyColumn(Modifier.fillMaxWidth().padding(bottom = 24.dp)) {
            items(shown.toList(), key = { "need" + it.id }) { n ->
                NeedCard(n, answered[n.id],
                    onRsvp = { status -> scope.launch { try { vm.api.call("PUT", "/events/${n.eventId}/rsvps/${n.playerId}", body("status" to status)); answered[n.id] = status; vm.needs = vm.needs.filter { it.id != n.id } } catch (e: Exception) { error = e.userMessage() } } },
                    onPay = { scope.launch { try { val c: CheckoutUrl = vm.api.send("POST", "/payments/${n.id}/checkout"); context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(vm.absolute(c.url)))); vm.refreshNeeds() } catch (e: Exception) { error = e.userMessage() } } },
                    onOpen = { onOpen(n) })
            }
        }
    }
}
