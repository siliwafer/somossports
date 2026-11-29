package com.siliwafer.somossports.ui.screens

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.siliwafer.somossports.data.TicketEventDetail
import com.siliwafer.somossports.data.body
import com.siliwafer.somossports.ui.AppViewModel
import com.siliwafer.somossports.ui.components.BackBar
import com.siliwafer.somossports.ui.components.ErrorText
import com.siliwafer.somossports.ui.components.SectionLabel
import com.siliwafer.somossports.ui.dateTimeOf
import com.siliwafer.somossports.ui.tr
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.OffsetDateTime

/** The choices on the request form, as on the web (web/src/lib/supplies.ts). */
val SUPPLY_KINDS = listOf("wristband", "badge", "card", "lanyard")
fun supplyKindLabel(k: String) = when (k) { "wristband" -> tr("Wristbands"); "badge" -> tr("Badges"); "card" -> tr("Cards"); "lanyard" -> tr("Lanyards"); else -> k }
fun supplyMaterials(kind: String) = when (kind) {
    "wristband" -> listOf("tyvek", "vinyl", "silicone", "fabric", "not_sure")
    "badge" -> listOf("paper", "pvc", "not_sure")
    "card" -> listOf("pvc", "paper", "not_sure")
    else -> listOf("polyester", "not_sure")
}
fun supplyMaterialLabel(m: String) = when (m) {
    "tyvek" -> tr("Tyvek (paper-like, single use)"); "vinyl" -> tr("Vinyl (sturdier, single use)"); "silicone" -> tr("Silicone (reusable)")
    "fabric" -> tr("Fabric (woven, for multi-day events)"); "paper" -> tr("Paper or card stock"); "pvc" -> tr("Plastic (PVC)"); "polyester" -> tr("Polyester")
    else -> tr("Not sure: suggest one")
}
fun supplyStatusLabel(s: String) = when (s) {
    "submitted" -> tr("Submitted"); "quoted" -> tr("Quoted"); "ordered" -> tr("Ordered"); "shipped" -> tr("Shipped"); "done" -> tr("Delivered"); "cancelled" -> tr("Cancelled"); else -> s
}

/** Ask Somos Sports to order wristbands, badges, cards or lanyards for an event. Every field but notes is required. */
@Composable
fun SupplyRequestScreen(vm: AppViewModel, eventId: String, onBack: () -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var event by remember { mutableStateOf<TicketEventDetail?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var kind by remember { mutableStateOf("wristband") }
    var material by remember { mutableStateOf("not_sure") }
    var materialMenu by remember { mutableStateOf(false) }
    var nfc by remember { mutableStateOf(false) }
    var quantity by remember { mutableStateOf("") }
    var needBy by remember { mutableStateOf<LocalDate?>(null) }
    var design by remember { mutableStateOf("") }
    var shipName by remember { mutableStateOf("") }
    var shipAddress by remember { mutableStateOf("") }
    var contactName by remember { mutableStateOf(vm.user?.name ?: "") }
    var contactEmail by remember { mutableStateOf(vm.user?.email ?: "") }
    var contactPhone by remember { mutableStateOf("") }
    var billing by remember { mutableStateOf("payout") }
    var notes by remember { mutableStateOf("") }
    LaunchedEffect(eventId) {
        try {
            val e: TicketEventDetail = vm.api.get("/ticket-events/$eventId")
            event = e
            quantity = (e.capacity ?: e.sold).takeIf { it > 0 }?.toString() ?: ""
            // A few days before the event, if that's still ahead.
            val before = runCatching { OffsetDateTime.parse(e.startsAt).toLocalDate().minusDays(3) }.getOrNull()
            needBy = before?.takeIf { !it.isBefore(LocalDate.now()) }
            shipName = e.orgName
        } catch (x: Exception) { error = x.userMessage() }
    }
    val ready = (quantity.toIntOrNull() ?: 0) > 0 && needBy != null && listOf(design, shipName, shipAddress, contactName, contactEmail, contactPhone).all { it.isNotBlank() }

    Column(Modifier.fillMaxSize()) {
        BackBar(tr("Wristbands and badges"), onBack)
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(tr("Tell us what you need and we’ll order it for you: printed with your design, with NFC chips if you’d like, shipped to you before the event. We’ll reply with a quote before ordering anything."), style = MaterialTheme.typography.bodyMedium)
            event?.let { e ->
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(12.dp)) {
                        Text(e.title, fontWeight = FontWeight.SemiBold)
                        Text("${dateTimeOf(e.startsAt)} · ${e.venueName}", style = MaterialTheme.typography.bodySmall)
                        Text(if (e.capacity == null) tr("{0} tickets sold", e.sold) else tr("{0} of {1} tickets sold", e.sold, e.capacity), style = MaterialTheme.typography.bodySmall)
                        Text(tr("These details are sent with your request."), style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
            SectionLabel(tr("What you need"))
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                SUPPLY_KINDS.forEach { k -> FilterChip(selected = kind == k, onClick = { kind = k; if (material !in supplyMaterials(k)) material = "not_sure" }, label = { Text(supplyKindLabel(k)) }) }
            }
            Column {
                OutlinedButton(onClick = { materialMenu = true }, modifier = Modifier.fillMaxWidth()) { Text(tr("Material") + ": " + supplyMaterialLabel(material)) }
                DropdownMenu(expanded = materialMenu, onDismissRequest = { materialMenu = false }) {
                    supplyMaterials(kind).forEach { m -> DropdownMenuItem(text = { Text(supplyMaterialLabel(m)) }, onClick = { material = m; materialMenu = false }) }
                }
            }
            OutlinedTextField(quantity, { quantity = it.filter(Char::isDigit) }, label = { Text(tr("How many")) }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.fillMaxWidth())
            OutlinedButton(onClick = {
                val d = needBy ?: LocalDate.now().plusDays(7)
                android.app.DatePickerDialog(ctx, { _, y, m, day -> needBy = LocalDate.of(y, m + 1, day) }, d.year, d.monthValue - 1, d.dayOfMonth)
                    .apply { datePicker.minDate = System.currentTimeMillis() }.show()
            }, modifier = Modifier.fillMaxWidth()) { Text(tr("Needed by") + ": " + (needBy?.toString() ?: "—")) }
            if (kind != "lanyard") Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.clickable { nfc = !nfc }) {
                Checkbox(nfc, { nfc = it }); Text(tr("NFC chip, so they can be tapped at the gate"))
            }
            OutlinedTextField(design, { design = it }, label = { Text(tr("Design")) }, placeholder = { Text(tr("Colors, your logo, and any text to print, e.g. the event name and date")) }, minLines = 2, modifier = Modifier.fillMaxWidth())
            Text(tr("We’ll ask for your logo file when we reply."), style = MaterialTheme.typography.bodySmall)

            SectionLabel(tr("Shipping"))
            OutlinedTextField(shipName, { shipName = it }, label = { Text(tr("Ship to (name or organization)")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(shipAddress, { shipAddress = it }, label = { Text(tr("Shipping address")) }, minLines = 2, modifier = Modifier.fillMaxWidth())

            SectionLabel(tr("Contact"))
            OutlinedTextField(contactName, { contactName = it }, label = { Text(tr("Name")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(contactEmail, { contactEmail = it }, label = { Text(tr("Email")) }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email), modifier = Modifier.fillMaxWidth())
            OutlinedTextField(contactPhone, { contactPhone = it }, label = { Text(tr("Phone")) }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone), modifier = Modifier.fillMaxWidth())

            SectionLabel(tr("Paying"))
            listOf("payout" to tr("Take it out of this event’s ticket payouts"), "invoice" to tr("Send us an invoice")).forEach { (v, label) ->
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth().clickable { billing = v }) { RadioButton(billing == v, { billing = v }); Text(label) }
            }
            OutlinedTextField(notes, { notes = it }, label = { Text(tr("Anything else (optional)")) }, minLines = 2, modifier = Modifier.fillMaxWidth())
            ErrorText(error)
            Button(enabled = ready && !busy, onClick = {
                busy = true
                scope.launch {
                    try {
                        vm.api.call("POST", "/ticket-events/$eventId/supplies", body(
                            "kind" to kind, "material" to material, "nfc" to (nfc && kind != "lanyard"), "quantity" to (quantity.toIntOrNull() ?: 0),
                            "needBy" to needBy?.toString(), "design" to design, "shipName" to shipName, "shipAddress" to shipAddress,
                            "contactName" to contactName, "contactEmail" to contactEmail, "contactPhone" to contactPhone, "billing" to billing, "notes" to notes,
                        ))
                        onBack()
                    } catch (x: Exception) { error = x.userMessage() } finally { busy = false }
                }
            }) { Text(tr("Send request")) }
        }
    }
}
