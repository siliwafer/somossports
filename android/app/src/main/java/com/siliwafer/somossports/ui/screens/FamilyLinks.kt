package com.siliwafer.somossports.ui.screens

import android.content.Intent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MenuAnchorType
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.siliwafer.somossports.data.body
import com.siliwafer.somossports.ui.AppViewModel
import com.siliwafer.somossports.ui.components.BackBar
import com.siliwafer.somossports.ui.components.ErrorText
import com.siliwafer.somossports.ui.components.SectionLabel
import com.siliwafer.somossports.ui.tr
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import java.time.Instant
import java.time.LocalDate
import java.time.Period

@Serializable data class TeamFamilies(val total: Int, val linked: Int)
@Serializable data class LinkPlayerName(val firstName: String, val lastName: String = "")

/** A family a roster import brought in, as the coach sees it. */
@Serializable data class FamilyLinkItem(
    val id: String, val teamId: String, val code: String, val url: String,
    val guardianName: String? = null, val guardianEmail: String? = null,
    val players: List<LinkPlayerName>, val status: String,
    val sentAt: String? = null, val linkedName: String? = null,
)
@Serializable data class FamilyLinksResponse(val teamName: String, val links: List<FamilyLinkItem>)
@Serializable data class SendAllResponse(val sent: Int, val links: List<FamilyLinkItem>)
@Serializable data class LinkKid(val id: String, val firstName: String, val lastName: String = "", val birthdate: String = "")
@Serializable data class FamilyLinkPreview(
    val code: String, val teamId: String, val teamName: String, val from: String, val status: String,
    val linkedToYou: Boolean, val players: List<LinkKid>, val yours: List<LinkKid>,
    val suggested: Map<String, String?> = emptyMap(), val canLink: Boolean,
    /** Why you can't link it yet (confirm your email; sent to a different address). */
    val blockedReason: String? = null,
)
@Serializable data class LinkAccepted(val teamId: String)

private fun ageOf(birthdate: String): Int? =
    runCatching { Period.between(LocalDate.parse(birthdate), LocalDate.now()).years }.getOrNull()

private fun kidNames(names: List<String>) = names.joinToString(" & ")

// ---------- Coaches: the team's imported families ----------

/**
 * Families a roster import brought in, and whether each has linked a parent's account.
 * Fix an email, send or resend the invite, or share the link some other way.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun FamiliesScreen(vm: AppViewModel, teamId: String, onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    var data by remember { mutableStateOf<FamilyLinksResponse?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var notice by remember { mutableStateOf<String?>(null) }
    var editing by remember { mutableStateOf<FamilyLinkItem?>(null) }
    var busy by remember { mutableStateOf(false) }

    suspend fun load() {
        runCatching { vm.api.get<FamilyLinksResponse>("/teams/$teamId/families") }.onSuccess { data = it }.onFailure { error = it.userMessage() }
    }
    LaunchedEffect(teamId) { load() }
    fun replace(l: FamilyLinkItem) { data = data?.let { d -> d.copy(links = d.links.map { if (it.id == l.id) l else it }) } }
    fun send(l: FamilyLinkItem) {
        busy = true; error = null; notice = null
        scope.launch {
            runCatching { vm.api.send<FamilyLinkItem>("POST", "/families/${l.id}/send") }
                .onSuccess { replace(it); notice = tr("Sent to {0}", l.guardianEmail.orEmpty()) }
                .onFailure { error = it.userMessage() }
            busy = false
        }
    }

    Column(Modifier.fillMaxSize()) {
        BackBar(tr("Imported families"), onBack)
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(tr("Imported players are on the team already. Each family gets a link: new parents sign up with it and their kids are waiting; parents who already use Somos Sports confirm which kids are theirs."),
                style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            ErrorText(error)
            notice?.let { Text(it, color = MaterialTheme.colorScheme.primary) }
            val d = data ?: return@Column
            if (d.links.isEmpty()) {
                Text(tr("No imported families on this team yet."))
                return@Column
            }
            val unsent = d.links.count { it.status == "unsent" && it.guardianEmail != null }
            if (unsent > 0) Button(enabled = !busy, onClick = {
                busy = true; error = null; notice = null
                scope.launch {
                    runCatching { vm.api.send<SendAllResponse>("POST", "/teams/$teamId/families/send") }
                        .onSuccess { r -> data = d.copy(links = r.links); notice = if (r.sent == 1) tr("Emailed 1 family") else tr("Emailed {0} families", r.sent) }
                        .onFailure { error = it.userMessage() }
                    busy = false
                }
            }) { Text(if (unsent == 1) tr("Invite 1 family") else tr("Invite {0} families", unsent)) }
            SectionLabel(tr("{0} of {1} linked", d.links.count { it.status == "linked" }, d.links.size))
            d.links.forEach { l ->
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(verticalAlignment = Alignment.Top) {
                            Column(Modifier.weight(1f)) {
                                Text(l.players.joinToString { "${it.firstName} ${it.lastName}".trim() }, fontWeight = FontWeight.SemiBold)
                                Text(listOfNotNull(l.guardianName, l.guardianEmail).joinToString(" · ").ifEmpty { tr("No parent or guardian listed") },
                                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            Text(statusText(l), style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold, color = statusColor(l))
                        }
                        if (l.status != "linked") FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (l.guardianEmail != null) OutlinedButton(enabled = !busy, onClick = { send(l) }) { Text(if (l.status == "unsent") tr("Send invite") else tr("Send again")) }
                            OutlinedButton(onClick = { editing = l }) { Text(if (l.guardianEmail == null) tr("Add email") else tr("Change email")) }
                            TextButton(onClick = {
                                val share = Intent(Intent.ACTION_SEND).setType("text/plain")
                                    .putExtra(Intent.EXTRA_TEXT, tr("{0} added {1} to {2}", vm.user?.name.orEmpty(), kidNames(l.players.map { it.firstName }), d.teamName) + "\n" + l.url)
                                ctx.startActivity(Intent.createChooser(share, tr("Share link")))
                            }) { Text(tr("Share link")) }
                        }
                    }
                }
            }
            Text(tr("Copy a family’s link to send it by text or another app. Anyone with the link can link those kids to their account, so send it only to their family."),
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }

    editing?.let { l ->
        var name by remember(l.id) { mutableStateOf(l.guardianName.orEmpty()) }
        var email by remember(l.id) { mutableStateOf(l.guardianEmail.orEmpty()) }
        var sheetError by remember(l.id) { mutableStateOf<String?>(null) }
        fun save(andSend: Boolean) {
            scope.launch {
                runCatching { vm.api.send<FamilyLinkItem>("PATCH", "/families/${l.id}", body("guardianName" to name, "guardianEmail" to email.trim())) }
                    .onSuccess { u -> replace(u); editing = null; if (andSend && u.guardianEmail != null && u.status == "unsent") send(u) }
                    .onFailure { sheetError = it.userMessage() }
            }
        }
        AlertDialog(
            onDismissRequest = { editing = null },
            title = { Text(kidNames(l.players.map { it.firstName })) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(name, { name = it }, label = { Text(tr("Parent or guardian")) }, singleLine = true)
                    OutlinedTextField(email, { email = it }, label = { Text(tr("Email")) }, singleLine = true)
                    ErrorText(sheetError)
                }
            },
            confirmButton = { TextButton(enabled = email.isNotBlank(), onClick = { save(true) }) { Text(tr("Save and send")) } },
            dismissButton = {
                Row {
                    TextButton(onClick = { save(false) }) { Text(tr("Save")) }
                    TextButton(onClick = { editing = null }) { Text(tr("Cancel")) }
                }
            },
        )
    }
}

private fun statusText(l: FamilyLinkItem): String = when (l.status) {
    "linked" -> tr("Linked to {0}", l.linkedName ?: tr("an account"))
    "invited" -> tr("Invited {0}", l.sentAt?.let { relativeTime(it) }.orEmpty())
    "declined" -> tr("Said these aren’t their kids")
    else -> if (l.guardianEmail == null) tr("No email") else tr("Not invited yet")
}

private fun relativeTime(iso: String): String = runCatching {
    android.text.format.DateUtils.getRelativeTimeSpanString(Instant.parse(iso).toEpochMilli()).toString()
}.getOrDefault("")

@Composable
private fun statusColor(l: FamilyLinkItem): Color = when (l.status) {
    "linked" -> MaterialTheme.colorScheme.primary
    "invited" -> MaterialTheme.colorScheme.secondary
    "declined" -> MaterialTheme.colorScheme.error
    else -> MaterialTheme.colorScheme.onSurfaceVariant
}

// ---------- Parents: link the family to your account ----------

/**
 * Opened from the coach's email, a notification or Needs you. Say which imported kid is
 * which of yours (or new), then link; with no kids yet they simply join your family.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FamilyLinkScreen(vm: AppViewModel, code: String, onBack: () -> Unit, onTeam: (String) -> Unit) {
    val scope = rememberCoroutineScope()
    var preview by remember { mutableStateOf<FamilyLinkPreview?>(null) }
    val matches = remember { mutableStateMapOf<String, String>() }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var declined by remember { mutableStateOf(false) }
    var askDecline by remember { mutableStateOf(false) }
    LaunchedEffect(code) {
        runCatching { vm.api.get<FamilyLinkPreview>("/links/$code") }
            .onSuccess { p -> preview = p; p.players.forEach { k -> matches[k.id] = p.suggested[k.id].orEmpty() } }
            .onFailure { error = it.userMessage() }
    }

    Column(Modifier.fillMaxSize()) {
        BackBar(tr("Link your family"), onBack)
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            ErrorText(error)
            val p = preview ?: return@Column
            Text(p.teamName, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
            if (p.players.isNotEmpty()) Text(tr("{0} added {1} to the team", p.from.ifEmpty { tr("The coach") }, kidNames(p.players.map { it.firstName })),
                color = MaterialTheme.colorScheme.onSurfaceVariant)
            when {
                declined -> Text(tr("Thanks. We’ve let the coach know."))
                p.status == "linked" -> {
                    Text(if (p.linkedToYou) tr("Your family is linked to {0}.", p.teamName) else tr("Someone already linked this family. If they’re yours too, ask them to invite you from Family."))
                    if (p.linkedToYou) Button(onClick = { onTeam(p.teamId) }) { Text(tr("Go to the team")) }
                }
                !p.canLink -> Text(p.blockedReason ?: tr("Ask a parent or guardian to open this link and link the family."))
                else -> {
                    Text(if (p.yours.isEmpty()) tr("These players will be added to your family:") else tr("Is each player already in your family? Pick them so you don’t end up with two of the same kid."),
                        color = MaterialTheme.colorScheme.onSurfaceVariant)
                    p.players.forEach { k ->
                        Card(Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text("${k.firstName} ${k.lastName}".trim() + (ageOf(k.birthdate)?.let { " · " + tr("age {0}", it) } ?: ""), fontWeight = FontWeight.SemiBold)
                                if (p.yours.isNotEmpty()) {
                                    var open by remember { mutableStateOf(false) }
                                    val chosen = p.yours.find { it.id == matches[k.id] }
                                    ExposedDropdownMenuBox(open, { open = it }) {
                                        OutlinedTextField(
                                            value = chosen?.let { tr("This is {0}", "${it.firstName} ${it.lastName}".trim()) } ?: tr("Add as a new player"),
                                            onValueChange = {}, readOnly = true,
                                            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(open) },
                                            modifier = Modifier.fillMaxWidth().menuAnchor(MenuAnchorType.PrimaryNotEditable),
                                        )
                                        ExposedDropdownMenu(open, { open = false }) {
                                            DropdownMenuItem(text = { Text(tr("Add as a new player")) }, onClick = { matches[k.id] = ""; open = false })
                                            p.yours.forEach { m ->
                                                val taken = matches.any { (kid, v) -> kid != k.id && v == m.id }
                                                DropdownMenuItem(enabled = !taken, text = { Text(tr("This is {0}", "${m.firstName} ${m.lastName}".trim())) }, onClick = { matches[k.id] = m.id; open = false })
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                    Button(enabled = !busy, modifier = Modifier.fillMaxWidth(), onClick = {
                        busy = true; error = null
                        scope.launch {
                            runCatching { vm.api.send<LinkAccepted>("POST", "/links/$code/accept", body("matches" to matches.toMap())) }
                                .onSuccess { r -> runCatching { vm.refreshMe() }; vm.refreshNeeds(); onTeam(r.teamId) }
                                .onFailure { error = it.userMessage() }
                            busy = false
                        }
                    }) { Text(if (p.yours.isEmpty()) tr("Add to my family") else tr("Link to my family")) }
                    TextButton(enabled = !busy, onClick = { askDecline = true }) { Text(tr("These aren’t my kids"), color = MaterialTheme.colorScheme.error) }
                }
            }
        }
    }
    if (askDecline) AlertDialog(
        onDismissRequest = { askDecline = false },
        text = { Text(tr("Tell the coach these aren’t your kids?")) },
        confirmButton = {
            TextButton(onClick = {
                askDecline = false
                scope.launch {
                    runCatching { vm.api.call("POST", "/links/$code/decline") }
                        .onSuccess { declined = true; vm.refreshNeeds() }
                        .onFailure { error = it.userMessage() }
                }
            }) { Text(tr("These aren’t my kids"), color = MaterialTheme.colorScheme.error) }
        },
        dismissButton = { TextButton(onClick = { askDecline = false }) { Text(tr("Cancel")) } },
    )
}
