package com.siliwafer.somossports.ui.screens

import android.content.Intent
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.siliwafer.somossports.data.body
import com.siliwafer.somossports.ui.AppViewModel
import com.siliwafer.somossports.ui.components.BackBar
import com.siliwafer.somossports.ui.components.ErrorText
import com.siliwafer.somossports.ui.components.SectionLabel
import com.siliwafer.somossports.ui.tr
import com.siliwafer.somossports.ui.trn
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

@Serializable data class ImportScopeRef(val kind: String, val id: String, val name: String)
@Serializable data class ImportSummaryItem(
    val id: String, val scope: ImportScopeRef, val title: String, val status: String,
    val files: Int, val ready: Int, val waiting: Int, val updatedAt: String,
)
@Serializable data class ImportsResponse(val scopes: List<ImportScopeRef>, val imports: List<ImportSummaryItem>)
@Serializable data class ImportFileItem(
    val id: String, val name: String, val size: Long, val kind: String, val status: String,
    val note: String? = null, val appliedSummary: String? = null,
    /** After a roster is added: the team whose families to link next. */
    val familiesTeamId: String? = null,
)
@Serializable data class ImportMessageItem(val id: String, val author: String? = null, val staff: Boolean, val body: String, val createdAt: String)
@Serializable data class ImportProjectItem(
    val id: String, val scope: ImportScopeRef, val title: String, val note: String? = null, val status: String,
    val files: List<ImportFileItem>, val messages: List<ImportMessageItem>,
)

private fun importStatusLabel(s: String) = when (s) {
    "submitted" -> tr("With Somos Sports")
    "in_progress" -> tr("Somos Sports is working on it")
    "done" -> tr("Done")
    else -> tr("In progress")
}

/**
 * Me → Bring your data: imports for the teams, clubs and leagues you run. Upload from the
 * phone (photos of paper forms, files); check and apply on the web.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ImportsScreen(vm: AppViewModel, onBack: () -> Unit, onOpen: (String) -> Unit) {
    val scope = rememberCoroutineScope()
    var data by remember { mutableStateOf<ImportsResponse?>(null) }
    var chosen by remember { mutableStateOf<ImportScopeRef?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(Unit) {
        runCatching { vm.api.get<ImportsResponse>("/imports") }
            .onSuccess { data = it; chosen = it.scopes.firstOrNull() }
            .onFailure { error = it.userMessage() }
    }
    Column(Modifier.fillMaxSize()) {
        BackBar(tr("Bring your data"), onBack)
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(tr("Moving from another app, a spreadsheet or a notebook? Upload whatever you have. We read rosters, schedules and forms for you to check, and our team handles the rest."),
                style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            ErrorText(error)
            val d = data ?: return@Column
            if (d.scopes.isEmpty()) {
                Text(tr("Imports are for the people who run a team, club or league. Start a team on the Me page, or ask your club or league to add you, then come back here."))
            } else {
                SectionLabel(tr("Start an import"))
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    d.scopes.forEach { s -> FilterChip(chosen == s, { chosen = s }, label = { Text(s.name) }) }
                }
                Button(enabled = chosen != null, onClick = {
                    val s = chosen ?: return@Button
                    scope.launch {
                        runCatching { vm.api.send<ImportProjectItem>("POST", "/imports", body("scopeKind" to s.kind, "scopeId" to s.id)) }
                            .onSuccess { onOpen(it.id) }.onFailure { error = it.userMessage() }
                    }
                }) { Text(tr("Start an import")) }
            }
            if (d.imports.isNotEmpty()) {
                SectionLabel(tr("Your imports"))
                d.imports.forEach { i ->
                    Column(Modifier.fillMaxWidth().clickable { onOpen(i.id) }.padding(vertical = 8.dp)) {
                        Text(i.title, fontWeight = FontWeight.SemiBold)
                        Text("${i.scope.name} · ${trn(i.files, "1 file", "{0} files")} · ${importStatusLabel(i.status)}", style = MaterialTheme.typography.bodySmall)
                        if (i.ready > 0) Text(tr("{0} to review", i.ready), color = MaterialTheme.colorScheme.secondary, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.labelMedium)
                    }
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                }
            }
        }
    }
}

/** Upload photos and files, leave notes, and send it to the Somos Sports team. Review happens on the web. */
@Composable
fun ImportDetailScreen(vm: AppViewModel, importId: String, onBack: () -> Unit, onFamilies: (String) -> Unit = {}) {
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    var project by remember { mutableStateOf<ImportProjectItem?>(null) }
    var note by remember { mutableStateOf("") }
    var message by remember { mutableStateOf("") }
    var uploading by remember { mutableIntStateOf(0) }
    var error by remember { mutableStateOf<String?>(null) }

    fun set(p: ImportProjectItem) { project = p; note = p.note.orEmpty() }
    suspend fun upload(name: String, type: String, bytes: ByteArray) {
        uploading++
        runCatching {
            vm.api.send<ImportProjectItem>("POST", "/imports/$importId/files", JsonObject(mapOf(
                "name" to JsonPrimitive(name), "type" to JsonPrimitive(type),
                "data" to JsonPrimitive(android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP)),
            )))
        }.onSuccess { set(it); error = null }.onFailure { error = "$name: ${it.userMessage().orEmpty()}" }
        uploading--
    }
    val photos = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(20)) { uris ->
        scope.launch { uris.forEach { u -> readPhoto(ctx, u)?.let { upload("photo-${System.currentTimeMillis()}.jpg", "image/jpeg", it.bytes) } } }
    }
    val files = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        scope.launch { uris.forEach { u -> readFile(ctx, u)?.let { upload(it.name, "application/octet-stream", it.bytes) } } }
    }
    LaunchedEffect(importId) { runCatching { vm.api.get<ImportProjectItem>("/imports/$importId") }.onSuccess(::set).onFailure { error = it.userMessage() } }

    Column(Modifier.fillMaxSize()) {
        BackBar(project?.title ?: tr("Bring your data"), onBack)
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            ErrorText(error)
            val p = project ?: return@Column
            Text("${p.scope.name} · ${importStatusLabel(p.status)}", color = MaterialTheme.colorScheme.onSurfaceVariant)

            SectionLabel(tr("Add"))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { photos.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }) { Text(tr("Photos")) }
                OutlinedButton(onClick = { files.launch(arrayOf("*/*")) }) { Text(tr("Files")) }
            }
            if (uploading > 0) Text(tr("Uploading {0}…", trn(uploading, "1 file", "{0} files")), style = MaterialTheme.typography.bodySmall)
            Text(tr("We read spreadsheets and calendars straight away. Anything else waits for our team."), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)

            if (p.files.isNotEmpty()) {
                SectionLabel("${tr("Files")} · ${p.files.size}")
                p.files.forEach { f ->
                    Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(f.name, fontWeight = FontWeight.SemiBold, maxLines = 1)
                            (f.appliedSummary ?: f.note)?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
                            f.familiesTeamId?.let { t -> TextButton(onClick = { onFamilies(t) }) { Text(tr("Link families to their accounts")) } }
                        }
                        Text(when (f.status) { "reading" -> tr("Reading…"); "ready" -> tr("Ready to review"); "applied" -> tr("Added"); "queued" -> tr("With Somos Sports"); else -> tr("Waiting") },
                            style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold,
                            color = if (f.status == "ready") MaterialTheme.colorScheme.secondary else MaterialTheme.colorScheme.onSurfaceVariant)
                        if (f.status != "applied") TextButton(onClick = { scope.launch { runCatching { vm.api.send<ImportProjectItem>("DELETE", "/imports/files/${f.id}") }.onSuccess(::set).onFailure { error = it.userMessage() } } }) { Text(tr("Remove")) }
                    }
                }
                if (p.files.any { it.status == "ready" }) OutlinedButton(onClick = {
                    ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(vm.server.trimEnd('/') + "/import/" + p.id)))
                }) { Text(tr("Review and apply on the web")) }
            }

            SectionLabel(tr("Notes for our team"))
            OutlinedTextField(note, { note = it }, Modifier.fillMaxWidth(), placeholder = { Text(tr("Which app you’re coming from, what matters most, anything to skip…")) }, minLines = 3)
            TextButton(enabled = note != p.note.orEmpty(), onClick = { scope.launch { runCatching { vm.api.send<ImportProjectItem>("PATCH", "/imports/$importId", body("note" to note)) }.onSuccess(::set).onFailure { error = it.userMessage() } } }) { Text(tr("Save notes")) }

            SectionLabel(tr("Send the rest to us"))
            val waiting = p.files.count { it.status == "received" || it.status == "failed" }
            when {
                waiting > 0 -> {
                    Text(tr("{0} files are waiting. Our team reads them and either puts them in for you or sends them back here to check.", waiting))
                    Button(onClick = { scope.launch { runCatching { vm.api.send<ImportProjectItem>("POST", "/imports/$importId/submit") }.onSuccess(::set).onFailure { error = it.userMessage() } } }) { Text(tr("Send to the Somos Sports team")) }
                }
                p.status == "submitted" || p.status == "in_progress" -> Text(tr("Our team has your files. You’ll get a notification when there’s something to check."))
                else -> Text(tr("Nothing is waiting. Files we can’t read show up here to send to us."), color = MaterialTheme.colorScheme.onSurfaceVariant)
            }

            SectionLabel(tr("Messages"))
            p.messages.forEach { m ->
                Column(Modifier.fillMaxWidth().background(if (m.staff) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceContainerLow, RoundedCornerShape(8.dp)).padding(10.dp)) {
                    Text(if (m.staff) tr("Somos Sports team") else m.author.orEmpty(), fontWeight = FontWeight.Bold, style = MaterialTheme.typography.labelMedium)
                    Text(m.body)
                }
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(message, { message = it }, Modifier.weight(1f), placeholder = { Text(tr("Write a message")) }, singleLine = true)
                TextButton(enabled = message.isNotBlank(), onClick = {
                    scope.launch {
                        runCatching { vm.api.send<ImportProjectItem>("POST", "/imports/$importId/messages", body("body" to message.trim())) }
                            .onSuccess { set(it); message = "" }.onFailure { error = it.userMessage() }
                    }
                }) { Text(tr("Send")) }
            }
        }
    }
}
