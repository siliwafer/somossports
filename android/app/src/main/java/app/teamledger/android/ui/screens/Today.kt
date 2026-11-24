@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)

package app.teamledger.android.ui.screens

import app.teamledger.android.ui.trv
import app.teamledger.android.ui.trn
import app.teamledger.android.ui.L10n

import app.teamledger.android.ui.tr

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
import app.teamledger.android.data.CheckoutUrl
import app.teamledger.android.data.DriveTime
import app.teamledger.android.data.NeedsAnswer
import app.teamledger.android.data.Sport
import app.teamledger.android.data.TodayEvent
import app.teamledger.android.data.TodayResponse
import app.teamledger.android.data.body
import app.teamledger.android.data.money
import app.teamledger.android.data.summary
import androidx.compose.animation.core.animateFloat
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.draw.alpha
import app.teamledger.android.push.LeaveAlarm
import app.teamledger.android.ui.AppViewModel
import app.teamledger.android.ui.Display
import app.teamledger.android.ui.components.ErrorText
import app.teamledger.android.ui.components.SectionLabel
import app.teamledger.android.ui.hex
import app.teamledger.android.ui.kicker
import app.teamledger.android.ui.timeOf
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
    val prefs = remember { context.getSharedPreferences("teamledger", 0) }
    var hideSetup by remember { mutableStateOf(prefs.getBoolean("hideSetup", false)) }
    suspend fun load() {
        val start = LocalDate.now().atStartOfDay(ZoneId.systemDefault()).toInstant()
        try { today = vm.api.get<TodayResponse>("/today?from=$start&to=${start.plusSeconds(86400)}").also { vm.needs = it.needs }; error = null } catch (e: Exception) { error = e.userMessage() }
    }
    LaunchedEffect(Unit) { while (true) { load(); delay(30_000) } }

    fun driveTimes(events: List<TodayEvent>) = scope.launch {
        locating = true
        val here = LeaveAlarm.location(context)
        val q = here?.let { "?lat=${it.latitude}&lng=${it.longitude}" } ?: ""
        for (e in events.filter { it.status == "scheduled" && Instant.parse(it.startsAt).isAfter(Instant.now()) }) {
            val d = runCatching { vm.api.get<DriveTime?>("/events/${e.id}/drive$q") }.getOrNull()
            drives[e.id] = d
            if (d != null) LeaveAlarm.schedule(context, d, e.displayTitle)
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
            else -> onMe()
        }
    }
    val askLocation = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { today?.let { driveTimes(it.events) } }

    Column(Modifier.fillMaxSize()) {
        TopAppBar(title = { Text(DateTimeFormatter.ofPattern(if (L10n.language == "zh") "M月d日 EEEE" else if (L10n.language == "es") "EEEE, d 'de' MMMM" else "EEEE, MMMM d", L10n.locale).format(LocalDate.now()), fontWeight = FontWeight.Bold) }, actions = {
            if (needs.isNotEmpty()) NeedsButton(needs.size) { showNeeds = true }
            OrgModeMenu(vm)
        })
        LazyColumn(Modifier.fillMaxSize()) {
            item { ErrorText(error) }
            val t = today ?: return@LazyColumn
            if (t.kids.size > 1) item {
                Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    FilterChip(kid.isEmpty(), { kid = "" }, label = { Text(tr("Everyone")) })
                    t.kids.forEach { k -> FilterChip(kid == k.id, { kid = if (kid == k.id) "" else k.id }, label = { Text(k.firstName) }, leadingIcon = { Box(Modifier.size(9.dp).background(hex(k.color), CircleShape)) }) }
                }
            }
            val setup = vm.roles?.setup.orEmpty()
            if (!hideSetup && setup.any { !it.done }) {
                item { SectionLabel(tr("Getting started")) }
                items(setup, key = { "setup" + it.id }) { Box(Modifier.padding(horizontal = 16.dp)) { SetupRow(it) } }
                item { TextButton(onClick = { hideSetup = true; prefs.edit().putBoolean("hideSetup", true).apply() }, Modifier.padding(horizontal = 8.dp)) { Text(tr("Hide this")) } }
            }
            if (t.liveNow.isNotEmpty()) {
                item { SectionLabel(tr("● Live now")) }
                items(t.liveNow, key = { it.streamId }) { s ->
                    TodayCard(hex(s.teamColor), Modifier.clickable { onVideo(s.eventId) }) {
                        Text(s.title, fontWeight = FontWeight.SemiBold)
                        Text(tr("{0} is streaming · since {1}", s.startedBy ?: tr("Someone"), timeOf(s.startedAt)), style = MaterialTheme.typography.bodySmall, color = Color(0xFFE11D48))
                    }
                }
            }
            val events = t.events.filter { e -> kid.isEmpty() || e.players.any { it.id == kid } }
            item { SectionLabel(tr("On today · {0}", events.size)) }
            items(events, key = { it.id }) { e -> TodayEventCard(e, drives[e.id]) { onEvent(e.id) } }
            if (events.isEmpty()) item { Text(tr("Nothing on today. Enjoy the day off."), Modifier.padding(16.dp), color = MaterialTheme.colorScheme.onSurfaceVariant) }
            else if (events.any { it.status == "scheduled" && Instant.parse(it.startsAt).isAfter(Instant.now()) }) item {
                TextButton(onClick = { askLocation.launch(Manifest.permission.ACCESS_COARSE_LOCATION) }, enabled = !locating, modifier = Modifier.padding(horizontal = 8.dp)) {
                    Text(if (locating) tr("Checking the drive…") else "🚗  " + tr("When to leave"))
                }
            }
            if (t.refGames.isNotEmpty()) {
                item { SectionLabel(tr("You're reffing")) }
                items(t.refGames, key = { it.assignmentId }) { g ->
                    TodayCard(MaterialTheme.colorScheme.secondary, Modifier.clickable(onClick = onRefs)) {
                        Text(listOfNotNull(Sport.of(g.sport).label, trv(g.role), if (g.status == "requested") tr("needs your answer") else null).joinToString(" · ").uppercase(), style = kicker(12), color = MaterialTheme.colorScheme.secondary)
                        Text(g.title, fontWeight = FontWeight.SemiBold)
                        Text("${timeOf(g.startsAt)} · ${g.locationName ?: ""}", style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
            if (t.openSubRequests > 0) item {
                Text(trn(t.openSubRequests, "1 team is looking for subs this week", "{0} teams are looking for subs this week") + " ›", color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.fillMaxWidth().clickable(onClick = onSubs).padding(16.dp))
            }
        }
    }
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

@Composable
private fun TodayEventCard(e: TodayEvent, drive: DriveTime?, onClick: () -> Unit) {
    val now = Instant.now()
    val happening = now.isAfter(Instant.parse(e.startsAt)) && now.isBefore(Instant.parse(e.endsAt))
    TodayCard(hex(e.players.firstOrNull()?.color ?: e.teamColor), Modifier.clickable(onClick = onClick)) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text((if (e.type == "game") Sport.of(e.sport).game else e.type).uppercase(), style = kicker(12), color = MaterialTheme.colorScheme.secondary)
            if (happening) Text(tr("Happening now").uppercase(), style = kicker(12), color = MaterialTheme.colorScheme.primary)
            if (e.asSub) Text(tr("Subbing").uppercase(), style = kicker(12), color = MaterialTheme.colorScheme.tertiary)
            Text(timeOf(e.startsAt), fontWeight = FontWeight.Bold)
        }
        Text(e.displayTitle, fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = 18.sp)
        Text(e.locationName ?: tr("Location TBD"), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        e.score?.let { s ->
            Text("${if (s.isLive) tr("● Live") else tr("Final")} · ${s.us}–${s.them}${if (s.isLive) s.period?.let { " · " + tr(it) } ?: "" else ""}", fontWeight = FontWeight.Bold, color = if (s.isLive) Color(0xFFE11D48) else MaterialTheme.colorScheme.onSurface)
        }
        drive?.let { d ->
            val leave = Instant.parse(d.leaveAt)
            Text("🚗 " + d.summary(),
                fontWeight = FontWeight.Bold, style = MaterialTheme.typography.labelMedium,
                color = if (d.minutes <= app.teamledger.android.data.LONG_DRIVE_MINUTES && leave.epochSecond - now.epochSecond < 900) MaterialTheme.colorScheme.secondary else MaterialTheme.colorScheme.primary)
        }
        val bits = listOfNotNull(
            if (e.liveStreams > 0) tr("● Live ({0})", e.liveStreams) else null,
            if (e.canGoLive) tr("You can go live") else null,
            if (e.recordings > 0) tr("Video ({0})", e.recordings) else null,
        )
        if (bits.isNotEmpty()) Text(bits.joinToString("  ·  "), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.Bold)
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
        Text(tr("Needs you"), fontFamily = app.teamledger.android.ui.Display, fontWeight = FontWeight.Bold, fontSize = 22.sp, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp))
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

/** "!" in the top bar for what needs you, with a pulsing dot while anything is waiting. */
@Composable
private fun NeedsButton(count: Int, onClick: () -> Unit) {
    val pulse by androidx.compose.animation.core.rememberInfiniteTransition(label = "needs").animateFloat(
        1f, 0.25f, androidx.compose.animation.core.infiniteRepeatable(androidx.compose.animation.core.tween(800), androidx.compose.animation.core.RepeatMode.Reverse), label = "dot")
    IconButton(onClick = onClick, modifier = Modifier.semantics { contentDescription = tr("Needs you") + if (count > 0) " $count" else "" }) {
        Box {
            Text("!", fontWeight = FontWeight.Black, fontSize = 22.sp)
            if (count > 0) Box(Modifier.align(Alignment.TopEnd).offset(x = 7.dp, y = 0.dp).size(10.dp).alpha(pulse).background(MaterialTheme.colorScheme.secondary, CircleShape))
        }
    }
}
