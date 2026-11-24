@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)

package app.teamledger.android.ui.screens

import app.teamledger.android.ui.trv
import app.teamledger.android.ui.familyName
import app.teamledger.android.ui.trn

import app.teamledger.android.ui.tr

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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.teamledger.android.data.Sport
import app.teamledger.android.ui.AppViewModel
import app.teamledger.android.ui.Display
import app.teamledger.android.ui.components.Dot
import app.teamledger.android.ui.components.ErrorText
import app.teamledger.android.ui.components.SectionLabel
import app.teamledger.android.ui.hex
import app.teamledger.android.ui.kicker
import kotlinx.coroutines.launch

/** Everything about you: teams, family, clubs, calendar sync and settings. */
@Composable
fun MeScreen(
    vm: AppViewModel,
    onTeam: (String) -> Unit,
    onJoin: (String) -> Unit,
    onDiscover: () -> Unit,
    onFamily: () -> Unit,
    onCalendar: () -> Unit,
    onSettings: () -> Unit,
    onNotifications: () -> Unit,
    onRefs: () -> Unit = {},
    onOrgs: () -> Unit = {},
    onHighlights: () -> Unit = {},
    onPayments: () -> Unit = {},
    onPlayerProfile: (String) -> Unit = {},
    onRoles: () -> Unit = {},
    onSubbing: () -> Unit = {},
    /** Opens the screen for something in Needs you: "event/ID", "form/ID?player=P", "refs", "reports". */
    onRoute: (String) -> Unit = {},
    onImports: () -> Unit = {},
) {
    val u = vm.user ?: return
    var showNeeds by remember { mutableStateOf(false) }
    androidx.compose.runtime.LaunchedEffect(Unit) { vm.refreshNeeds() }
    if (showNeeds) NeedsSheet(vm, onDismiss = { showNeeds = false }) { n ->
        showNeeds = false
        when (n.kind) {
            "form" -> n.id.split(":").let { onRoute("form/${it[0]}?player=${it.getOrNull(1).orEmpty()}") }
            "ref_request" -> onRoute("refs")
            "sub_offer" -> n.eventId?.let { onRoute("event/$it") }
            "report" -> onRoute("reports")
            "family_link" -> onRoute("link/" + n.id.removePrefix("link:"))
            "families" -> onRoute("families/" + n.id.removePrefix("families:"))
        }
    }
    var askingCode by remember { mutableStateOf(false) }
    var creating by remember { mutableStateOf(false) }
    var code by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val kids = vm.household?.players.orEmpty()
    val rowColors = ListItemDefaults.colors(containerColor = Color.Transparent)

    Column(Modifier.fillMaxSize()) {
        TopAppBar(title = { Text(tr("Me"), fontWeight = FontWeight.Bold) })
        Column(Modifier.verticalScroll(rememberScrollState()).padding(bottom = 24.dp)) {
            Row(Modifier.padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                Box(Modifier.size(54.dp).background(MaterialTheme.colorScheme.primary, CircleShape), contentAlignment = Alignment.Center) {
                    Text(u.name.split(" ").take(2).mapNotNull { it.firstOrNull()?.toString() }.joinToString(""), color = MaterialTheme.colorScheme.onPrimary, fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = 20.sp)
                }
                Column {
                    Text(u.name, fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = 22.sp)
                    Text(u.email, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    vm.household?.let { Text(familyName(it.name).uppercase(), style = kicker(12), color = MaterialTheme.colorScheme.primary) }
                }
            }
            ListItem(modifier = Modifier.clickable(onClick = onNotifications), colors = rowColors, headlineContent = { Text(tr("Notifications")) },
                trailingContent = { if (vm.unreadNotifications > 0) Text("${vm.unreadNotifications} new", color = MaterialTheme.colorScheme.secondary, fontWeight = FontWeight.Bold) })
            ListItem(modifier = Modifier.clickable { showNeeds = true }, colors = rowColors, headlineContent = { Text(tr("Needs you")) },
                trailingContent = {
                    if (vm.needs.isNotEmpty()) Text("${vm.needs.size}", color = MaterialTheme.colorScheme.onSecondary, fontWeight = FontWeight.Bold,
                        modifier = Modifier.background(MaterialTheme.colorScheme.secondary, androidx.compose.foundation.shape.RoundedCornerShape(50)).padding(horizontal = 8.dp, vertical = 1.dp))
                    else Text(tr("All caught up"), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                })

            SectionLabel(tr("Your teams · {0}", vm.teams.size))
            vm.teams.forEach { t ->
                Card(
                    Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp).clickable { onTeam(t.id) },
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow),
                ) {
                    Row(Modifier.padding(12.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Box(Modifier.width(6.dp).height(56.dp).background(hex(t.color)))
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(t.name, fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = 19.sp)
                            Text(listOfNotNull(Sport.of(t.sport).let { "${it.emoji} ${it.label}" }, t.ageGroup, t.season).joinToString(" · "),
                                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            val mine = kids.filter { it.id in t.myPlayerIds }
                            if (mine.isNotEmpty()) Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                mine.forEach { k -> Row(verticalAlignment = Alignment.CenterVertically) { Dot(hex(k.color), 8.dp); Text(" ${k.firstName}", style = MaterialTheme.typography.labelMedium) } }
                            }
                            if (t.pendingRequests > 0) Text(trn(t.pendingRequests, "1 request to join", "{0} requests to join"),
                                color = MaterialTheme.colorScheme.secondary, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.labelMedium)
                        }
                        Text(when (t.access) { "staff" -> tr("You coach"); "club" -> tr("Club staff"); "player" -> tr("You play"); else -> tr("Family") },
                            color = if (t.access == "staff") MaterialTheme.colorScheme.secondary else MaterialTheme.colorScheme.primary,
                            fontWeight = FontWeight.Bold, style = MaterialTheme.typography.labelMedium)
                    }
                }
            }
            if (vm.teams.isEmpty()) Text(tr("Not on a team yet. Enter the code your coach sent, or find a team near you."), Modifier.padding(16.dp), color = MaterialTheme.colorScheme.onSurfaceVariant)
            Action(tr("Join with an invite code")) { askingCode = true }
            Action(tr("Find a team near you"), onDiscover)
            if (u.tier == "adult") Action(tr("Start a team")) { creating = true }

            vm.household?.let { h ->
                SectionLabel(h.name)
                h.players.forEach { p ->
                    ListItem(
                        modifier = Modifier.clickable(onClick = onFamily), colors = rowColors,
                        leadingContent = { Box(Modifier.size(34.dp).background(hex(p.color), CircleShape), contentAlignment = Alignment.Center) { Text(p.firstName.take(1), color = Color.White, fontWeight = FontWeight.Bold) } },
                        headlineContent = { Text("${p.firstName} ${p.lastName}", fontWeight = FontWeight.SemiBold) },
                        supportingContent = { Text(p.teams.joinToString { it.name }.ifEmpty { tr("Not on a team yet") }) },
                        trailingContent = { Text(tr("Age {0}", p.age)) },
                    )
                }
                ListItem(modifier = Modifier.clickable(onClick = onFamily), colors = rowColors, headlineContent = { Text(tr("Kids, logins and guardians")) },
                    trailingContent = { Text("${h.guardians.size} guardians") })
            }
            if (vm.clubs.isNotEmpty()) {
                SectionLabel(tr("Clubs"))
                vm.clubs.forEach { c -> ListItem(colors = rowColors, headlineContent = { Text(c.name, fontWeight = FontWeight.SemiBold) }, supportingContent = { Text(c.roles.joinToString { trv(it) }) }) }
            }
            SectionLabel(tr("Games and leagues"))
            if (vm.user?.tier == "adult" || vm.roles?.roles?.contains("player") == true)
                ListItem(modifier = Modifier.clickable(onClick = onSubbing), colors = rowColors, headlineContent = { Text(tr("Subbing")) })
            (vm.user?.playerId ?: vm.roles?.selfPlayerId)?.let { pid ->
                ListItem(modifier = Modifier.clickable { onPlayerProfile(pid) }, colors = rowColors, headlineContent = { Text(tr("My player profile")) })
            }
            ListItem(modifier = Modifier.clickable(onClick = onPayments), colors = rowColors, headlineContent = { Text(tr("Payments")) })
            ListItem(modifier = Modifier.clickable(onClick = onHighlights), colors = rowColors, headlineContent = { Text(tr("My highlights")) })
            ListItem(modifier = Modifier.clickable(onClick = onRefs), colors = rowColors, headlineContent = { Text(tr("Refereeing")) })
            var canImport by remember { mutableStateOf(false) }
            androidx.compose.runtime.LaunchedEffect(Unit) { canImport = runCatching { vm.api.get<ImportsResponse>("/imports").scopes.isNotEmpty() }.getOrDefault(false) }
            if (canImport) ListItem(modifier = Modifier.clickable(onClick = onImports), colors = rowColors, headlineContent = { Text(tr("Bring your data")) },
                supportingContent = { Text(tr("Move rosters, schedules and forms over from another app or a spreadsheet")) })
            ListItem(modifier = Modifier.clickable(onClick = onOrgs), colors = rowColors, headlineContent = { Text(tr("Leagues and organizations")) })
            SectionLabel(tr("More"))
            ListItem(modifier = Modifier.clickable(onClick = onCalendar), colors = rowColors, headlineContent = { Text(tr("Calendar sync")) })
            ListItem(modifier = Modifier.clickable(onClick = onRoles), colors = rowColors, headlineContent = { Text(tr("What you do here")) }, supportingContent = { Text(vm.roles?.roles?.joinToString { trv(it) }.orEmpty()) })
            ListItem(modifier = Modifier.clickable(onClick = onSettings), colors = rowColors, headlineContent = { Text(tr("Settings")) })
            ErrorText(error)
        }
    }
    if (askingCode) AlertDialog(
        onDismissRequest = { askingCode = false },
        title = { Text(tr("Join a team")) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(tr("Coaches share a code for each team. Each parent or guardian joins with their own login."))
                OutlinedTextField(code, { code = it.uppercase() }, label = { Text(tr("Invite code")) }, singleLine = true)
            }
        },
        confirmButton = { TextButton(enabled = code.isNotBlank(), onClick = { askingCode = false; onJoin(code.trim()); code = "" }) { Text(tr("Next")) } },
        dismissButton = { TextButton(onClick = { askingCode = false }) { Text(tr("Cancel")) } },
    )
    if (creating) CreateTeamDialog(vm) { creating = false; scope.launch { runCatching { vm.refreshMe() }.onFailure { error = it.userMessage() } } }
}

@Composable
private fun Action(text: String, onClick: () -> Unit) {
    Text(text, color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.SemiBold,
        modifier = Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 12.dp))
}
