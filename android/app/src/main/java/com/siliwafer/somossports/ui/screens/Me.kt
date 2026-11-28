@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)

package com.siliwafer.somossports.ui.screens

import com.siliwafer.somossports.ui.components.*
import com.siliwafer.somossports.ui.Tl
import com.siliwafer.somossports.ui.heavy
import androidx.compose.foundation.border
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind

import com.siliwafer.somossports.ui.trv
import com.siliwafer.somossports.ui.familyName
import com.siliwafer.somossports.ui.trn

import com.siliwafer.somossports.ui.tr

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
import com.siliwafer.somossports.data.Sport
import com.siliwafer.somossports.ui.AppViewModel
import com.siliwafer.somossports.ui.Display
import com.siliwafer.somossports.ui.components.Dot
import com.siliwafer.somossports.ui.components.ErrorText
import com.siliwafer.somossports.ui.components.SectionLabel
import com.siliwafer.somossports.ui.hex
import com.siliwafer.somossports.ui.kicker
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
    onTickets: () -> Unit = {},
    onScan: () -> Unit = {},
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
            else -> routeForPath(n.href)?.let(onRoute)
        }
    }
    var askingCode by remember { mutableStateOf(false) }
    var creating by remember { mutableStateOf(false) }
    var code by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val kids = vm.household?.players.orEmpty()
    val rowColors = ListItemDefaults.colors(containerColor = Color.Transparent)

    var canImport by remember { mutableStateOf(false) }
    androidx.compose.runtime.LaunchedEffect(Unit) { canImport = runCatching { vm.api.get<ImportsResponse>("/imports").scopes.isNotEmpty() }.getOrDefault(false) }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(bottom = 24.dp)) {
        PageHeader(tr("Me"), vm.household?.let { familyName(it.name) })
        Column(Modifier.padding(horizontal = 16.dp).padding(top = 14.dp), verticalArrangement = Arrangement.spacedBy(22.dp)) {
            CardStack {
                Row(Modifier.fillMaxWidth().kitStripes(Tl.stripe).padding(16.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                    Box(Modifier.size(56.dp).background(Tl.accent, RoundedCornerShape(14.dp)), contentAlignment = Alignment.Center) {
                        Text(u.name.split(" ").take(2).mapNotNull { it.firstOrNull()?.uppercase() }.joinToString(""), color = Color.White, style = heavy(27))
                    }
                    Column {
                        Text(u.name, style = MaterialTheme.typography.titleLarge.copy(fontFamily = com.siliwafer.somossports.ui.Body, fontStyle = androidx.compose.ui.text.font.FontStyle.Normal, fontWeight = FontWeight.SemiBold, fontSize = 21.sp), color = Tl.text)
                        Text(u.email, style = MaterialTheme.typography.bodyMedium, color = Tl.muted, maxLines = 1)
                    }
                }
                CardDivider()
                MenuRow("bell", tr("Notifications"), badge = vm.unreadNotifications, onClick = onNotifications)
                CardDivider()
                MenuRow("alertcircle", tr("Needs you"), detail = if (vm.needs.isEmpty()) tr("All caught up") else null, badge = vm.needs.size, tint = Tl.accentText) { showNeeds = true }
            }

            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                SectionCaps(tr("Your teams"), vm.teams.size)
                if (vm.teams.isEmpty()) Text(if (u.isKidLogin) tr("Not on a team yet. Your parent or guardian adds you to teams.") else tr("Not on a team yet. Enter the code your coach sent, or find a team near you."),
                    color = Tl.muted, modifier = Modifier.fillMaxWidth().card().padding(16.dp))
                else CardStack {
                    vm.teams.forEachIndexed { i, t ->
                        if (i > 0) CardDivider()
                        val mine = kids.filter { it.id in t.myPlayerIds }
                        val color = hex(mine.firstOrNull()?.color ?: t.color)
                        Row(Modifier.fillMaxWidth().clickable { onTeam(t.id) }.padding(horizontal = 16.dp, vertical = 14.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                            Box(Modifier.size(48.dp).background(color.copy(alpha = 0.14f), RoundedCornerShape(12.dp)).border(1.5.dp, color.copy(alpha = 0.45f), RoundedCornerShape(12.dp)), contentAlignment = Alignment.Center) {
                                Text((t.ageGroup?.replace(" ", "")?.take(4)?.ifEmpty { null } ?: Sport.of(t.sport).label.take(2)).uppercase(), style = heavy(20), color = color, maxLines = 1)
                            }
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                Text(t.name.uppercase(), style = heavy(22), color = Tl.text)
                                Text("${Sport.of(t.sport).label} · ${t.season}", style = MaterialTheme.typography.bodyMedium, color = Tl.muted)
                                Row(Modifier.padding(start = 3.dp, top = 3.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    mine.forEach { k -> SlantTag(k.firstName, hex(k.color)) }
                                    SlantTag(when (t.access) { "staff" -> tr("You coach"); "club" -> tr("Club staff"); "player" -> tr("You play"); else -> tr("Family") }, plain = true)
                                }
                                if (t.pendingRequests > 0) Text(trn(t.pendingRequests, "1 request to join", "{0} requests to join"),
                                    color = Tl.accentText, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.labelMedium)
                            }
                            Chevron()
                        }
                    }
                }
                if (!u.isKidLogin) {
                    Row(Modifier.padding(top = 6.dp).fillMaxWidth().clip(RoundedCornerShape(16.dp)).drawBehind {
                        drawRoundRect(Color(0xFF8B93A5).copy(alpha = 0.5f), style = androidx.compose.ui.graphics.drawscope.Stroke(width = 1.5.dp.toPx(), pathEffect = androidx.compose.ui.graphics.PathEffect.dashPathEffect(floatArrayOf(4.dp.toPx(), 4.dp.toPx()))),
                            cornerRadius = androidx.compose.ui.geometry.CornerRadius(16.dp.toPx()))
                    }.clickable { askingCode = true }.padding(16.dp), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                        LineIcon("plus", null, size = 18.dp, tint = Tl.accentText, stroke = 2.2f)
                        Text(tr("Join with an invite code").uppercase(), style = kicker(18), color = Tl.accentText, modifier = Modifier.padding(start = 8.dp))
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        BlockButton(tr("Find a team"), Modifier.weight(1f), BlockKind.Secondary, icon = "search", onClick = onDiscover)
                        if (u.tier == "adult") BlockButton(tr("Start a team"), Modifier.weight(1f), BlockKind.Secondary, icon = "plus") { creating = true }
                    }
                }
            }

            vm.household?.let { h ->
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    SectionCaps(familyName(h.name))
                    CardStack {
                        h.players.forEach { p ->
                            Row(Modifier.fillMaxWidth().clickable(onClick = onFamily).padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                                Box(Modifier.size(38.dp).background(hex(p.color).copy(alpha = 0.16f), RoundedCornerShape(10.dp)), contentAlignment = Alignment.Center) { Text(p.firstName.take(1), color = hex(p.color), style = heavy(20)) }
                                Column(Modifier.weight(1f)) {
                                    Text("${p.firstName} ${p.lastName}", fontWeight = FontWeight.SemiBold, color = Tl.text)
                                    Text(p.teams.joinToString { it.name }.ifEmpty { tr("Not on a team yet") }, style = MaterialTheme.typography.bodySmall, color = Tl.muted, maxLines = 1)
                                }
                                Text(tr("Age {0}", p.age), style = MaterialTheme.typography.bodySmall, color = Tl.muted)
                            }
                            CardDivider()
                        }
                        MenuRow("family", tr("Kids, logins and guardians"), detail = "${h.guardians.size}", onClick = onFamily)
                    }
                }
            }
            if (vm.clubs.isNotEmpty()) Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                SectionCaps(tr("Clubs"))
                CardStack {
                    vm.clubs.forEachIndexed { i, c ->
                        if (i > 0) CardDivider()
                        // Club pages (teams, roles, payouts) are on the web for now: tap to open it there.
                        val ctx = androidx.compose.ui.platform.LocalContext.current
                        Row(Modifier.fillMaxWidth().clickable { ctx.startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse(vm.server.trimEnd('/') + "/club/" + c.id))) }.padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                            IconTile("club", size = 40.dp)
                            Column(Modifier.weight(1f)) { Text(c.name, fontWeight = FontWeight.SemiBold, color = Tl.text); Text(c.roles.joinToString { trv(it) }, style = MaterialTheme.typography.bodySmall, color = Tl.muted) }
                            Text(tr("Manage on the web") + " ↗", style = MaterialTheme.typography.bodySmall, color = Tl.muted)
                        }
                    }
                }
            }
            CardStack {
                val rows = buildList<Triple<String, String, () -> Unit>> {
                    if (!u.isKidLogin && (u.tier == "adult" || vm.roles?.roles?.contains("player") == true)) add(Triple("sync", tr("Subbing"), onSubbing))
                    (vm.user?.playerId ?: vm.roles?.selfPlayerId)?.let { pid -> add(Triple("me", tr("My player profile")) { onPlayerProfile(pid) }) }
                    if (!u.isKidLogin) add(Triple("money", tr("Payments"), onPayments))
                    if (!u.isKidLogin) add(Triple("ticket", tr("Tickets"), onTickets))
                    if (vm.roles?.orgs?.isNotEmpty() == true) add(Triple("check", tr("Scan tickets"), onScan))
                    add(Triple("video", tr("My highlights"), onHighlights))
                    add(Triple("whistle", tr("Refereeing"), onRefs))
                    if (!u.isKidLogin) add(Triple("trophy", tr("Leagues and organizations"), onOrgs))
                    if (canImport) add(Triple("upload", tr("Bring your data"), onImports))
                }
                rows.forEachIndexed { i, (icon, title, go) -> if (i > 0) CardDivider(); MenuRow(icon, title, onClick = go) }
            }
            CardStack {
                MenuRow("sync", tr("Calendar sync"), onClick = onCalendar)
                CardDivider()
                MenuRow("me", tr("What you do here"), detail = vm.roles?.roles?.joinToString { trv(it) }, onClick = onRoles)
                CardDivider()
                MenuRow("settings", tr("Settings"), onClick = onSettings)
            }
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
