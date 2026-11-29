package com.siliwafer.somossports.ui.screens

import com.siliwafer.somossports.data.moneyCents
import android.content.Intent
import android.graphics.BitmapFactory
import android.net.Uri
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.calculateCentroid
import androidx.compose.foundation.gestures.calculatePan
import androidx.compose.foundation.gestures.calculateZoom
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.siliwafer.somossports.data.OrgDetail
import com.siliwafer.somossports.data.PlacedOrder
import com.siliwafer.somossports.data.PublicTicketEvent
import com.siliwafer.somossports.data.TicketEventDetail
import com.siliwafer.somossports.data.TicketEventSummary
import com.siliwafer.somossports.data.TicketOrder
import com.siliwafer.somossports.data.TicketTier
import com.siliwafer.somossports.data.TicketableMatch
import com.siliwafer.somossports.data.ApiException
import com.siliwafer.somossports.data.body
import com.siliwafer.somossports.data.money
import com.siliwafer.somossports.ui.AppViewModel
import com.siliwafer.somossports.ui.Display
import com.siliwafer.somossports.ui.components.BackBar
import com.siliwafer.somossports.ui.components.Dot
import com.siliwafer.somossports.ui.components.ErrorText
import com.siliwafer.somossports.ui.components.SectionLabel
import com.siliwafer.somossports.ui.dateTimeOf
import com.siliwafer.somossports.ui.hex
import com.siliwafer.somossports.ui.tr
import com.siliwafer.somossports.ui.trn
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.net.URLEncoder
import java.time.LocalDateTime
import java.time.ZoneId
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

/** Status names for ticketed events and orders. */
fun ticketStatusLabel(s: String) = when (s) {
    "draft" -> tr("Draft"); "on_sale" -> tr("On sale"); "closed" -> tr("Sales closed"); "cancelled" -> tr("Cancelled")
    "paid" -> tr("Paid"); "pending" -> tr("Paying now"); "refunded" -> tr("Refunded"); "expired" -> tr("Expired")
    else -> s
}
private fun priceText(c: Int) = if (c > 0) money(c) else tr("Free")

// ---------- Chart ----------

data class TChartSeat(val id: String, val row: String, val seat: String, val x: Double, val y: Double, val accessible: Boolean, val tierId: String?, val taken: Boolean)
data class TChartSection(val id: String, val name: String, val kind: String, val color: String, val points: List<List<Double>>, val tierId: String?, val seats: List<TChartSeat>)

@Composable
private fun rememberChartImage(vm: AppViewModel, url: String?): ImageBitmap? {
    var image by remember(url) { mutableStateOf<ImageBitmap?>(null) }
    LaunchedEffect(url) {
        image = url?.let { u -> withContext(Dispatchers.IO) { runCatching { java.net.URL(vm.absolute(u)).openStream().use { BitmapFactory.decodeStream(it) }?.asImageBitmap() }.getOrNull() } }
    }
    return image
}

/** A seating chart coloured by price tier. Staff tap sections; buyers tap seats (taken seats are grey). Two fingers zoom. */
@Composable
fun TicketChart(
    vm: AppViewModel, sections: List<TChartSection>, tiers: List<TicketTier>, imageUrl: String?, imageWidth: Int?, imageHeight: Int?,
    selected: Set<String> = emptySet(), highlight: String? = null, onSeat: ((TChartSeat, TChartSection) -> Unit)? = null, onSection: ((TChartSection) -> Unit)? = null,
) {
    val image = rememberChartImage(vm, imageUrl)
    val aspect = if ((imageWidth ?: 0) > 0 && (imageHeight ?: 0) > 0) imageWidth!!.toFloat() / imageHeight!! else 1.6f
    var scale by remember { mutableFloatStateOf(1f) }
    var tx by remember { mutableFloatStateOf(0f) }
    var ty by remember { mutableFloatStateOf(0f) }
    val measurer = rememberTextMeasurer()
    val density = LocalDensity.current
    val colorOf = { id: String? -> tiers.firstOrNull { it.id == id }?.let { hex(it.color) } }
    val label = tr("Seating chart")
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val wPx = with(density) { maxWidth.toPx() }
        val hPx = wPx / aspect
        Box(
            Modifier.fillMaxWidth().height(maxWidth / aspect).clipToBounds()
                .border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(6.dp)).background(Color(0xFFEEF0EC))
                .semantics { contentDescription = label }
                .pointerInput(wPx) {
                    awaitEachGesture {
                        awaitFirstDown(requireUnconsumed = false)
                        do {
                            val event = awaitPointerEvent()
                            if (event.changes.count { it.pressed } >= 2 || scale > 1f) {
                                val zoom = event.calculateZoom(); val pan = event.calculatePan(); val c = event.calculateCentroid(useCurrent = false)
                                val next = (scale * zoom).coerceIn(1f, 6f)
                                if (c != Offset.Unspecified) { tx = c.x - (c.x - tx) * (next / scale) + pan.x; ty = c.y - (c.y - ty) * (next / scale) + pan.y }
                                scale = next
                                tx = tx.coerceIn(wPx - wPx * scale, 0f); ty = ty.coerceIn(hPx - hPx * scale, 0f)
                                event.changes.forEach { if (it.positionChanged()) it.consume() }
                            }
                        } while (event.changes.any { it.pressed })
                    }
                }
                .pointerInput(sections, wPx) {
                    detectTapGestures { p ->
                        val q = Offset((p.x - tx) / scale, (p.y - ty) / scale)
                        val reach = max(max(1.2f, wPx / 1000f * 4f) * 2f, 24f / scale)
                        var best: Triple<TChartSeat, TChartSection, Float>? = null
                        sections.forEach { s -> s.seats.forEach { x ->
                            val d = hypot(x.x.toFloat() * wPx - q.x, x.y.toFloat() * hPx - q.y)
                            if (d < reach && d < (best?.third ?: Float.MAX_VALUE)) best = Triple(x, s, d)
                        } }
                        val b = best
                        if (b != null && onSeat != null) onSeat(b.first, b.second)
                        else sections.lastOrNull { inPoly(q.x / wPx.toDouble(), q.y / hPx.toDouble(), it.points) }?.let { onSection?.invoke(it) }
                    }
                }
        ) {
            Canvas(Modifier.fillMaxSize().graphicsLayer { scaleX = scale; scaleY = scale; translationX = tx; translationY = ty; transformOrigin = TransformOrigin(0f, 0f) }) {
                image?.let { drawImage(it, dstSize = IntSize(size.width.toInt(), size.height.toInt())) }
                val r = max(1.2f, size.width / 1000f * 4f)
                sections.forEach { s ->
                    val tc = colorOf(s.tierId)
                    val onSale = tc != null || s.seats.any { it.tierId != null }
                    val c = tc ?: if (onSale) hex(s.color) else Color.Gray
                    val path = Path().apply { s.points.forEachIndexed { i, p -> if (i == 0) moveTo(p[0].toFloat() * size.width, p[1].toFloat() * size.height) else lineTo(p[0].toFloat() * size.width, p[1].toFloat() * size.height) }; close() }
                    drawPath(path, c.copy(alpha = if (highlight == s.id) 0.4f else if (onSale) 0.24f else 0.1f))
                    drawPath(path, c, style = Stroke(width = (if (highlight == s.id) 3f else 1.5f) / scale, pathEffect = if (onSale) null else PathEffect.dashPathEffect(floatArrayOf(10f, 8f))))
                    s.seats.forEach { x ->
                        val center = Offset(x.x.toFloat() * size.width, x.y.toFloat() * size.height)
                        val sc = colorOf(x.tierId)
                        when {
                            x.taken -> drawCircle(Color(0xFFC3C7CD), r, center)
                            sc != null -> drawCircle(sc, r, center)
                            else -> drawCircle(Color.Gray.copy(alpha = 0.7f), r, center, style = Stroke(0.8f))
                        }
                        if (x.accessible) drawCircle(Color(0xFF1D4ED8), r, center, style = Stroke(1.2f))
                        if (x.id in selected) drawCircle(Color.Black, r + 2f / scale, center, style = Stroke(2.2f / scale))
                    }
                    val n = max(1, s.points.size)
                    val cx = s.points.sumOf { it[0] }.toFloat() / n * size.width
                    val cy = s.points.sumOf { it[1] }.toFloat() / n * size.height
                    val t = measurer.measure(s.name, TextStyle(fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = (min(16f, max(9f, size.width / 70f / density.density)) / scale).sp, color = Color.Black))
                    drawText(t, topLeft = Offset(cx - t.size.width / 2f, cy - t.size.height / 2f))
                }
            }
        }
    }
}

private fun inPoly(x: Double, y: Double, poly: List<List<Double>>): Boolean {
    var result = false
    var j = poly.size - 1
    for (i in poly.indices) {
        val xi = poly[i][0]; val yi = poly[i][1]; val xj = poly[j][0]; val yj = poly[j][1]
        if ((yi > y) != (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) result = !result
        j = i
    }
    return result
}

// ---------- Staff ----------

/** The ticket sales block on an organization's page. */
@Composable
fun OrgTicketSales(vm: AppViewModel, o: OrgDetail, onOpen: (String) -> Unit) {
    var events by remember { mutableStateOf<List<TicketEventSummary>>(emptyList()) }
    var creating by remember { mutableStateOf(false) }
    LaunchedEffect(o.id) { if (o.roles.isNotEmpty()) events = runCatching { vm.api.get<List<TicketEventSummary>>("/orgs/${o.id}/ticket-events") }.getOrDefault(emptyList()) }
    if (events.isEmpty() && !(o.canTicket && o.venues.isNotEmpty())) return
    SectionLabel(tr("Ticket sales"))
    events.forEach { e ->
        Card(Modifier.fillMaxWidth().clickable { onOpen(e.id) }) {
            Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Row { Text(e.title, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f)); Text(ticketStatusLabel(e.status).uppercase(), style = MaterialTheme.typography.labelSmall, color = if (e.status == "on_sale") MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant) }
                Text("${dateTimeOf(e.startsAt)} · ${e.venueName}", style = MaterialTheme.typography.bodySmall)
                Text((if (e.capacity == null) tr("{0} sold", e.sold) else tr("{0} of {1} sold", e.sold, e.capacity)) + if (e.parkingCapacity > 0) " · ${tr("{0} parking", e.parkingSold)}" else "", style = MaterialTheme.typography.bodySmall)
            }
        }
    }
    if (events.isEmpty()) Text(tr("Sell tickets for games and events at your venues, priced by section."), style = MaterialTheme.typography.bodySmall)
    if (o.canTicket && o.venues.isNotEmpty()) OutlinedButton(onClick = { creating = true }) { Text(tr("Sell tickets")) }
    if (creating) NewTicketEventDialog(vm, o, onDismiss = { creating = false }, onCreated = { creating = false; onOpen(it) })
}

@Composable
private fun NewTicketEventDialog(vm: AppViewModel, o: OrgDetail, onDismiss: () -> Unit, onCreated: (String) -> Unit) {
    var venueId by remember { mutableStateOf(o.venues.firstOrNull()?.id ?: "") }
    var matchId by remember { mutableStateOf("") }
    var title by remember { mutableStateOf("") }
    var starts by remember { mutableStateOf("") }
    var games by remember { mutableStateOf<List<TicketableMatch>>(emptyList()) }
    var error by remember { mutableStateOf<String?>(null) }
    var venueMenu by remember { mutableStateOf(false) }
    var gameMenu by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    LaunchedEffect(o.id) { games = runCatching { vm.api.get<List<TicketableMatch>>("/orgs/${o.id}/ticketable-matches") }.getOrDefault(emptyList()) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(tr("Sell tickets")) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Box {
                    OutlinedButton(onClick = { venueMenu = true }) { Text("${tr("Venue")}: ${o.venues.firstOrNull { it.id == venueId }?.name ?: ""}") }
                    DropdownMenu(venueMenu, { venueMenu = false }) { o.venues.forEach { v -> DropdownMenuItem(text = { Text(v.name) }, onClick = { venueId = v.id; venueMenu = false }) } }
                }
                Box {
                    OutlinedButton(onClick = { gameMenu = true }) { Text(games.firstOrNull { it.id == matchId }?.title ?: tr("No, a separate event")) }
                    DropdownMenu(gameMenu, { gameMenu = false }) {
                        DropdownMenuItem(text = { Text(tr("No, a separate event")) }, onClick = { matchId = ""; gameMenu = false })
                        games.forEach { g -> DropdownMenuItem(text = { Text("${g.title} · ${dateTimeOf(g.startsAt)}") }, onClick = { matchId = g.id; gameMenu = false }) }
                    }
                }
                OutlinedTextField(title, { title = it }, label = { Text(if (matchId.isEmpty()) tr("Event name") else tr("The game’s teams")) }, singleLine = true)
                if (matchId.isEmpty()) OutlinedTextField(starts, { starts = it }, label = { Text(tr("Starts (YYYY-MM-DD HH:MM)")) }, singleLine = true)
                ErrorText(error)
            }
        },
        confirmButton = {
            TextButton(enabled = venueId.isNotEmpty() && (matchId.isNotEmpty() || (title.isNotBlank() && starts.isNotBlank())), onClick = {
                val at = if (matchId.isEmpty()) runCatching { LocalDateTime.parse(starts.trim().replace(' ', 'T')).atZone(ZoneId.systemDefault()).toInstant().toString() }.getOrNull() else null
                if (matchId.isEmpty() && at == null) { error = tr("Use a date like 2026-12-05 10:00"); return@TextButton }
                scope.launch {
                    try {
                        val e: TicketEventDetail = vm.api.send("POST", "/orgs/${o.id}/ticket-events", body("venueId" to venueId, "matchId" to matchId.ifEmpty { null }, "title" to title.ifBlank { null }, "startsAt" to at))
                        onCreated(e.id)
                    } catch (x: Exception) { error = x.userMessage() }
                }
            }) { Text(tr("Next: set prices")) }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text(tr("Cancel")) } },
    )
}

private data class EditTier(val key: String, val name: String, val price: String, val color: String, val kind: String = "seating", val capacity: String = "")
private fun kindLabel(k: String) = when (k) { "parking" -> tr("Parking lot"); "admission" -> tr("General admission"); else -> tr("Seating price") }
private val PALETTE = listOf("#2f6fde", "#e0592a", "#1f9d6b", "#8a4fd8", "#d4a017", "#d63c6a", "#3aa6b9", "#6b7280")
private fun cents(s: String): Int? = moneyCents(s)

/** Staff view of a ticketed event: open or close sales, prices by section, sales and orders (at the organization's prices). */
@Composable
fun TicketEventStaffScreen(vm: AppViewModel, eventId: String, onBack: () -> Unit, onScan: (String, String) -> Unit = { _, _ -> }, onSupplies: (String) -> Unit = {}) {
    var event by remember { mutableStateOf<TicketEventDetail?>(null) }
    var tiers by remember { mutableStateOf<List<EditTier>>(emptyList()) }
    val sectionTiers = remember { mutableStateMapOf<String, String>() }
    var dirty by remember { mutableStateOf(false) }
    var admissionCap by remember { mutableStateOf("") }
    var kindMenu by remember { mutableStateOf<String?>(null) }
    var picked by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var confirmCancel by remember { mutableStateOf(false) }
    var menuFor by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    fun reset(e: TicketEventDetail) {
        tiers = e.tiers.map { EditTier(it.id, it.name, "%.2f".format(it.priceCents / 100.0), it.color, it.kind, it.capacity?.toString() ?: "") }
        admissionCap = e.admissionCapacity?.toString() ?: ""
        sectionTiers.clear(); sectionTiers.putAll(e.sectionTiers); dirty = false
    }
    suspend fun load() { try { val e: TicketEventDetail = vm.api.get("/ticket-events/$eventId"); event = e; if (!dirty) reset(e); error = null } catch (x: Exception) { error = x.userMessage() } }
    fun act(op: suspend () -> TicketEventDetail) = scope.launch { try { val e = op(); event = e; reset(e); error = null } catch (x: Exception) { error = x.userMessage() } }
    LaunchedEffect(eventId) { load() }
    Column(Modifier.fillMaxSize()) {
        BackBar(event?.title ?: tr("Ticket sales"), onBack)
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            ErrorText(error)
            val e = event ?: return@Column
            Text(ticketStatusLabel(e.status).uppercase(), style = MaterialTheme.typography.labelMedium, color = if (e.status == "on_sale") MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant)
            Text("${dateTimeOf(e.startsAt)} · ${e.venueName}", style = MaterialTheme.typography.bodySmall)
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Column(Modifier.weight(1f)) { Text("${e.sold}", fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = 26.sp); Text(if (e.capacity == null) tr("tickets sold") else tr("of {0} tickets sold", e.capacity), style = MaterialTheme.typography.bodySmall) }
                if (e.parkingCapacity > 0) Column(Modifier.weight(1f)) { Text("${e.parkingSold}", fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = 26.sp); Text(tr("of {0} parking passes sold", e.parkingCapacity), style = MaterialTheme.typography.bodySmall) }
                Column(Modifier.weight(1f)) { Text(money(e.grossCents), fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = 26.sp); Text(tr("in ticket sales"), style = MaterialTheme.typography.bodySmall) }
            }
            if (e.canManage) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (e.status == "draft" || e.status == "closed") Button(enabled = !dirty && e.paymentsReady, onClick = { act { vm.api.send("PATCH", "/ticket-events/$eventId", body("status" to "on_sale")) } }) { Text(if (e.status == "draft") tr("Put on sale") else tr("Reopen sales")) }
                if (e.status == "on_sale") OutlinedButton(onClick = { act { vm.api.send("PATCH", "/ticket-events/$eventId", body("status" to "closed")) } }) { Text(tr("Close sales")) }
                if (e.status != "draft" && e.status != "cancelled") TextButton(onClick = { confirmCancel = true }) { Text(tr("Cancel event"), color = MaterialTheme.colorScheme.error) }
            }
            if (e.canManage && !e.paymentsReady) Text(tr("Payments aren’t set up on this server yet, so tickets can’t go on sale."), style = MaterialTheme.typography.bodySmall)
            if (e.canScan && e.status != "draft") Button(onClick = { onScan(e.id, e.title) }) { Text("${tr("Scan tickets")} · ${tr("{0} of {1} in", e.checkedIn, e.sold)}") }
            if (e.status != "draft") OutlinedButton(onClick = { ctx.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, vm.webUrl("t/${e.code}")), tr("Share the sale page"))) }) { Text(tr("Share the sale page")) }

            SectionLabel(tr("Tickets and parking"))
            if (e.canManage) Text(tr("What you receive per ticket."), style = MaterialTheme.typography.bodySmall)
            tiers.forEachIndexed { i, t ->
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Dot(hex(t.color), 12.dp)
                        if (e.canManage) {
                            OutlinedTextField(t.name, { v -> tiers = tiers.toMutableList().also { it[i] = t.copy(name = v) }; dirty = true }, label = { Text(tr("Tier name")) }, singleLine = true, modifier = Modifier.weight(1f))
                            OutlinedTextField(t.price, { v -> tiers = tiers.toMutableList().also { it[i] = t.copy(price = v) }; dirty = true }, label = { Text("$") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.width(96.dp))
                            TextButton(onClick = { tiers = tiers.filter { it.key != t.key }; sectionTiers.entries.removeAll { it.value == t.key }; dirty = true }) { Text("×") }
                        } else {
                            Text(t.name, Modifier.weight(1f)); Text(money(cents(t.price) ?: 0))
                        }
                    }
                    if (e.canManage) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Box {
                            TextButton(onClick = { kindMenu = t.key }) { Text(kindLabel(t.kind)) }
                            DropdownMenu(kindMenu == t.key, { kindMenu = null }) {
                                listOfNotNull(if (e.hasChart || t.kind == "seating") "seating" else null, "admission", "parking").forEach { k ->
                                    DropdownMenuItem(text = { Text(kindLabel(k)) }, onClick = { tiers = tiers.toMutableList().also { it[i] = t.copy(kind = k, capacity = if (k == "parking" && t.capacity.isBlank()) "100" else t.capacity) }; if (k != "seating") sectionTiers.entries.removeAll { it.value == t.key }; dirty = true; kindMenu = null })
                                }
                            }
                        }
                        if (t.kind != "seating") OutlinedTextField(t.capacity, { v -> tiers = tiers.toMutableList().also { it[i] = t.copy(capacity = v.filter(Char::isDigit)) }; dirty = true },
                            label = { Text(if (t.kind == "parking") tr("Spaces") else tr("Limit")) }, placeholder = { Text(if (t.kind == "parking") "100" else tr("No limit")) }, singleLine = true,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.width(130.dp))
                    } else Text(listOfNotNull(kindLabel(t.kind), t.capacity.ifBlank { null }).joinToString(" · "), style = MaterialTheme.typography.bodySmall)
                }
            }
            if (e.canManage) {
                fun add(kind: String) {
                    val name = when (kind) {
                        "parking" -> tr("Lot {0}", ('A' + tiers.count { it.kind == "parking" }).toString())
                        "admission" -> if (tiers.any { it.kind == "admission" }) tr("Child") else tr("Adult")
                        else -> if (tiers.any { it.kind == "seating" }) tr("Tier {0}", tiers.size + 1) else tr("General")
                    }
                    tiers = tiers + EditTier("new${System.currentTimeMillis()}", name, if (kind == "parking") "10.00" else "20.00", PALETTE[tiers.size % PALETTE.size], kind, if (kind == "parking") "100" else "")
                    dirty = true
                }
                androidx.compose.foundation.layout.FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (e.hasChart) OutlinedButton(onClick = { add("seating") }) { Text(tr("+ Seating price")) }
                    OutlinedButton(onClick = { add("admission") }) { Text(tr("+ General admission")) }
                    OutlinedButton(onClick = { add("parking") }) { Text(tr("+ Parking lot")) }
                }
                if (tiers.any { it.kind == "admission" }) OutlinedTextField(admissionCap, { admissionCap = it.filter(Char::isDigit); dirty = true }, label = { Text(tr("Limit on all general admission")) }, placeholder = { Text(tr("No limit")) }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.fillMaxWidth())
            }

            if (e.hasChart) {
            SectionLabel(tr("Sections"))
            val chartTiers = tiers.filter { it.kind == "seating" }.map { TicketTier(it.key, it.name, cents(it.price) ?: 0, it.color) }
            val sections = e.venue.sections.map { s ->
                val st = sectionTiers[s.id]
                TChartSection(s.id, s.name, s.kind, s.color, s.points, st, s.seats.map { x -> TChartSeat(x.id, x.row, x.seat, x.x, x.y, x.accessible, if (e.seatTiers.containsKey(x.id)) e.seatTiers[x.id] else st, false) })
            }
            TicketChart(vm, sections, chartTiers, e.venue.imageUrl, e.venue.imageWidth, e.venue.imageHeight, highlight = picked, onSeat = { _, s -> picked = s.id; if (e.canManage) menuFor = s.id }, onSection = { picked = it.id; if (e.canManage) menuFor = it.id })
            e.venue.sections.forEach { s ->
                Box {
                    Row(Modifier.fillMaxWidth().clickable(enabled = e.canManage) { menuFor = s.id }.padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(s.name, fontWeight = if (picked == s.id) FontWeight.Bold else FontWeight.Normal, modifier = Modifier.weight(1f))
                        val t = tiers.firstOrNull { it.key == sectionTiers[s.id] }
                        if (t != null) Dot(hex(t.color))
                        Text(t?.name ?: tr("Not on sale"), style = MaterialTheme.typography.bodySmall)
                    }
                    DropdownMenu(menuFor == s.id, { menuFor = null }) {
                        DropdownMenuItem(text = { Text(tr("Not on sale")) }, onClick = { sectionTiers.remove(s.id); dirty = true; menuFor = null })
                        tiers.filter { it.kind == "seating" }.forEach { t -> DropdownMenuItem(text = { Text(t.name) }, onClick = { sectionTiers[s.id] = t.key; dirty = true; menuFor = null }) }
                    }
                }
            }
            Text(tr("Single-seat prices are set on the web."), style = MaterialTheme.typography.bodySmall)
            }
            if (e.canManage) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(enabled = dirty, onClick = {
                    val bad = tiers.firstOrNull { it.name.isBlank() || cents(it.price) == null }
                    if (bad != null) { error = tr("Check the name and price of {0}.", bad.name.ifBlank { tr("a tier") }); return@Button }
                    tiers.firstOrNull { it.kind == "parking" && (it.capacity.toIntOrNull() ?: 0) < 1 }?.let { error = tr("Say how many cars {0} holds.", it.name); return@Button }
                    val capChanged = admissionCap != (e.admissionCapacity?.toString() ?: "")
                    // Seat-level prices set on the web stay as they are (only for tiers that are kept).
                    val kept = tiers.map { it.key }.toSet()
                    val seats = e.seatTiers.filter { it.value == null || it.value in kept }
                    act {
                        if (capChanged) vm.api.call("PATCH", "/ticket-events/$eventId", body("admissionCapacity" to (admissionCap.toIntOrNull() ?: kotlinx.serialization.json.JsonNull)))
                        vm.api.send("PUT", "/ticket-events/$eventId/pricing", body(
                        "tiers" to tiers.map { mapOf("key" to it.key, "name" to it.name.trim(), "priceCents" to (cents(it.price) ?: 0), "color" to it.color, "kind" to it.kind, "capacity" to (if (it.kind == "seating") null else it.capacity.toIntOrNull())) },
                        "sections" to sectionTiers.toMap(),
                        "seats" to seats.mapValues { it.value ?: kotlinx.serialization.json.JsonNull },
                    )) }
                }) { Text(tr("Save prices")) }
                if (dirty) TextButton(onClick = { reset(e) }) { Text(tr("Undo changes")) }
            }

            if (e.canManage) {
                SectionLabel(tr("Wristbands, badges and NFC"))
                Text(tr("We can order wristbands, badges, cards and lanyards for this event, printed with your design and with NFC chips if you’d like. Pay from your ticket payouts or by invoice."), style = MaterialTheme.typography.bodySmall)
                OutlinedButton(onClick = { onSupplies(e.id) }) { Text(tr("Request wristbands or badges")) }
                e.supplyRequests.forEach { r ->
                    Row(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                        Column(Modifier.weight(1f)) {
                            Text("${r.quantity} ${supplyKindLabel(r.kind).lowercase()}" + if (r.nfc) " · NFC" else "", fontWeight = FontWeight.SemiBold)
                            Text(tr("needed by {0}", r.needBy), style = MaterialTheme.typography.bodySmall)
                            r.staffNote?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
                        }
                        Text(supplyStatusLabel(r.status).uppercase(), style = MaterialTheme.typography.labelSmall, color = if (r.status == "done") MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }

            if (e.sales.isNotEmpty()) {
                SectionLabel(tr("Sales"))
                e.sales.forEach { s -> Row { Text(s.name, Modifier.weight(1f)); Text(tr("{0} sold", s.sold), style = MaterialTheme.typography.bodySmall); Text("  " + money(s.priceCents), fontWeight = FontWeight.Bold) } }
            }
            SectionLabel(tr("Orders"))
            if (e.orders.isEmpty()) Text(tr("No orders yet."), style = MaterialTheme.typography.bodySmall)
            e.orders.forEach { o ->
                Column(Modifier.padding(vertical = 4.dp)) {
                    Row { Text(o.buyerName, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f)); Text(money(o.priceCents), fontWeight = FontWeight.Bold) }
                    Text("${o.buyerEmail} · ${trn(o.count, "1 ticket", "{0} tickets")} · ${ticketStatusLabel(o.status)}", style = MaterialTheme.typography.bodySmall)
                    if (e.canManage && o.status == "paid") {
                        var sure by remember(o.id) { mutableStateOf(false) }
                        TextButton(onClick = { if (sure) act { vm.api.send("POST", "/ticket-events/orders/${o.id}/refund") } else sure = true }) { Text(if (sure) tr("Refund {0}? Their tickets stop working.", o.buyerName) else tr("Refund"), color = MaterialTheme.colorScheme.error) }
                    }
                }
            }
            if (e.canManage && e.status == "cancelled" && e.orders.any { it.status == "paid" }) {
                var sure by remember { mutableStateOf(false) }
                OutlinedButton(onClick = { if (sure) act { vm.api.send("POST", "/ticket-events/$eventId/refund-all") } else sure = true }) { Text(if (sure) tr("Refund every paid order for {0}?", e.title) else tr("Refund everyone"), color = MaterialTheme.colorScheme.error) }
            }
        }
    }
    if (confirmCancel) AlertDialog(
        onDismissRequest = { confirmCancel = false },
        title = { Text(tr("Cancel event")) },
        text = { Text(tr("Cancel {0}? Every buyer is emailed, and nothing is paid out to you for it. Then refund the orders here.", event?.title ?: "")) },
        confirmButton = { TextButton(onClick = { confirmCancel = false; act { vm.api.send("PATCH", "/ticket-events/$eventId", body("status" to "cancelled")) } }) { Text(tr("Cancel event"), color = MaterialTheme.colorScheme.error) } },
        dismissButton = { TextButton(onClick = { confirmCancel = false }) { Text(tr("Cancel")) } },
    )
}

// ---------- Buying ----------

/** Me → Tickets: events on sale, and the tickets you've bought. */
@Composable
fun TicketsScreen(vm: AppViewModel, onBack: () -> Unit, onBuy: (String) -> Unit) {
    var onSale by remember { mutableStateOf<List<TicketEventSummary>>(emptyList()) }
    var orders by remember { mutableStateOf<List<TicketOrder>>(emptyList()) }
    var open by remember { mutableStateOf<TicketOrder?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(Unit) {
        try { onSale = vm.api.get("/public/tickets"); orders = vm.api.get("/me/ticket-orders"); error = null } catch (x: Exception) { error = x.userMessage() }
    }
    androidx.activity.compose.BackHandler(enabled = open != null) { open = null }
    open?.let { o -> TicketOrderScreen(o, { open = null }, vm); return }
    Column(Modifier.fillMaxSize()) {
        BackBar(tr("Tickets"), onBack)
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            ErrorText(error)
            if (orders.isNotEmpty()) {
                SectionLabel(tr("Your tickets"))
                orders.forEach { o ->
                    Card(Modifier.fillMaxWidth().clickable { open = o }) {
                        Column(Modifier.padding(12.dp)) {
                            Text(o.eventTitle, fontWeight = FontWeight.SemiBold)
                            Text("${dateTimeOf(o.startsAt)} · ${o.venueName} · ${trn(o.items.size, "1 ticket", "{0} tickets")}", style = MaterialTheme.typography.bodySmall)
                            if (o.status != "paid") Text(ticketStatusLabel(o.status), style = MaterialTheme.typography.labelSmall)
                        }
                    }
                }
            }
            SectionLabel(tr("On sale"))
            if (onSale.isEmpty()) Text(tr("No tickets on sale right now."), style = MaterialTheme.typography.bodySmall)
            onSale.forEach { e ->
                Card(Modifier.fillMaxWidth().clickable { onBuy(e.code) }) {
                    Column(Modifier.padding(12.dp)) {
                        Text(e.orgName.uppercase(), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
                        Text(e.title, fontWeight = FontWeight.SemiBold)
                        Text("${dateTimeOf(e.startsAt)} · ${e.venueName}", style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
        }
    }
}

/** Pick seats (or general-admission spots) and pay. Prices shown are totals with all fees in. */
@Composable
fun BuyTicketsScreen(vm: AppViewModel, code: String, onBack: () -> Unit) {
    var event by remember { mutableStateOf<PublicTicketEvent?>(null) }
    var seats by remember { mutableStateOf(setOf<String>()) }
    val ga = remember { mutableStateMapOf<String, Int>() }
    /** General admission and parking bought by count: tier id → how many. */
    val qty = remember { mutableStateMapOf<String, Int>() }
    var name by remember { mutableStateOf(vm.user?.name ?: "") }
    var email by remember { mutableStateOf(vm.user?.email ?: "") }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var placed by remember { mutableStateOf<PlacedOrder?>(null) }
    var awaiting by remember { mutableStateOf(false) }
    var done by remember { mutableStateOf<TicketOrder?>(null) }
    var reporting by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current

    suspend fun load() {
        try {
            val e: PublicTicketEvent = vm.api.get("/public/tickets/$code")
            event = e
            val open = e.sections.flatMap { s -> s.seats.filter { !it.taken && it.tierId != null }.map { it.id } }.toSet()
            seats = seats intersect open
            error = null
        } catch (x: Exception) { error = x.userMessage() }
    }
    /** Back from checkout (or paid at once): show the order if it went through, else let the seats go. */
    suspend fun afterCheckout() {
        val p = placed ?: return
        val path = "/public/ticket-orders/${p.orderId}?token=${URLEncoder.encode(p.token, "UTF-8")}"
        // The server asks Stripe directly, so a slow webhook can't make a paid order look unpaid.
        val o = runCatching { vm.api.send<TicketOrder>("POST", path, body()) }.getOrNull()
        val c = if (o?.status == "pending") runCatching { vm.api.send<TicketOrder>("DELETE", path) }.getOrNull() else null
        (c ?: o)?.takeIf { it.status == "paid" }?.let { seats = emptySet(); ga.clear(); qty.clear(); done = it; placed = null; load(); return }
        placed = null
        load()
    }
    LaunchedEffect(code) { load() }
    // Coming back from the browser checkout.
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(lifecycle) {
        val obs = LifecycleEventObserver { _, ev -> if (ev == Lifecycle.Event.ON_RESUME && awaiting) { awaiting = false; scope.launch { afterCheckout() } } }
        lifecycle.addObserver(obs)
        onDispose { lifecycle.removeObserver(obs) }
    }
    androidx.activity.compose.BackHandler(enabled = done != null) { done = null }
    done?.let { o -> TicketOrderScreen(o, { done = null }, vm); return }

    Column(Modifier.fillMaxSize()) {
        BackBar(event?.title ?: tr("Tickets"), onBack) {
            if (vm.user != null && event != null) TextButton(onClick = { reporting = true }) { Text(tr("Report")) }
        }
        if (reporting) ReportDialog(vm, "ticket_event", code, event?.title) { reporting = false }
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            val e = event ?: run { ErrorText(error); return@Column }
            Text(e.orgName.uppercase(), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
            Text("${dateTimeOf(e.startsAt)} · ${e.venueName}", style = MaterialTheme.typography.bodySmall)
            e.description?.let { Text(it) }
            if (!e.onSale) Text(if (e.status == "cancelled") tr("This event was cancelled.") else tr("Tickets aren’t on sale right now."), fontWeight = FontWeight.SemiBold)
            val seating = e.tiers.filter { it.kind == "seating" }
            val admission = e.tiers.filter { it.kind == "admission" }
            val parking = e.tiers.filter { it.kind == "parking" }
            val count = seats.size + ga.values.sum() + admission.sumOf { qty[it.id] ?: 0 }
            val cars = parking.sumOf { qty[it.id] ?: 0 }
            fun setQty(t: TicketTier, n: Int) {
                error = null
                var top = e.maxPerOrder - ((if (t.kind == "parking") cars else count) - (qty[t.id] ?: 0))
                t.available?.let { top = minOf(top, it) }
                if (t.kind == "admission") e.admissionLeft?.let { left -> top = minOf(top, left - (admission.sumOf { qty[it.id] ?: 0 } - (qty[t.id] ?: 0))) }
                qty[t.id] = max(0, minOf(n, top))
            }
            @Composable fun TypeRow(t: TicketTier, isCar: Boolean) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Dot(hex(t.color))
                    Column(Modifier.weight(1f).padding(start = 8.dp)) {
                        Text(t.name, fontWeight = FontWeight.SemiBold)
                        Text(listOfNotNull(priceText(t.priceCents), t.available?.let { if (it > 0) tr("{0} left", it) else tr("Sold out") }).joinToString(" · "), style = MaterialTheme.typography.bodySmall)
                        t.description?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
                    }
                    TextButton(enabled = e.onSale && (qty[t.id] ?: 0) > 0, onClick = { setQty(t, (qty[t.id] ?: 0) - 1) }) { Text("−") }
                    Text("${qty[t.id] ?: 0}", fontWeight = FontWeight.Bold)
                    TextButton(enabled = e.onSale && t.available != 0 && (if (isCar) cars else count) < e.maxPerOrder, onClick = { setQty(t, (qty[t.id] ?: 0) + 1) }) { Text("+") }
                }
            }
            if (admission.isNotEmpty()) {
                SectionLabel(tr("Tickets"))
                admission.forEach { TypeRow(it, false) }
            }
            val showChart = e.sections.any { s -> s.tierId != null || s.seats.any { it.tierId != null } }
            if (showChart) Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                seating.forEach { t -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) { Dot(hex(t.color)); Text("${t.name} · ${priceText(t.priceCents)}", style = MaterialTheme.typography.bodySmall) } }
            }
            fun setGa(id: String, n: Int) {
                val s = e.sections.firstOrNull { it.id == id } ?: return
                ga[id] = max(0, minOf(n, s.available, e.maxPerOrder - (count - (ga[id] ?: 0))))
            }
            val chart = e.sections.map { s -> TChartSection(s.id, s.name, s.kind, s.color, s.points, s.tierId, s.seats.map { TChartSeat(it.id, it.row, it.seat, it.x, it.y, it.accessible, it.tierId, it.taken) }) }
            if (showChart) TicketChart(vm, chart, seating, e.imageUrl, e.imageWidth, e.imageHeight, selected = seats,
                onSeat = { x, _ ->
                    error = null
                    if (e.onSale && !x.taken && x.tierId != null) {
                        if (x.id in seats) seats = seats - x.id
                        else if (count >= e.maxPerOrder) error = tr("You can buy up to {0} tickets at a time.", e.maxPerOrder)
                        else seats = seats + x.id
                    }
                },
                onSection = { s -> if (s.kind == "ga" && s.tierId != null && e.onSale && (ga[s.id] ?: 0) == 0) setGa(s.id, 1) })
            if (showChart) Text(tr("Tap seats to pick them. General admission areas are below."), style = MaterialTheme.typography.bodySmall)
            e.sections.filter { it.isGA && it.tierId != null }.forEach { s ->
                val t = e.tiers.firstOrNull { it.id == s.tierId }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(s.name, fontWeight = FontWeight.SemiBold)
                        Text("${tr("General admission · {0}", priceText(t?.priceCents ?: 0))} · ${if (s.available > 0) tr("{0} left", s.available) else tr("Sold out")}", style = MaterialTheme.typography.bodySmall)
                    }
                    TextButton(enabled = e.onSale && (ga[s.id] ?: 0) > 0, onClick = { setGa(s.id, (ga[s.id] ?: 0) - 1) }) { Text("−") }
                    Text("${ga[s.id] ?: 0}", fontWeight = FontWeight.Bold)
                    TextButton(enabled = e.onSale && s.available > 0 && count < e.maxPerOrder, onClick = { setGa(s.id, (ga[s.id] ?: 0) + 1) }) { Text("+") }
                }
            }

            if (parking.isNotEmpty()) {
                SectionLabel(tr("Parking"))
                Text(tr("One pass per vehicle. You can buy parking on its own."), style = MaterialTheme.typography.bodySmall)
                parking.forEach { TypeRow(it, true) }
            }

            SectionLabel(tr("Your tickets"))
            var total = 0
            (admission + parking).forEach { t ->
                val n = qty[t.id] ?: 0
                if (n > 0) {
                    total += t.priceCents * n
                    val label = if (t.kind == "parking") tr("Parking · {0}", t.name) else tr("General admission · {0}", t.name)
                    Row { Text(if (n == 1) label else "$label × $n", Modifier.weight(1f)); Text(priceText(t.priceCents * n), fontWeight = FontWeight.Bold) }
                }
            }
            e.sections.forEach { s ->
                s.seats.filter { it.id in seats }.forEach { x ->
                    val t = e.tiers.firstOrNull { it.id == x.tierId } ?: return@forEach
                    total += t.priceCents
                    Row { Column(Modifier.weight(1f)) { Text(tr("{0} · Row {1}, seat {2}", s.name, x.row, x.seat)); Text(t.name, style = MaterialTheme.typography.bodySmall) }; Text(priceText(t.priceCents), fontWeight = FontWeight.Bold) }
                }
                val n = ga[s.id] ?: 0
                val t = e.tiers.firstOrNull { it.id == s.tierId }
                if (n > 0 && t != null) {
                    total += t.priceCents * n
                    Row { Column(Modifier.weight(1f)) { Text(if (n == 1) tr("{0} · General admission", s.name) else tr("{0} · General admission × {1}", s.name, n)); Text(t.name, style = MaterialTheme.typography.bodySmall) }; Text(priceText(t.priceCents * n), fontWeight = FontWeight.Bold) }
                }
            }
            if (count + cars == 0) Text(tr("Nothing picked yet."), style = MaterialTheme.typography.bodySmall) else {
                Row { Text(tr("Total"), fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f)); Text(money(total), fontWeight = FontWeight.Bold) }
                Text(tr("Includes all fees."), style = MaterialTheme.typography.bodySmall)
                OutlinedTextField(name, { name = it }, label = { Text(tr("Name")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(email, { email = it }, label = { Text(tr("Email for your tickets")) }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email), modifier = Modifier.fillMaxWidth())
            }
            ErrorText(error)
            Button(enabled = e.onSale && count + cars > 0 && !busy && name.isNotBlank() && email.isNotBlank(), modifier = Modifier.fillMaxWidth(), onClick = {
                busy = true; error = null
                scope.launch {
                    try {
                        val p: PlacedOrder = vm.api.send("POST", "/public/tickets/$code/orders", body(
                            "seats" to seats.toList(),
                            "ga" to ga.filter { it.value > 0 }.map { mapOf("sectionId" to it.key, "qty" to it.value) },
                            "types" to qty.filter { it.value > 0 }.map { mapOf("tierId" to it.key, "qty" to it.value) },
                            "name" to name, "email" to email,
                        ))
                        placed = p
                        if (p.status == "paid") afterCheckout()
                        else { awaiting = true; ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(p.url))) }
                    } catch (x: Exception) {
                        error = x.userMessage()
                        if ((x as? ApiException)?.status == 409) load()
                    } finally { busy = false }
                }
            }) { Text(if (busy) tr("One moment…") else if (total > 0) tr("Continue to payment") else tr("Get tickets")) }
            Text(tr("We hold your tickets for {0} minutes while you pay.", 30), style = MaterialTheme.typography.bodySmall)
        }
    }
}

/** A QR code drawn on the phone (so tickets show offline). */
fun qrBitmap(text: String, size: Int = 512): ImageBitmap {
    val m = com.google.zxing.qrcode.QRCodeWriter().encode(text, com.google.zxing.BarcodeFormat.QR_CODE, size, size, mapOf(com.google.zxing.EncodeHintType.MARGIN to 1, com.google.zxing.EncodeHintType.ERROR_CORRECTION to com.google.zxing.qrcode.decoder.ErrorCorrectionLevel.M))
    val px = IntArray(size * size) { i -> if (m.get(i % size, i / size)) android.graphics.Color.BLACK else android.graphics.Color.WHITE }
    return android.graphics.Bitmap.createBitmap(px, size, size, android.graphics.Bitmap.Config.ARGB_8888).asImageBitmap()
}

/** An order: each ticket with its QR code and wallet button, and what was paid. */
@Composable
fun TicketOrderScreen(o: TicketOrder, onBack: () -> Unit, vm: AppViewModel? = null) {
    var order by remember { mutableStateOf(o) }
    var sent by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    LaunchedEffect(o.id) { vm?.let { v -> runCatching { v.api.get<TicketOrder>("/public/ticket-orders/${o.id}") }.getOrNull()?.let { order = it } } }
    // Tap to enter: the ticket picked here is what this phone hands an NFC scanner (TicketHceService),
    // only while this screen is in front.
    val hce = remember { com.siliwafer.somossports.nfc.TicketNfc.hasHce(ctx) }
    var tapping by remember { mutableStateOf<String?>(null) }
    val owner = LocalLifecycleOwner.current
    DisposableEffect(owner) {
        val observer = LifecycleEventObserver { _, ev -> if (ev == Lifecycle.Event.ON_STOP) tapping = null }
        owner.lifecycle.addObserver(observer)
        onDispose { owner.lifecycle.removeObserver(observer) }
    }
    DisposableEffect(tapping) {
        val activity = ctx.findActivity()
        com.siliwafer.somossports.nfc.TicketNfc.armed = order.items.firstOrNull { it.id == tapping }?.qr
        if (activity != null && tapping != null) com.siliwafer.somossports.nfc.TicketNfc.preferWhileShown(activity, true)
        onDispose {
            com.siliwafer.somossports.nfc.TicketNfc.armed = null
            if (activity != null) com.siliwafer.somossports.nfc.TicketNfc.preferWhileShown(activity, false)
        }
    }
    Column(Modifier.fillMaxSize()) {
        BackBar(tr("Your tickets"), onBack)
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(order.orgName.uppercase(), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
            Text(order.eventTitle, fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = 24.sp)
            Text("${dateTimeOf(order.startsAt)} · ${order.venueName}", style = MaterialTheme.typography.bodySmall)
            if (order.status == "paid") Text(tr("Your tickets are on their way to {0}.", order.buyerEmail), color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.SemiBold)
            else Text(ticketStatusLabel(order.status), fontWeight = FontWeight.SemiBold)
            order.items.filter { it.qr != null }.forEach { i ->
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                                    if (i.kind == "parking") TicketCell(tr("Parking pass"), i.sectionName)
                                    else {
                                        TicketCell(if (i.row == null) tr("Ticket") else tr("Section"), i.sectionName)
                                        if (i.row != null && i.seat != null) { TicketCell(tr("Row"), i.row); TicketCell(tr("Seat"), i.seat) }
                                    }
                                }
                                if (i.kind != "parking" && i.row == null) Text(tr("General admission"), style = MaterialTheme.typography.labelMedium)
                                Text("${i.tierName} · ${order.buyerName}", style = MaterialTheme.typography.bodySmall)
                                if (i.checkedInAt != null) Text(tr("Checked in").uppercase(), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
                            }
                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                val bmp = remember(i.qr) { qrBitmap(i.qr!!) }
                                Box(Modifier.background(Color.White, RoundedCornerShape(8.dp)).padding(6.dp)) {
                                    androidx.compose.foundation.Image(bmp, contentDescription = tr("QR code"), modifier = Modifier.width(140.dp).height(140.dp), filterQuality = androidx.compose.ui.graphics.FilterQuality.None)
                                }
                                Text(i.id.takeLast(8).uppercase(), style = MaterialTheme.typography.labelSmall)
                            }
                        }
                        i.googleWalletUrl?.let { url -> Button(onClick = { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }) { Text(tr("Add to Google Wallet")) } }
                        if (hce && i.checkedInAt == null) {
                            val on = tapping == i.id
                            if (on) {
                                Button(onClick = { tapping = null }, modifier = Modifier.fillMaxWidth()) { Text(tr("Ready: hold the back of your phone to the scanner")) }
                                if (com.siliwafer.somossports.nfc.TicketNfc.adapter(ctx)?.isEnabled == false) Text(tr("NFC is off. Turn it on in Settings, or show the QR code."), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
                            } else OutlinedButton(onClick = { tapping = i.id }, modifier = Modifier.fillMaxWidth()) { Text(tr("Tap to enter")) }
                        }
                    }
                }
            }
            if (order.items.any { it.qr != null }) {
                Text(tr("Each ticket gets one person in, once. Keep your QR code private: whoever shows it first gets in."), style = MaterialTheme.typography.bodySmall)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    order.pdfUrl?.let { p -> OutlinedButton(onClick = { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(vm?.absolute(p) ?: p))) }) { Text(tr("Download PDF")) } }
                    if (vm != null) TextButton(onClick = { scope.launch { sent = try { vm.api.call("POST", "/public/ticket-orders/${order.id}/resend", body()); tr("Sent again to {0}.", order.buyerEmail) } catch (x: Exception) { x.userMessage() } } }) { Text(tr("Email them again")) }
                }
                sent?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
            }
            SectionLabel(tr("Order for {0}", order.buyerName))
            order.items.forEach { i -> Row { Column(Modifier.weight(1f)) { Text(i.label); Text(i.tierName, style = MaterialTheme.typography.bodySmall) }; Text(priceText(i.priceCents)) } }
            Row { Text(tr("Total"), fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f)); Text(money(order.totalCents), fontWeight = FontWeight.Bold) }
        }
    }
}

@Composable
private fun TicketCell(label: String, value: String) {
    Column {
        Text(label.uppercase(), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = 24.sp)
    }
}
