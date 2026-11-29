package com.siliwafer.somossports.ui.screens

import android.Manifest
import android.app.Activity
import android.content.ContextWrapper
import android.content.Intent
import android.provider.Settings
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.siliwafer.somossports.nfc.TicketNfc
import android.content.Context
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import com.siliwafer.somossports.data.ScanEvent
import com.siliwafer.somossports.data.ScanLog
import com.siliwafer.somossports.data.ScanResult
import com.siliwafer.somossports.data.body
import com.siliwafer.somossports.ui.AppViewModel
import com.siliwafer.somossports.ui.Display
import com.siliwafer.somossports.ui.components.BackBar
import com.siliwafer.somossports.ui.components.ErrorText
import com.siliwafer.somossports.ui.components.SectionLabel
import com.siliwafer.somossports.ui.dateTimeOf
import com.siliwafer.somossports.ui.tr
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.concurrent.Executors

fun scanOutcomeLabel(r: String) = when (r) {
    "admitted" -> tr("Admitted"); "already_used" -> tr("Already used"); "wrong_event" -> tr("Wrong event"); "wrong_kind" -> tr("Wrong entrance"); "void" -> tr("Not valid")
    "event_cancelled" -> tr("Event cancelled"); "not_found" -> tr("Not a ticket"); "undone" -> tr("Undone"); else -> r
}
private fun clock(iso: String) = runCatching { DateTimeFormatter.ofPattern("h:mm a").withZone(ZoneId.systemDefault()).format(Instant.parse(iso)) }.getOrDefault("")

/** Me → Scan tickets: your organizations' events to check tickets in for. */
@Composable
fun ScanEventsScreen(vm: AppViewModel, onBack: () -> Unit, onOpen: (ScanEvent) -> Unit) {
    var events by remember { mutableStateOf<List<ScanEvent>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(Unit) { try { events = vm.api.get("/me/scan-events") } catch (x: Exception) { error = x.userMessage() } }
    Column(Modifier.fillMaxSize()) {
        BackBar(tr("Scan tickets"), onBack)
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            ErrorText(error)
            events?.let { list ->
                if (list.isEmpty()) Text(tr("No events to scan for. Ticket staff and scanners see their organization’s events here."), style = MaterialTheme.typography.bodySmall)
                list.forEach { e ->
                    Card(Modifier.fillMaxWidth().clickable { onOpen(e) }) {
                        Column(Modifier.padding(12.dp)) {
                            Text(e.orgName.uppercase(), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
                            Text(e.title, fontWeight = FontWeight.SemiBold)
                            Text("${dateTimeOf(e.startsAt)} · ${e.venueName}", style = MaterialTheme.typography.bodySmall)
                            Text(tr("{0} of {1} in", e.checkedIn, e.sold), style = MaterialTheme.typography.labelMedium)
                        }
                    }
                }
            }
        }
    }
}

tailrec fun Context.findActivity(): Activity? = when (this) { is Activity -> this; is ContextWrapper -> baseContext.findActivity(); else -> null }

/** NFC at the gate: none (no NFC), off (turned off in Settings) or on. */
private fun nfcState(ctx: Context) = TicketNfc.adapter(ctx).let { if (it == null) "none" else if (it.isEnabled) "on" else "off" }

private fun hasCamera(ctx: Context) = ContextCompat.checkSelfPermission(ctx, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED

/** The gate: point the camera at tickets (or type the code under the QR code). Green lets them in; red says why not. */
@Composable
fun ScanTicketsScreen(vm: AppViewModel, eventId: String, title: String, onBack: () -> Unit) {
    val ctx = LocalContext.current
    val prefs = remember { ctx.getSharedPreferences("scan", Context.MODE_PRIVATE) }
    var gate by remember { mutableStateOf(prefs.getString("gate", "") ?: "") }
    /** entry (people) or parking (cars). */
    var mode by remember { mutableStateOf(prefs.getString("mode", "entry") ?: "entry") }
    var result by remember { mutableStateOf<ScanResult?>(null) }
    var log by remember { mutableStateOf<ScanLog?>(null) }
    var typed by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var cameraOk by remember { mutableStateOf(hasCamera(ctx)) }
    var busy by remember { mutableStateOf(false) }
    var last by remember { mutableStateOf("" to 0L) }
    var clearJob by remember { mutableStateOf<Job?>(null) }
    val haptics = LocalHapticFeedback.current
    val scope = rememberCoroutineScope()
    val askCamera = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { cameraOk = it }
    LaunchedEffect(Unit) { if (!cameraOk) askCamera.launch(Manifest.permission.CAMERA) }

    suspend fun refresh() { runCatching { vm.api.get<ScanLog>("/ticket-events/$eventId/scans?mode=$mode") }.getOrNull()?.let { log = it } }
    fun scan(raw: String, manual: Boolean = false) {
        val code = raw.trim()
        if (code.isEmpty() || busy) return
        // The camera sees the same code many times a second: ignore repeats for a moment.
        if (!manual && code == last.first && System.currentTimeMillis() - last.second < 4000) return
        last = code to System.currentTimeMillis()
        busy = true
        scope.launch {
            try {
                val r: ScanResult = vm.api.send("POST", "/ticket-events/$eventId/scan", body("code" to code, "gate" to gate.ifBlank { null }, "mode" to mode))
                result = r
                error = null
                haptics.performHapticFeedback(if (r.ok) HapticFeedbackType.Confirm else HapticFeedbackType.Reject)
                clearJob?.cancel()
                clearJob = scope.launch { delay(if (r.ok) 2500 else 6000); result = null }
                refresh()
            } catch (x: Exception) { error = x.userMessage() } finally { busy = false }
        }
    }
    LaunchedEffect(eventId) { refresh() }

    // Taps: while this screen is in front, the phone reads ticket phones (HCE) and wristbands/cards (NDEF).
    var nfc by remember { mutableStateOf(nfcState(ctx)) }
    val onTap by androidx.compose.runtime.rememberUpdatedState { text: String? ->
        if (text == null) error = tr("Couldn’t read that. Hold the phone or wristband still against the back of this phone.") else scan(text)
    }
    val owner = LocalLifecycleOwner.current
    DisposableEffect(owner) {
        val activity = ctx.findActivity()
        val main = ContextCompat.getMainExecutor(ctx)
        val observer = LifecycleEventObserver { _, ev ->
            if (activity == null) return@LifecycleEventObserver
            when (ev) {
                Lifecycle.Event.ON_RESUME -> { nfc = nfcState(ctx); if (nfc == "on") TicketNfc.startReading(activity) { text -> main.execute { onTap(text) } } }
                Lifecycle.Event.ON_PAUSE -> TicketNfc.stopReading(activity)
                else -> {}
            }
        }
        owner.lifecycle.addObserver(observer)
        onDispose { owner.lifecycle.removeObserver(observer); activity?.let { TicketNfc.stopReading(it) } }
    }

    Column(Modifier.fillMaxSize()) {
        BackBar(title, onBack)
        Box(Modifier.fillMaxWidth().height(340.dp).clipToBounds().background(Color.Black)) {
            if (cameraOk) QrCamera { scan(it) }
            else Column(Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.Center) {
                Text(tr("Allow the camera to scan tickets, or type the code under the QR code."), color = Color.White)
                TextButton(onClick = { askCamera.launch(Manifest.permission.CAMERA) }) { Text(tr("Allow camera")) }
            }
            result?.let { r ->
                Column(
                    Modifier.fillMaxSize().background(if (r.ok) Color(0xFF138A4A) else Color(0xFFC0322B)).clickable { result = null }.padding(22.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(scanOutcomeLabel(r.result).uppercase(), color = Color.White, fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = 40.sp)
                    Text(r.message, color = Color.White, fontSize = 20.sp, fontWeight = FontWeight.SemiBold)
                    r.ticket?.let { t ->
                        Text(t.label + if (t.accessible) " · ${tr("Wheelchair space")}" else "", color = Color.White, fontSize = 20.sp, fontWeight = FontWeight.Bold)
                        Text(listOf(t.tierName, t.holder, t.short).filter { it.isNotBlank() }.joinToString(" · "), color = Color.White)
                    }
                    r.checkedInAt?.let { Text(tr("Checked in at {0}", clock(it)), color = Color.White) }
                }
            }
        }
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
                listOf("entry" to tr("Entry"), "parking" to tr("Parking")).forEachIndexed { i, (m, label) ->
                    SegmentedButton(selected = mode == m, onClick = {
                        mode = m; prefs.edit().putString("mode", m).apply(); result = null; last = "" to 0L; scope.launch { refresh() }
                    }, shape = SegmentedButtonDefaults.itemShape(i, 2)) { Text(label) }
                }
            }
            Row {
                Column(Modifier.weight(1f)) {
                    Text("${log?.checkedIn ?: 0}", fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = 30.sp)
                    Text(if (mode == "parking") tr("of {0} cars in", log?.sold ?: 0) else tr("of {0} in", log?.sold ?: 0), style = MaterialTheme.typography.bodySmall)
                }
                OutlinedTextField(gate, { gate = it; prefs.edit().putString("gate", it).apply() }, label = { Text(tr("Gate (optional)")) }, singleLine = true, modifier = Modifier.width(180.dp))
            }
            when (nfc) {
                "on" -> Text(tr("Tap: hold a ticket phone or NFC wristband to the back of this phone."), style = MaterialTheme.typography.bodySmall)
                "off" -> Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                    Text(tr("NFC is off, so taps won’t be read."), style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f))
                    TextButton(onClick = { runCatching { ctx.startActivity(Intent(Settings.ACTION_NFC_SETTINGS)) } }) { Text(tr("Turn on NFC")) }
                }
            }
            Row {
                OutlinedTextField(typed, { typed = it }, label = { Text(tr("Ticket code")) }, placeholder = { Text("4AFEAB90") }, singleLine = true, modifier = Modifier.weight(1f),
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, imeAction = ImeAction.Done),
                    keyboardActions = KeyboardActions(onDone = { scan(typed, true); typed = "" }))
                Button(enabled = typed.isNotBlank() && !busy, onClick = { scan(typed, true); typed = "" }, modifier = Modifier.padding(start = 8.dp, top = 8.dp)) { Text(tr("Check in")) }
            }
            ErrorText(error)
            SectionLabel(tr("Recent scans"))
            log?.scans?.forEach { s ->
                Row(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                    Text(scanOutcomeLabel(s.result).uppercase(), style = MaterialTheme.typography.labelSmall, color = if (s.result == "admitted") Color(0xFF1F9D6B) else if (s.result == "undone") MaterialTheme.colorScheme.onSurfaceVariant else Color(0xFFC0322B), modifier = Modifier.width(96.dp))
                    Column(Modifier.weight(1f)) {
                        Text(listOfNotNull(s.label, s.holder).joinToString(" · ").ifEmpty { "—" })
                        Text(listOfNotNull(clock(s.at), s.gate, s.by).joinToString(" · "), style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
            val r = result
            if (r != null && r.ok && r.ticket != null) TextButton(onClick = {
                scope.launch { try { vm.api.call("DELETE", "/ticket-events/$eventId/checkins/${r.ticket.id}"); result = null; refresh() } catch (x: Exception) { error = x.userMessage() } }
            }) { Text(tr("Undo the last check-in"), color = MaterialTheme.colorScheme.error) }
        }
    }
}

/** The back camera with ML Kit reading QR codes from it. */
@Composable
private fun QrCamera(onCode: (String) -> Unit) {
    val ctx = LocalContext.current
    val owner = LocalLifecycleOwner.current
    val executor = remember { Executors.newSingleThreadExecutor() }
    val scanner = remember { BarcodeScanning.getClient(BarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build()) }
    val latest = remember { mutableStateOf(onCode) }
    latest.value = onCode
    DisposableEffect(Unit) { onDispose { scanner.close(); executor.shutdown() } }
    AndroidView(factory = { c ->
        // A TextureView preview stays inside its box (the default SurfaceView draws over everything).
        val view = PreviewView(c).apply { implementationMode = PreviewView.ImplementationMode.COMPATIBLE }
        val future = ProcessCameraProvider.getInstance(c)
        future.addListener({
            val provider = future.get()
            val preview = Preview.Builder().build().also { it.surfaceProvider = view.surfaceProvider }
            val analysis = ImageAnalysis.Builder().setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST).build()
            analysis.setAnalyzer(executor) { proxy ->
                val media = proxy.image
                if (media == null) { proxy.close(); return@setAnalyzer }
                scanner.process(InputImage.fromMediaImage(media, proxy.imageInfo.rotationDegrees))
                    .addOnSuccessListener { codes -> codes.firstOrNull()?.rawValue?.let { v -> ContextCompat.getMainExecutor(ctx).execute { latest.value(v) } } }
                    .addOnCompleteListener { proxy.close() }
            }
            runCatching {
                provider.unbindAll()
                provider.bindToLifecycle(owner, CameraSelector.DEFAULT_BACK_CAMERA, preview, analysis)
            }
        }, ContextCompat.getMainExecutor(c))
        view
    }, modifier = Modifier.fillMaxSize())
}
