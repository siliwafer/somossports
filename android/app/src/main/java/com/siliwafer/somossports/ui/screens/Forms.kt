@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class, androidx.compose.foundation.layout.ExperimentalLayoutApi::class)

package com.siliwafer.somossports.ui.screens

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import com.siliwafer.somossports.data.*
import com.siliwafer.somossports.ui.AppViewModel
import com.siliwafer.somossports.ui.L10n
import com.siliwafer.somossports.ui.components.BackBar
import com.siliwafer.somossports.ui.components.ErrorText
import com.siliwafer.somossports.ui.components.SectionLabel
import com.siliwafer.somossports.ui.tr
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

/** "2015-03-04" → "March 4, 2015" in the app's language. */
internal fun formDay(d: String): String =
    runCatching { LocalDate.parse(d).format(DateTimeFormatter.ofLocalizedDate(FormatStyle.LONG).withLocale(L10n.locale)) }.getOrDefault(d)

/**
 * A form's text with its fields in place: what's been filled in reads as part of the sentence
 * (bold, tinted, underlined); what hasn't shows the field's name, muted. Tapping a field the
 * family fills in calls onPick.
 */
@Composable
fun FormDocView(body: String?, fields: List<FormField>, values: Map<String, String>, onPick: ((String) -> Unit)? = null) {
    val blocks = remember(body, fields) { FormDoc.parseDoc(body, fields) }
    val fill = SpanStyle(fontWeight = FontWeight.Bold, background = MaterialTheme.colorScheme.primary.copy(alpha = 0.14f), textDecoration = TextDecoration.Underline)
    val blank = SpanStyle(color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 0.92.em, background = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.06f))
    fun label(id: String) = FormDoc.AUTO_FIELDS.firstOrNull { it.id == id }?.let { tr(it.label) } ?: fields.firstOrNull { it.id == id }?.label ?: id
    fun text(parts: List<FormDoc.Part>): AnnotatedString = buildAnnotatedString {
        for (p in parts) when (p) {
            is FormDoc.TextPart -> append(p.text)
            is FormDoc.FieldPart -> {
                val v = values[p.field]
                val shown = if (v.isNullOrEmpty()) " ${label(p.field)} " else v
                val style = if (v.isNullOrEmpty()) blank else fill
                if (onPick != null && (!FormDoc.isAuto(p.field) || p.field == "signer")) {
                    withLink(LinkAnnotation.Clickable(p.field) { onPick(p.field) }) { withStyle(style) { append(shown) } }
                } else withStyle(style) { append(shown) }
            }
        }
    }
    val bodyStyle = MaterialTheme.typography.bodyLarge.copy(lineHeight = 26.sp)
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        blocks.forEach { b ->
            when (b.kind) {
                "h" -> Text(text(b.parts), style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold), modifier = Modifier.padding(top = 4.dp))
                "li" -> Row(Modifier.padding(start = 4.dp)) { Text("•  ", style = bodyStyle); Text(text(b.parts), style = bodyStyle) }
                else -> Text(text(b.parts), style = bodyStyle)
            }
        }
    }
}

/** Fill in and sign a form for one of your players; staff see who's done. */
@Composable
fun FormFillScreen(vm: AppViewModel, formId: String, initialPlayer: String?, onBack: () -> Unit, onEdit: (String) -> Unit = {}) {
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    var form by remember { mutableStateOf<TLForm?>(null) }
    var todos by remember { mutableStateOf<List<FormTodo>>(emptyList()) }
    var status by remember { mutableStateOf<FormStatus?>(null) }
    var player by remember { mutableStateOf(initialPlayer) }
    val answers = remember { mutableStateMapOf<String, String>() }
    var signed by remember { mutableStateOf("") }
    var consent by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var justSigned by remember { mutableStateOf<Pair<String, String>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    val focus = remember { mutableMapOf<String, FocusRequester>() }
    fun requester(id: String) = focus.getOrPut(id) { FocusRequester() }

    suspend fun load() {
        val f: TLForm = vm.api.get("/forms/$formId")
        form = f
        if (f.canManage) status = vm.api.get("/forms/$formId/responses")
        todos = vm.api.get<List<FormTodo>>("/forms/todo").filter { it.form.id == formId }
        if (player == null || todos.none { it.playerId == player }) player = todos.firstOrNull()?.playerId
    }
    LaunchedEffect(formId) { try { load() } catch (e: Exception) { error = e.userMessage() } }

    fun savePdf(responseId: String, who: String) {
        val base = "${form?.title ?: "form"}-$who".replace(Regex("[^\\w -]"), "").trim().replace(' ', '-').ifEmpty { "form" }
        vm.downloadPdf(ctx, "/form-responses/$responseId/pdf?download=1", "$base-${responseId.take(6)}.pdf")
        Toast.makeText(ctx, tr("Saving to Downloads. Tap the notification to open it."), Toast.LENGTH_LONG).show()
    }

    Column(Modifier.fillMaxSize()) {
        BackBar(form?.title ?: tr("Form"), onBack) {
            if (form?.editable == true) TextButton(onClick = { onEdit(formId) }) { Text(tr("Edit")) }
        }
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            ErrorText(error)
            val f = form ?: return@Column
            Text(f.from, style = MaterialTheme.typography.bodySmall)

            justSigned?.let { (rid, name) ->
                Column(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.primary.copy(alpha = 0.1f), RoundedCornerShape(8.dp)).padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(if (todos.isNotEmpty()) tr("Signed for {0}. One more to go below.", name) else tr("Signed for {0}. Thank you.", name), fontWeight = FontWeight.SemiBold)
                    OutlinedButton(onClick = { savePdf(rid, name) }) { Text(tr("Your signed copy (PDF)")) }
                }
            }

            val todo = todos.firstOrNull { it.playerId == player }
            if (todo != null) {
                if (todos.size > 1) {
                    Text(tr("For"), style = MaterialTheme.typography.labelLarge)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        todos.forEach { t -> FilterChip(player == t.playerId, { player = t.playerId }, label = { Text(t.playerName) }) }
                    }
                }
                // Fields in the order families meet them: in the text first, then the questions after it.
                val ordered = remember(f) { FormDoc.placedIds(f.body, f.fields).mapNotNull { id -> f.fields.firstOrNull { it.id == id } } + FormDoc.questions(f.body, f.fields) }
                val today = LocalDate.now().toString()
                val values = buildMap {
                    val auto = todo.auto
                    put("player", auto?.player ?: todo.playerName)
                    auto?.birthdate?.let { put("birthdate", formDay(it)) }
                    auto?.team?.let { put("team", it) }
                    if (signed.isNotBlank()) put("signer", signed.trim())
                    put("date", formDay(today))
                    f.fields.forEach { fld ->
                        val a = answers[fld.id]
                        if (!a.isNullOrEmpty()) put(fld.id, if (fld.type == "date") formDay(a) else FormDoc.answerText(fld, a) { tr(it) })
                    }
                }
                if (!f.body.isNullOrBlank()) Box(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceContainerLow, RoundedCornerShape(8.dp)).padding(14.dp)) {
                    FormDocView(f.body, f.fields, values) { id -> runCatching { requester(if (id == "signer") "sign-name" else id).requestFocus() } }
                }

                if (ordered.isNotEmpty()) {
                    Text(tr("Fill in"), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 6.dp))
                    ordered.forEach { fld ->
                        val req = if (fld.required) " *" else ""
                        when (fld.type) {
                            "checkbox" -> Row(Modifier.fillMaxWidth().clickable { answers[fld.id] = if (answers[fld.id] == "yes") "" else "yes" }, verticalAlignment = Alignment.CenterVertically) {
                                Checkbox(answers[fld.id] == "yes", { answers[fld.id] = if (it) "yes" else "" })
                                Text(fld.label + req, Modifier.weight(1f))
                            }
                            "yesno" -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text(fld.label + req, Modifier.weight(1f))
                                FilterChip(answers[fld.id] == "yes", { answers[fld.id] = "yes" }, label = { Text(tr("Yes")) })
                                FilterChip(answers[fld.id] == "no", { answers[fld.id] = "no" }, label = { Text(tr("No")) })
                            }
                            "date" -> {
                                // Stored as YYYY-MM-DD, like the web's date field.
                                val picked = answers[fld.id]?.let { runCatching { LocalDate.parse(it) }.getOrNull() }
                                OutlinedButton(onClick = {
                                    val d = picked ?: LocalDate.now()
                                    android.app.DatePickerDialog(ctx, { _, y, m, day -> answers[fld.id] = LocalDate.of(y, m + 1, day).toString() }, d.year, d.monthValue - 1, d.dayOfMonth).show()
                                }, Modifier.fillMaxWidth()) {
                                    Text(fld.label + req + (picked?.let { ": " + formDay(it.toString()) } ?: ""))
                                }
                            }
                            else -> OutlinedTextField(answers[fld.id] ?: "", { answers[fld.id] = it }, Modifier.fillMaxWidth().focusRequester(requester(fld.id)),
                                label = { Text(fld.label + req) }, singleLine = fld.type != "longtext", minLines = if (fld.type == "longtext") 3 else 1)
                        }
                    }
                }

                Text(tr("Sign"), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 6.dp))
                OutlinedTextField(signed, { signed = it }, Modifier.fillMaxWidth().focusRequester(requester("sign-name")), label = { Text(tr("Type your full name to sign")) }, singleLine = true)
                Row(Modifier.fillMaxWidth().clickable { consent = !consent }, verticalAlignment = Alignment.Top) {
                    Checkbox(consent, { consent = it })
                    Text(tr("I agree to sign electronically. My typed name is my signature, the same as signing on paper, and I agree to get my copy of this record electronically."), Modifier.weight(1f).padding(top = 12.dp))
                }
                Text(tr("Signing for {0}. We keep a sealed record of what you signed, with the date, time and your device, and you'll get a copy.", todo.playerName), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Button(enabled = !busy && consent && signed.isNotBlank(), onClick = {
                    val pid = todo.playerId
                    val name = todo.playerName
                    busy = true
                    scope.launch {
                        try {
                            val r: FormSignResult = vm.api.send("POST", "/forms/$formId/responses", body(
                                "playerId" to pid, "answers" to answers.filterValues { it.isNotEmpty() }, "signedName" to signed.trim(), "consent" to true, "today" to today,
                            ))
                            justSigned = r.responseId to name
                            answers.clear(); consent = false; error = null
                            load()
                        } catch (e: Exception) { error = e.userMessage() } finally { busy = false }
                    }
                }) { Text(tr("Sign and submit")) }
            }

            f.signed?.takeIf { it.isNotEmpty() }?.let { copies ->
                SectionLabel(tr("Your signed copies"))
                copies.forEach { s ->
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(s.playerName, fontWeight = FontWeight.SemiBold)
                            Text(dayTime(s.signedAt), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        TextButton(onClick = { savePdf(s.responseId, s.playerName) }) { Text(tr("PDF")) }
                    }
                }
            }

            if (status != null) {
                // Staff: nudge everyone who hasn't signed, or share the link anywhere.
                var alsoChat by remember { mutableStateOf(true) }
                var reminded by remember { mutableStateOf<String?>(null) }
                Text(tr("Remind sends a notification to every family that hasn't signed. Tapping it opens this form for their player."), style = MaterialTheme.typography.bodySmall)
                if (f.teamId != null) Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(tr("Also post in the parents chat"), Modifier.weight(1f))
                    Switch(alsoChat, { alsoChat = it })
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(enabled = f.done < f.total, onClick = {
                        scope.launch {
                            try {
                                val r: RemindResult = vm.api.send("POST", "/forms/$formId/remind", body("chat" to (alsoChat && f.teamId != null)))
                                reminded = if (r.players == 0) tr("Everyone has signed.") else if (r.posted) tr("Reminded {0} families and posted in the parents chat.", r.people) else tr("Reminded {0} families.", r.people)
                                error = null
                            } catch (e: Exception) { error = e.userMessage() }
                        }
                    }) { Text(tr("Remind who hasn't signed")) }
                    OutlinedButton(onClick = {
                        val send = android.content.Intent(android.content.Intent.ACTION_SEND).setType("text/plain")
                            .putExtra(android.content.Intent.EXTRA_SUBJECT, f.title)
                            .putExtra(android.content.Intent.EXTRA_TEXT, tr("Please fill in and sign: {0}", f.title) + "\n" + vm.server.trimEnd('/') + "/forms/" + f.id)
                        ctx.startActivity(android.content.Intent.createChooser(send, tr("Share link")))
                    }) { Text(tr("Share link")) }
                }
                reminded?.let { Text(it, color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.SemiBold) }
            }
            status?.let { s ->
                SectionLabel(tr("Responses {0}/{1}", f.done, f.total))
                s.players.forEach { row ->
                    var open by remember { mutableStateOf(false) }
                    Column(Modifier.fillMaxWidth().clickable { open = !open }.padding(vertical = 6.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Row {
                            Text(row.name, Modifier.weight(1f), fontWeight = FontWeight.SemiBold)
                            Text(row.response?.let { tr("Signed by {0}", it.signedName) } ?: tr("Missing"), color = if (row.response == null) MaterialTheme.colorScheme.secondary else MaterialTheme.colorScheme.primary, fontWeight = FontWeight.Bold)
                        }
                        if (open) row.response?.let { r ->
                            f.fields.forEach { fld -> r.answers[fld.id]?.takeIf { it.isNotEmpty() }?.let { Text("${fld.label}: ${FormDoc.answerText(fld, it) { k -> tr(k) }}", style = MaterialTheme.typography.bodySmall) } }
                            Text(tr("Signed by {0}, {1}", r.signedName, dayTime(r.signedAt)) + (r.signedBy?.let { " · $it" } ?: ""), style = MaterialTheme.typography.bodySmall)
                            Text(tr("Record") + ": " + if (r.sealed) (if (r.timestampedAt != null) tr("Sealed and timestamped") else tr("Sealed; timestamp pending")) else tr("Signed before sealed records"),
                                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            OutlinedButton(onClick = { savePdf(r.id, row.name) }) { Text(tr("Signed copy (PDF)")) }
                        }
                    }
                }
            }
        }
    }
}
