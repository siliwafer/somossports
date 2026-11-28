@file:OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class, androidx.compose.material3.ExperimentalMaterial3Api::class)

package com.siliwafer.somossports.ui.screens

import com.siliwafer.somossports.ui.tr

import android.content.Intent
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Card
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.runtime.LaunchedEffect
import com.siliwafer.somossports.ui.trv
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.siliwafer.somossports.data.InviteCode
import com.siliwafer.somossports.data.Player
import com.siliwafer.somossports.data.body
import com.siliwafer.somossports.ui.AppViewModel
import com.siliwafer.somossports.ui.components.ErrorText
import com.siliwafer.somossports.ui.components.SectionLabel
import com.siliwafer.somossports.ui.hex
import kotlinx.coroutines.launch

private val swatches = listOf("#e11d48", "#2563eb", "#16a34a", "#d97706", "#7c3aed", "#0891b2", "#db2777", "#4d7c0f")

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FamilyScreen(vm: AppViewModel, onBack: () -> Unit, onProfile: (String) -> Unit = {}) {
    val h = vm.household
    var error by remember { mutableStateOf<String?>(null) }
    var adding by remember { mutableStateOf(false) }
    var loginFor by remember { mutableStateOf<Player?>(null) }
    var editing by remember { mutableStateOf<Player?>(null) }
    var removing by remember { mutableStateOf<Player?>(null) }
    var activityFor by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    val guardian = vm.user?.isGuardian == true

    fun act(op: suspend () -> Unit) = scope.launch {
        try { op(); vm.refreshMe(); error = null } catch (e: Exception) { error = e.userMessage() }
    }

    Column(Modifier.fillMaxSize()) {
        com.siliwafer.somossports.ui.components.BackBar(h?.name ?: tr("Family"), onBack)
        Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            ErrorText(error)
            SectionLabel(tr("Kids"))
            h?.players.orEmpty().forEach { p ->
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Box(Modifier.size(36.dp).background(hex(p.color), CircleShape), contentAlignment = Alignment.Center) {
                                Text(p.firstName.take(1), color = Color.White, fontWeight = FontWeight.Bold)
                            }
                            Column(Modifier.padding(start = 12.dp).weight(1f)) {
                                Text("${p.firstName} ${p.lastName} · " + tr("age {0}", p.age), fontWeight = FontWeight.SemiBold)
                                Text(when (p.tier) { "child" -> tr("Under 13 · parent-managed"); "teen" -> tr("13–17 · own login allowed"); else -> tr("18+ · full account") },
                                    style = MaterialTheme.typography.bodySmall)
                            }
                        }
                        Text(p.teams.joinToString(" · ") { it.name }.ifEmpty { tr("Not on a team yet") }, style = MaterialTheme.typography.bodySmall)
                        TextButton(onClick = { onProfile(p.id) }) { Text(tr("🔒 Private details: contact, school, GPA, photo")) }
                        if (guardian && (vm.user?.playerId == null || vm.user?.playerId == p.id)) {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                TextButton(onClick = { editing = p }) { Text(tr("Edit name or birthday")) }
                                if (p.hasLogin && p.tier == "teen") TextButton(onClick = { activityFor = if (activityFor == p.id) null else p.id }) { Text(if (activityFor == p.id) tr("Hide activity") else tr("View activity")) }
                            }
                            if (activityFor == p.id) TeenActivityList(vm, p.id)
                        }
                        if (guardian) {
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                swatches.forEach { s ->
                                    Box(Modifier.size(24.dp).background(hex(s), CircleShape)
                                        .border(if (p.color.equals(s, true)) 3.dp else 0.dp, MaterialTheme.colorScheme.onSurface, CircleShape)
                                        .clickable { act { vm.api.call("PATCH", "/household/players/${p.id}", body("color" to s)) } })
                                }
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                if (p.hasLogin) {
                                    Text(tr("Login: {0}", p.loginEmail), style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f).align(Alignment.CenterVertically))
                                    TextButton(onClick = { act { vm.api.call("DELETE", "/household/players/${p.id}/login") } }) { Text(tr("Remove login")) }
                                } else if (p.consentPending) {
                                    Text(tr("Waiting for your consent: check your email"), style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.tertiary, modifier = Modifier.weight(1f).align(Alignment.CenterVertically))
                                    TextButton(onClick = { act { vm.api.call("DELETE", "/household/players/${p.id}/login") } }) { Text(tr("Cancel")) }
                                } else {
                                    OutlinedButton(onClick = { loginFor = p }) { Text(tr("Give {0} a login", p.firstName)) }
                                }
                            }
                            if (vm.user?.playerId == null) TextButton(onClick = { removing = p }) { Text(tr("Remove {0} from household", p.firstName), color = MaterialTheme.colorScheme.error) }
                        }
                    }
                }
            }
            if (guardian) OutlinedButton(onClick = { adding = true }) { Text(tr("+ Add a player")) }

            SectionLabel(tr("Parents & guardians"))
            h?.guardians.orEmpty().forEach { g ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) { Text(g.name + if (g.id == vm.user?.id) tr(" (you)") else "", fontWeight = FontWeight.SemiBold); Text(g.email, style = MaterialTheme.typography.bodySmall) }
                    // Two taps, so nobody is taken out by accident.
                    var sure by remember(g.id) { mutableStateOf(false) }
                    if (guardian && g.id != vm.user?.id)
                        TextButton(onClick = { if (sure) act { vm.api.call("DELETE", "/household/guardians/${g.id}") } else sure = true }) { Text(if (sure) tr("Take {0} out?", g.name) else tr("Remove"), color = MaterialTheme.colorScheme.error) }
                    if (g.id == vm.user?.id && (h?.guardians?.size ?: 0) > 1)
                        TextButton(onClick = { if (sure) act { vm.api.call("POST", "/household/leave"); vm.refreshMe() } else sure = true }) { Text(if (sure) tr("Leave this family?") else tr("Leave this family"), color = MaterialTheme.colorScheme.error) }
                }
            }
            if (guardian) OutlinedButton(onClick = {
                act {
                    val inv: InviteCode = vm.api.send("POST", "/household/invites")
                    val send = Intent(Intent.ACTION_SEND).setType("text/plain")
                        .putExtra(Intent.EXTRA_TEXT, tr("Join our household on Somos Sports: {0}/signup?invite={1}", vm.server, inv.code))
                    ctx.startActivity(Intent.createChooser(send, tr("Invite a guardian")))
                }
            }) { Text(tr("Invite another guardian")) }
            if (guardian) TextButton(onClick = { act { vm.api.call("DELETE", "/household/invites") } }) { Text(tr("Cancel unused invites")) }
            Text(tr("Each guardian gets their own login, notifications and calendar. Nobody shares a password.") + " " + tr("An invite works once, for 14 days."),
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }

    editing?.let { p ->
        var first by remember(p.id) { mutableStateOf(p.firstName) }
        var last by remember(p.id) { mutableStateOf(p.lastName) }
        var birthday by remember(p.id) { mutableStateOf(p.birthdate) }
        AlertDialog(
            onDismissRequest = { editing = null },
            title = { Text(tr("Name and birthday")) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(first, { first = it }, label = { Text(tr("First name")) }, singleLine = true)
                    OutlinedTextField(last, { last = it }, label = { Text(tr("Last name")) }, singleLine = true)
                    OutlinedTextField(birthday, { birthday = it }, label = { Text(tr("Birthday (YYYY-MM-DD)")) }, singleLine = true)
                }
            },
            confirmButton = { TextButton(enabled = first.isNotBlank(), onClick = { act { vm.api.call("PATCH", "/household/players/${p.id}", body("firstName" to first.trim(), "lastName" to last.trim(), "birthdate" to birthday.trim())); editing = null } }) { Text(tr("Save")) } },
            dismissButton = { TextButton(onClick = { editing = null }) { Text(tr("Cancel")) } },
        )
    }
    removing?.let { p ->
        AlertDialog(
            onDismissRequest = { removing = null },
            text = { Text(tr("Remove {0}? Their RSVPs and team spots are removed too.", p.firstName)) },
            confirmButton = { TextButton(onClick = { act { vm.api.call("DELETE", "/household/players/${p.id}") }; removing = null }) { Text(tr("Remove"), color = MaterialTheme.colorScheme.error) } },
            dismissButton = { TextButton(onClick = { removing = null }) { Text(tr("Cancel")) } },
        )
    }
    if (adding) {
        var first by remember { mutableStateOf("") }
        var birthday by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { adding = false },
            title = { Text(tr("Add a player")) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(first, { first = it }, label = { Text(tr("First name")) })
                    OutlinedTextField(birthday, { birthday = it }, label = { Text(tr("Birthday (YYYY-MM-DD)")) })
                }
            },
            confirmButton = { TextButton(onClick = { adding = false; act { vm.api.call("POST", "/household/players", body("firstName" to first, "birthdate" to birthday)) } }) { Text(tr("Add")) } },
            dismissButton = { TextButton(onClick = { adding = false }) { Text(tr("Cancel")) } },
        )
    }
    loginFor?.let { p ->
        var email by remember { mutableStateOf("") }
        var password by remember { mutableStateOf("") }
        var consent by remember { mutableStateOf(false) }
        AlertDialog(
            onDismissRequest = { loginFor = null },
            title = { Text(tr("Login for {0}", p.firstName)) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(if (p.tier == "child") (if (vm.user?.emailVerified == false) tr("Confirm your own email address first (Settings): the consent request is sent there.")
                         else tr("Under 13: schedule only, with no messaging or RSVPs. US law (COPPA) needs your verified consent: we'll email you a notice and a link, and create the login when you confirm."))
                         else tr("13–17: team chat and RSVPs. You can see their activity, and you're copied on any message from an adult."),
                        style = MaterialTheme.typography.bodySmall)
                    OutlinedTextField(email, { email = it }, label = { Text(tr("Email")) }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email))
                    OutlinedTextField(password, { password = it }, label = { Text(tr("Password (8+)")) }, visualTransformation = PasswordVisualTransformation())
                    if (p.tier == "child") Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(consent, { consent = it })
                        Text(tr("I'm {0}'s parent or legal guardian and I consent.", p.firstName), style = MaterialTheme.typography.bodySmall)
                    }
                }
            },
            confirmButton = {
                TextButton(enabled = email.isNotBlank() && password.length >= 8 && (p.tier != "child" || (consent && vm.user?.emailVerified != false)), onClick = {
                    loginFor = null
                    act { vm.api.call("POST", "/household/players/${p.id}/login", body("email" to email, "password" to password, "parentalConsent" to consent)) }
                }) { Text(if (p.tier == "child") tr("Email me the consent request") else tr("Create login")) }
            },
            dismissButton = { TextButton(onClick = { loginFor = null }) { Text(tr("Cancel")) } },
        )
    }
}

@kotlinx.serialization.Serializable private data class ActivityRsvp(val eventId: String, val status: String, val label: String)
@kotlinx.serialization.Serializable private data class ActivityMessage(val id: String, val body: String, val channelName: String)
@kotlinx.serialization.Serializable private data class TeenActivity(val rsvps: List<ActivityRsvp> = emptyList(), val messages: List<ActivityMessage> = emptyList())

/** What a teen with their own login has been doing: recent answers and messages, for their guardians. */
@Composable
private fun TeenActivityList(vm: AppViewModel, playerId: String) {
    var a by remember(playerId) { mutableStateOf<TeenActivity?>(null) }
    LaunchedEffect(playerId) { a = runCatching { vm.api.get<TeenActivity>("/household/players/$playerId/activity") }.getOrNull() }
    val x = a ?: return
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(tr("Recent RSVPs"), style = MaterialTheme.typography.labelMedium)
        x.rsvps.forEach { Text("${it.label} · ${trv(it.status)}", style = MaterialTheme.typography.bodySmall) }
        if (x.rsvps.isEmpty()) Text(tr("None yet"), style = MaterialTheme.typography.bodySmall)
        Text(tr("Recent messages"), style = MaterialTheme.typography.labelMedium)
        x.messages.forEach { Text("${it.channelName.ifEmpty { tr("Direct message") }}: ${it.body}", style = MaterialTheme.typography.bodySmall) }
        if (x.messages.isEmpty()) Text(tr("None yet"), style = MaterialTheme.typography.bodySmall)
    }
}
