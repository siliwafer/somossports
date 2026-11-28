package com.siliwafer.somossports.ui.screens

import android.graphics.BitmapFactory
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
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.siliwafer.somossports.data.OrgDetail
import com.siliwafer.somossports.data.VenueDetail
import com.siliwafer.somossports.data.VenueSection
import com.siliwafer.somossports.data.body
import com.siliwafer.somossports.ui.AppViewModel
import com.siliwafer.somossports.ui.components.BackBar
import com.siliwafer.somossports.ui.components.Dot
import com.siliwafer.somossports.ui.components.ErrorText
import com.siliwafer.somossports.ui.components.SectionLabel
import com.siliwafer.somossports.ui.Display
import com.siliwafer.somossports.ui.hex
import com.siliwafer.somossports.ui.tr
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.text.NumberFormat
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

private fun fmt(n: Int) = NumberFormat.getIntegerInstance().format(n)
private fun gaLabel(n: Int) = tr("GA · {0}", n)

/** The venues block on an organization's page: its venues, and a new one for admins and ticketing staff. */
@Composable
fun OrgVenues(vm: AppViewModel, o: OrgDetail, onVenue: (String) -> Unit, reload: () -> Unit) {
    var creating by remember { mutableStateOf(false) }
    var name by remember { mutableStateOf("") }
    var address by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    SectionLabel(tr("Venues"))
    o.venues.forEach { v ->
        Card(Modifier.fillMaxWidth().clickable { onVenue(v.id) }) {
            Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(v.name, fontWeight = FontWeight.SemiBold)
                Text(listOfNotNull(v.address, if (v.hasChart) tr("{0} sections · capacity {1}", v.sectionCount, fmt(v.capacity)) else tr("No seating chart yet")).joinToString(" · "), style = MaterialTheme.typography.bodySmall)
            }
        }
    }
    if (o.venues.isEmpty()) Text(tr("Add the fields, gyms and stadiums you run to sell tickets for games and events there."), style = MaterialTheme.typography.bodySmall)
    if (o.canTicket) OutlinedButton(onClick = { name = ""; address = ""; creating = true }) { Text(tr("New venue")) }
    ErrorText(error)
    if (creating) AlertDialog(
        onDismissRequest = { creating = false },
        title = { Text(tr("New venue")) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(name, { name = it }, label = { Text(tr("Venue name")) }, singleLine = true)
                OutlinedTextField(address, { address = it }, label = { Text(tr("Address")) }, singleLine = true)
                Text(tr("Draw its sections and seats on the web after you upload a top-down image."), style = MaterialTheme.typography.bodySmall)
            }
        },
        confirmButton = {
            TextButton(enabled = name.isNotBlank(), onClick = {
                scope.launch {
                    try {
                        val v: VenueDetail = vm.api.send("POST", "/orgs/${o.id}/venues", body("name" to name, "address" to address.ifBlank { null }))
                        creating = false; error = null; reload(); onVenue(v.id)
                    } catch (x: Exception) { error = x.userMessage() }
                }
            }) { Text(tr("Create venue")) }
        },
        dismissButton = { TextButton(onClick = { creating = false }) { Text(tr("Cancel")) } },
    )
}

private data class ChartPick(val sectionId: String, val seatId: String?)

/** One venue: its seating chart, sections and seats. Charts are drawn on the web; here staff look them up. */
@Composable
fun VenueDetailScreen(vm: AppViewModel, venueId: String, onBack: () -> Unit) {
    var venue by remember { mutableStateOf<VenueDetail?>(null) }
    var image by remember { mutableStateOf<ImageBitmap?>(null) }
    var picked by remember { mutableStateOf<ChartPick?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    val ctx = LocalContext.current
    LaunchedEffect(venueId) {
        try {
            val v: VenueDetail = vm.api.get("/venues/$venueId"); venue = v
            v.imageUrl?.let { url ->
                image = withContext(Dispatchers.IO) { runCatching { java.net.URL(vm.absolute(url)).openStream().use { BitmapFactory.decodeStream(it) }?.asImageBitmap() }.getOrNull() }
            }
        } catch (x: Exception) { error = x.userMessage() }
    }
    Column(Modifier.fillMaxSize()) {
        BackBar(venue?.name ?: tr("Venue"), onBack)
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            ErrorText(error)
            val v = venue ?: return@Column
            v.address?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
            Text(tr("{0} sections · capacity {1}", v.sectionCount, fmt(v.capacity)), fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.bodySmall)
            SectionLabel(tr("Seating chart"))
            if (v.hasChart || v.sections.isNotEmpty()) {
                SeatingChart(v, image, picked) { picked = it }
                Text(tr("Pinch to zoom. Tap a seat or section to see it."), style = MaterialTheme.typography.bodySmall)
            } else Text(tr("No seating chart yet"), style = MaterialTheme.typography.bodySmall)
            picked?.let { p -> v.sections.firstOrNull { it.id == p.sectionId }?.let { s -> PickedCard(s, p.seatId) } }
            if (v.canManage) OutlinedButton(onClick = { ctx.startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse(vm.webUrl("venues/${v.id}")))) }) { Text(tr("Draw sections and seats on the web")) }
            if (v.sections.isNotEmpty()) {
                SectionLabel(tr("Sections"))
                v.sections.forEach { s ->
                    Row(Modifier.fillMaxWidth().clickable { picked = ChartPick(s.id, null) }.padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Dot(hex(s.color))
                        Text(s.name, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                        Text(if (s.isGA) tr("GA · {0}", s.capacity) else tr("{0} seats", s.seats.size), style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
        }
    }
}

@Composable
private fun PickedCard(s: VenueSection, seatId: String?) {
    Card(Modifier.fillMaxWidth()) {
        Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Dot(hex(s.color), 12.dp)
            Column {
                val seat = s.seats.firstOrNull { it.id == seatId }
                if (seat != null) {
                    Text(tr("{0} · Row {1}, seat {2}", s.name, seat.row, seat.seat), fontWeight = FontWeight.SemiBold)
                    if (seat.accessible) Text(tr("Wheelchair space"), style = MaterialTheme.typography.bodySmall)
                } else {
                    Text(s.name, fontWeight = FontWeight.SemiBold)
                    Text(if (s.isGA) tr("General admission · {0} people", s.capacity) else tr("{0} seats in {1} rows", s.seats.size, s.seats.map { it.row }.toSet().size), style = MaterialTheme.typography.bodySmall)
                }
            }
        }
    }
}

/** The chart image with sections and seats drawn over it. Pinch to zoom, then drag to pan; tap to pick. */
@Composable
private fun SeatingChart(v: VenueDetail, image: ImageBitmap?, picked: ChartPick?, onPick: (ChartPick?) -> Unit) {
    val aspect = if ((v.imageWidth ?: 0) > 0 && (v.imageHeight ?: 0) > 0) v.imageWidth!!.toFloat() / v.imageHeight!! else 1.6f
    var scale by remember { mutableFloatStateOf(1f) }
    var tx by remember { mutableFloatStateOf(0f) }
    var ty by remember { mutableFloatStateOf(0f) }
    val measurer = rememberTextMeasurer()
    val density = LocalDensity.current
    val label = tr("Seating chart of {0}", v.name)
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val wPx = with(density) { maxWidth.toPx() }
        val hPx = wPx / aspect
        fun clampPan() {
            tx = tx.coerceIn(wPx - wPx * scale, 0f)
            ty = ty.coerceIn(hPx - hPx * scale, 0f)
        }
        Box(
            Modifier.fillMaxWidth().height(maxWidth / aspect).clipToBounds()
                .border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(6.dp))
                .background(Color(0xFFEEF0EC))
                .semantics { contentDescription = label }
                .pointerInput(wPx) {
                    // Two fingers zoom; once zoomed in, one finger pans. At 100% a one-finger drag scrolls the page.
                    awaitEachGesture {
                        awaitFirstDown(requireUnconsumed = false)
                        do {
                            val event = awaitPointerEvent()
                            val fingers = event.changes.count { it.pressed }
                            if (fingers >= 2 || scale > 1f) {
                                val zoom = event.calculateZoom()
                                val pan = event.calculatePan()
                                val c = event.calculateCentroid(useCurrent = false)
                                val next = (scale * zoom).coerceIn(1f, 6f)
                                if (c != Offset.Unspecified) {
                                    tx = c.x - (c.x - tx) * (next / scale) + pan.x
                                    ty = c.y - (c.y - ty) * (next / scale) + pan.y
                                }
                                scale = next
                                clampPan()
                                event.changes.forEach { if (it.positionChanged()) it.consume() }
                            }
                        } while (event.changes.any { it.pressed })
                    }
                }
                .pointerInput(v.id, wPx) {
                    detectTapGestures { p -> onPick(hit(v, Offset((p.x - tx) / scale, (p.y - ty) / scale), Size(wPx, hPx), scale)) }
                }
        ) {
            Canvas(
                Modifier.fillMaxSize().graphicsLayer {
                    scaleX = scale; scaleY = scale; translationX = tx; translationY = ty
                    transformOrigin = TransformOrigin(0f, 0f)
                }
            ) {
                image?.let { drawImage(it, dstSize = IntSize(size.width.toInt(), size.height.toInt())) }
                val r = max(1.2f, size.width / 1000f * 4f)
                v.sections.forEach { s ->
                    val color = hex(s.color)
                    val on = picked?.sectionId == s.id
                    val path = Path().apply {
                        s.points.forEachIndexed { i, p -> if (i == 0) moveTo(p[0].toFloat() * size.width, p[1].toFloat() * size.height) else lineTo(p[0].toFloat() * size.width, p[1].toFloat() * size.height) }
                        close()
                    }
                    drawPath(path, color.copy(alpha = if (on) 0.34f else 0.22f))
                    drawPath(path, color, style = Stroke(width = (if (on) 3f else 1.5f) / scale))
                    s.seats.forEach { seat ->
                        val c = Offset(seat.x.toFloat() * size.width, seat.y.toFloat() * size.height)
                        if (seat.accessible) drawRoundRect(Color(0xFF1D4ED8), Offset(c.x - r, c.y - r), Size(r * 2, r * 2), CornerRadius(r * 0.3f))
                        else drawCircle(color, r, c)
                        if (picked?.seatId == seat.id) drawCircle(Color.Black, r + 2f / scale, c, style = Stroke(2f / scale))
                    }
                    val n = max(1, s.points.size)
                    val cx = s.points.sumOf { it[0] }.toFloat() / n * size.width
                    val cy = s.points.sumOf { it[1] }.toFloat() / n * size.height
                    val text = measurer.measure(s.name, TextStyle(fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = (min(16f, max(9f, size.width / 70f / density.density)) / scale).sp, color = Color.Black))
                    drawText(text, topLeft = Offset(cx - text.size.width / 2f, cy - text.size.height / 2f))
                    if (s.isGA) {
                        val sub = measurer.measure(gaLabel(s.capacity), TextStyle(fontWeight = FontWeight.SemiBold, fontSize = (min(12f, max(8f, size.width / 95f / density.density)) / scale).sp, color = Color.Black))
                        drawText(sub, topLeft = Offset(cx - sub.size.width / 2f, cy + text.size.height / 2f))
                    }
                }
            }
        }
    }
}

/** The seat under the finger (within a few points), else the section it's in. */
private fun hit(v: VenueDetail, p: Offset, size: Size, scale: Float): ChartPick? {
    val reach = max(max(1.2f, size.width / 1000f * 4f) * 2f, 24f / scale)
    var best: Pair<ChartPick, Float>? = null
    v.sections.forEach { s ->
        s.seats.forEach { seat ->
            val d = hypot(seat.x.toFloat() * size.width - p.x, seat.y.toFloat() * size.height - p.y)
            if (d < reach && d < (best?.second ?: Float.MAX_VALUE)) best = ChartPick(s.id, seat.id) to d
        }
    }
    best?.let { return it.first }
    val x = p.x / size.width
    val y = p.y / size.height
    return v.sections.lastOrNull { inside(x.toDouble(), y.toDouble(), it.points) }?.let { ChartPick(it.id, null) }
}

private fun inside(x: Double, y: Double, poly: List<List<Double>>): Boolean {
    var result = false
    var j = poly.size - 1
    for (i in poly.indices) {
        val (xi, yi) = poly[i][0] to poly[i][1]
        val (xj, yj) = poly[j][0] to poly[j][1]
        if ((yi > y) != (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) result = !result
        j = i
    }
    return result
}
