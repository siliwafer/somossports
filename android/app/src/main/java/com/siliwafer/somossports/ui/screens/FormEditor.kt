@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class, androidx.compose.foundation.layout.ExperimentalLayoutApi::class)

package com.siliwafer.somossports.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.siliwafer.somossports.data.*
import com.siliwafer.somossports.ui.AppViewModel
import com.siliwafer.somossports.ui.components.BackBar
import com.siliwafer.somossports.ui.components.ErrorText
import com.siliwafer.somossports.ui.tr
import kotlinx.coroutines.launch
import kotlinx.serialization.json.encodeToJsonElement
import java.time.LocalDate

private val FIELD_TYPES = listOf(
    "text" to "Short answer",
    "longtext" to "Long answer",
    "date" to "Date",
    "yesno" to "Yes or no",
    "checkbox" to "Checkbox (I agree)",
)

/** A field in the editor; fromText ones were made by typing [[Name]] and go away when the text stops using them. */
private data class EField(val field: FormField, val fromText: Boolean = false)

/**
 * Write a form the way it should read once signed (like the web's FormEditor). Blanks go right
 * in the sentences as [[Field name]]; each one fills in to exactly what the family writes. Fields
 * not in the text are asked after it.
 *
 * Editing: formId. New: teamId or leagueId, with kind (waiver | medical | custom) for the starting text.
 */
@Composable
fun FormEditorScreen(vm: AppViewModel, formId: String?, teamId: String?, leagueId: String?, kind: String, onBack: () -> Unit, onSaved: (String) -> Unit) {
    var seed by remember { mutableStateOf<FormTemplate?>(null) }
    var locked by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(formId, kind) {
        try {
            if (formId != null) {
                val f: TLForm = vm.api.get("/forms/$formId")
                locked = !f.editable
                seed = FormTemplate(f.kind, f.title, f.body ?: "", f.fields)
            } else seed = vm.api.get("/forms/templates/$kind")
        } catch (e: Exception) { error = e.userMessage() }
    }
    val title = when {
        formId != null -> tr("Edit form")
        kind == "waiver" -> tr("New waiver")
        kind == "medical" -> tr("New medical form")
        else -> tr("New form")
    }
    Column(Modifier.fillMaxSize()) {
        BackBar(title, onBack)
        val s = seed
        when {
            s == null -> Column(Modifier.padding(16.dp)) { ErrorText(error) }
            formId == null && teamId == null && leagueId == null -> Column(Modifier.padding(16.dp)) { ErrorText(tr("Open this from a team or a league.")) }
            locked -> Column(Modifier.padding(16.dp)) { ErrorText(tr("Someone has already signed this form, so its text can’t change. Make a new form instead.")) }
            else -> FormEditorBody(vm, s, formId, teamId, leagueId, kind, onBack, onSaved)
        }
    }
}

@Composable
private fun FormEditorBody(vm: AppViewModel, seed: FormTemplate, formId: String?, teamId: String?, leagueId: String?, kind: String, onBack: () -> Unit, onSaved: (String) -> Unit) {
    val scope = rememberCoroutineScope()
    val trf = { s: String -> tr(s) }
    var title by remember { mutableStateOf(seed.title) }
    val fields = remember { mutableStateListOf<EField>().apply { addAll(seed.fields.map { EField(it) }) } }
    var text by remember { FormDoc.toEditor(seed.body, seed.fields, trf).let { mutableStateOf(TextFieldValue(it, TextRange(it.length))) } }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var adding by remember { mutableStateOf(false) }

    /** New [[labels]] typed in the text become fields as soon as they're closed. */
    fun sync() {
        val r = FormDoc.fromEditor(text.text, fields.map { it.field }, trf)
        r.fields.drop(fields.size).forEach { fields += EField(it, fromText = true) }
    }
    fun insert(token: String) {
        val t = text.text
        val at = text.selection.min.coerceIn(0, t.length)
        val end = text.selection.max.coerceIn(0, t.length)
        val before = t.substring(0, at)
        val pad = if (before.isNotEmpty() && !before.last().isWhitespace()) " " else ""
        val pos = at + pad.length + token.length
        text = TextFieldValue(before + pad + token + t.substring(end), TextRange(pos))
        sync()
    }
    fun rename(i: Int, next: String) {
        val f = fields[i]
        val old = f.field.label
        if (next.isBlank() || next == old) return
        fields[i] = f.copy(field = f.field.copy(label = next))
        if (old.isNotBlank()) text = text.text.split("[[$old]]").joinToString("[[$next]]").let { TextFieldValue(it, TextRange(text.selection.end.coerceAtMost(it.length))) }
    }
    fun remove(i: Int) {
        val f = fields.removeAt(i)
        text = text.text.split("[[${f.field.label}]]").joinToString("").let { TextFieldValue(it, TextRange(text.selection.end.coerceAtMost(it.length))) }
    }

    val stored = FormDoc.fromEditor(text.text, fields.map { it.field }, trf)
    val placed = FormDoc.placedIds(stored.body, stored.fields).toSet()
    // A field the text made and no longer uses goes away; one added on purpose stays as a question.
    val kept = fields.withIndex().filter { (_, f) -> !f.fromText || f.field.id in placed }
    val keptFields = kept.map { it.value.field }
    val asked = FormDoc.questions(stored.body, keptFields)
    val sample = mapOf("player" to tr("Mia Rivera"), "birthdate" to tr("March 4, 2015"), "team" to tr("Your team"), "signer" to tr("Ana Rivera"), "date" to formDay(LocalDate.now().toString()))

    fun save() {
        error = null
        if (title.isBlank()) { error = tr("Give the form a title"); return }
        val dupe = keptFields.withIndex().firstOrNull { (i, f) -> keptFields.indexOfFirst { it.label.trim().equals(f.label.trim(), ignoreCase = true) } != i }
        if (dupe != null) { error = tr("Two fields are called “{0}”. Give each its own name.", dupe.value.label); return }
        busy = true
        scope.launch {
            try {
                val out = keptFields.map { it.copy(label = it.label.trim()) }
                val fieldsJson = Api.json.encodeToJsonElement(out)
                val saved: TLForm = when {
                    formId != null -> vm.api.send("PATCH", "/forms/$formId", body("title" to title.trim(), "body" to stored.body, "fields" to fieldsJson))
                    teamId != null -> vm.api.send("POST", "/teams/$teamId/forms", body("kind" to kind, "title" to title.trim(), "body" to stored.body, "fields" to fieldsJson))
                    else -> vm.api.send("POST", "/leagues/$leagueId/forms", body("kind" to kind, "title" to title.trim(), "body" to stored.body, "fields" to fieldsJson))
                }
                onSaved(saved.id)
            } catch (e: Exception) { error = e.userMessage() } finally { busy = false }
        }
    }

    Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        ErrorText(error)
        OutlinedTextField(title, { if (it.length <= 120) title = it }, Modifier.fillMaxWidth(), label = { Text(tr("Title")) }, placeholder = { Text(tr("e.g. Travel consent")) }, singleLine = true)

        Text(tr("Text"), fontWeight = FontWeight.Bold)
        Text(tr("Put a blank right in the sentence; it fills in to fit the answer."), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(2.dp), itemVerticalAlignment = Alignment.CenterVertically) {
            Text(tr("Fills in by itself:"), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            FormDoc.AUTO_FIELDS.forEach { a -> AssistChip(onClick = { insert("[[${tr(a.label)}]]") }, label = { Text(tr(a.label), fontSize = 12.sp) }) }
        }
        OutlinedTextField(text, { text = it; sync() }, Modifier.fillMaxWidth(), minLines = 10,
            textStyle = MaterialTheme.typography.bodyMedium.copy(fontFamily = FontFamily.Monospace, lineHeight = 20.sp),
            placeholder = { Text(tr("I, [[Signer name]], give permission for [[Player name]] to travel with [[Team]]. In an emergency, call [[Emergency phone]].")) })
        Text(tr("[[Name]] adds a blank. A blank line starts a new paragraph, # starts a heading and - starts a bullet."), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)

        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(tr("Fields"), fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            OutlinedButton(onClick = { adding = true }) { Text("+ " + tr("Add a field")) }
        }
        if (kept.isEmpty()) Text(tr("No fields yet. Families will just read it and sign."), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        kept.forEach { (i, ef) ->
            val f = ef.field
            key(f.id) {
                Column(Modifier.fillMaxWidth().border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(8.dp)).padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    // The new name applies when you leave the box, so [[Name]] in the text follows it in one step.
                    var draft by remember(f.label) { mutableStateOf(f.label) }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        OutlinedTextField(draft, { draft = it }, Modifier.weight(1f).onFocusChanged { if (!it.isFocused) rename(i, draft.trim()) }, label = { Text(tr("Field name")) }, singleLine = true,
                            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done), keyboardActions = KeyboardActions(onDone = { rename(i, draft.trim()) }))
                        TextButton(onClick = { remove(i) }) { Text("✕", color = MaterialTheme.colorScheme.error) }
                    }
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        FIELD_TYPES.forEach { (id, label) -> FilterChip(f.type == id, { fields[i] = ef.copy(field = f.copy(type = id)) }, label = { Text(tr(label), fontSize = 12.sp) }) }
                    }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(f.required, { fields[i] = ef.copy(field = f.copy(required = it)) })
                        Text(tr("Required"), Modifier.weight(1f))
                        Text(if (f.id in placed) tr("In the text") else tr("After the text"), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }

        Text(tr("Preview"), fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 8.dp))
        Column(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceContainerLow, RoundedCornerShape(8.dp)).padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(title.ifBlank { tr("Untitled form") }, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
            FormDocView(stored.body, keptFields, sample)
            asked.forEach { f ->
                val req = if (f.required) " *" else ""
                if (f.type == "checkbox") Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(12.dp).border(1.5.dp, MaterialTheme.colorScheme.onSurfaceVariant, RoundedCornerShape(2.dp)))
                    Text("  " + f.label + req)
                } else Column {
                    Text(f.label + req, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(tr(FIELD_TYPES.firstOrNull { it.first == f.type }?.second ?: "Short answer"), color = MaterialTheme.colorScheme.outline, fontSize = 13.sp)
                    HorizontalDivider()
                }
            }
            Column(Modifier.padding(top = 6.dp)) {
                Text(tr("Signature"), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(sample.getValue("signer"), fontWeight = FontWeight.Bold, fontSize = 20.sp)
                HorizontalDivider(Modifier.width(220.dp), thickness = 1.5.dp, color = MaterialTheme.colorScheme.onSurface)
            }
        }
        Text(tr("Shown with sample names. Each family sees their own player, team and the date."), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(onClick = { save() }, enabled = !busy) { Text(if (formId != null) tr("Save changes") else tr("Create and send to families")) }
            TextButton(onClick = onBack) { Text(tr("Cancel")) }
        }
        if (formId == null) Text(tr("Families get a notification to sign it. You can change the text until the first family signs."), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }

    if (adding) AddFieldDialog(onDismiss = { adding = false }) { label, type, required, inText ->
        if (fields.any { it.field.label.trim().equals(label, ignoreCase = true) } || FormDoc.AUTO_FIELDS.any { tr(it.label).equals(label, ignoreCase = true) }) {
            error = tr("There's already a field called “{0}”.", label)
            adding = false
            return@AddFieldDialog
        }
        error = null
        var n = fields.size + 1
        while (fields.any { it.field.id == "q$n" }) n++
        fields += EField(FormField("q$n", label, type, required))
        if (inText) insert("[[$label]]")
        adding = false
    }
}

@Composable
private fun AddFieldDialog(onDismiss: () -> Unit, onAdd: (label: String, type: String, required: Boolean, inText: Boolean) -> Unit) {
    var label by remember { mutableStateOf("") }
    var type by remember { mutableStateOf("text") }
    var required by remember { mutableStateOf(true) }
    var inText by remember { mutableStateOf(true) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(tr("Add a field")) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(label, { if (it.length <= 120) label = it }, Modifier.fillMaxWidth(), label = { Text(tr("Name")) }, placeholder = { Text(tr("e.g. Emergency phone")) }, singleLine = true)
                Text(tr("Kind"), style = MaterialTheme.typography.labelLarge)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    FIELD_TYPES.forEach { (id, l) -> FilterChip(type == id, { type = id }, label = { Text(tr(l), fontSize = 12.sp) }) }
                }
                Text(tr("Where"), style = MaterialTheme.typography.labelLarge)
                Column {
                    Row(Modifier.fillMaxWidth().clickable { inText = true }, verticalAlignment = Alignment.CenterVertically) { RadioButton(inText, { inText = true }); Text(tr("In the text, where the cursor is")) }
                    Row(Modifier.fillMaxWidth().clickable { inText = false }, verticalAlignment = Alignment.CenterVertically) { RadioButton(!inText, { inText = false }); Text(tr("As a question after the text")) }
                }
                Row(Modifier.fillMaxWidth().clickable { required = !required }, verticalAlignment = Alignment.CenterVertically) { Checkbox(required, { required = it }); Text(tr("Required")) }
            }
        },
        confirmButton = { Button(enabled = label.isNotBlank(), onClick = { onAdd(label.trim(), type, required, inText) }) { Text(tr("Add")) } },
        dismissButton = { TextButton(onClick = onDismiss) { Text(tr("Cancel")) } },
    )
}
