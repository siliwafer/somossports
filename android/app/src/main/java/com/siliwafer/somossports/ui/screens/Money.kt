@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class, androidx.compose.foundation.layout.ExperimentalLayoutApi::class)

package com.siliwafer.somossports.ui.screens

import com.siliwafer.somossports.data.moneyCents
import com.siliwafer.somossports.ui.tr

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.LifecycleResumeEffect
import com.siliwafer.somossports.data.*
import com.siliwafer.somossports.ui.AppViewModel
import com.siliwafer.somossports.ui.Display
import com.siliwafer.somossports.ui.components.BackBar
import com.siliwafer.somossports.ui.components.ErrorText
import com.siliwafer.somossports.ui.components.SectionLabel
import com.siliwafer.somossports.ui.kicker
import com.siliwafer.somossports.ui.timeOf
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.LocalDate

// ---------- Payments ----------

/** What your family owes and has paid (and league fees for teams you coach). Paying opens Stripe Checkout in the browser. */
@Composable
fun PaymentsScreen(vm: AppViewModel, onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var p by remember { mutableStateOf<MyPayments?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    suspend fun load() { try { p = vm.api.get("/payments"); error = null } catch (e: Exception) { error = e.userMessage() } }
    // Back from the browser: check whether it went through.
    LifecycleResumeEffect(Unit) { scope.launch { load() }; onPauseOrDispose { } }
    Column(Modifier.fillMaxSize()) {
        BackBar(tr("Payments"), onBack)
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            ErrorText(error)
            val d = p ?: return@Column
            if (d.provider == "test") Text(tr("Development server: paying marks it paid without charging a card."), style = MaterialTheme.typography.bodySmall)
            if (d.provider == null) Text(tr("Card payments aren't set up on this server yet. Your coach or league can mark cash or checks as paid."), style = MaterialTheme.typography.bodySmall)
            SectionLabel(tr("Due"))
            if (d.due.isEmpty()) Text(tr("Nothing due. You're all paid up."), color = MaterialTheme.colorScheme.onSurfaceVariant)
            d.due.forEach { l ->
                LineRow(l) {
                    if (l.canPay && d.provider != null) Button(onClick = {
                        scope.launch { try { val c: CheckoutUrl = vm.api.send("POST", "/payments/${l.id}/checkout"); context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(vm.absolute(c.url)))); load() } catch (e: Exception) { error = e.userMessage() } }
                    }) { Text(tr("Pay")) }
                }
            }
            if (d.paid.isNotEmpty()) {
                SectionLabel(tr("History"))
                d.paid.forEach { l -> LineRow(l) {} }
            }
        }
    }
}

@Composable
fun LineRow(l: PaymentLine, trailing: @Composable () -> Unit) {
    Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Column(Modifier.weight(1f)) {
            Text("${l.title}${l.playerName?.let { " · $it" } ?: ""}", fontWeight = FontWeight.SemiBold)
            val bits = buildList {
                add(l.from); if (l.teamId != null) add(l.payer)
                when (l.status) {
                    "paid" -> add(tr(if (l.method == "cash") "paid in cash or check {0}" else "paid {0}", l.paidAt?.let { dayTime(it).substringBeforeLast(',') } ?: ""))
                    "waived" -> add(tr("waived"))
                    else -> l.dueAt?.let { add(tr("due {0}", dayTime(it).substringBeforeLast(','))) }
                }
            }
            Text(bits.joinToString(" · "), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Text(money(l.amountCents), fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = 18.sp)
        trailing()
    }
}

// ---------- Forms ----------

/** Fill in and sign a form for one of your players; staff see who's done. */
@Composable
fun FormFillScreen(vm: AppViewModel, formId: String, initialPlayer: String?, onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    var form by remember { mutableStateOf<TLForm?>(null) }
    var todos by remember { mutableStateOf<List<FormTodo>>(emptyList()) }
    var status by remember { mutableStateOf<FormStatus?>(null) }
    var player by remember { mutableStateOf(initialPlayer) }
    val answers = remember { mutableStateMapOf<String, String>() }
    var signed by remember { mutableStateOf("") }
    var done by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(formId) {
        try {
            form = vm.api.get("/forms/$formId")
            todos = vm.api.get<List<FormTodo>>("/forms/todo").filter { it.form.id == formId }
            if (player == null || todos.none { it.playerId == player }) player = todos.firstOrNull()?.playerId
            if (form?.canManage == true) status = vm.api.get("/forms/$formId/responses")
        } catch (e: Exception) { error = e.userMessage() }
    }
    Column(Modifier.fillMaxSize()) {
        BackBar(form?.title ?: tr("Form"), onBack)
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            ErrorText(error)
            val f = form ?: return@Column
            Text(f.from, style = MaterialTheme.typography.bodySmall)
            if (done) Text(tr("Signed. Thank you."), color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.Bold)
            if (todos.isNotEmpty()) {
                if (todos.size > 1) FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    todos.forEach { t -> FilterChip(player == t.playerId, { player = t.playerId }, label = { Text(t.playerName) }) }
                }
                f.body?.let { Text(it, Modifier.background(MaterialTheme.colorScheme.surfaceContainerLow, RoundedCornerShape(8.dp)).padding(12.dp)) }
                f.fields.forEach { fld ->
                    if (fld.type == "yesno") Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(fld.label + if (fld.required) " *" else "", Modifier.weight(1f))
                        FilterChip(answers[fld.id] == "yes", { answers[fld.id] = "yes" }, label = { Text(tr("Yes")) })
                        FilterChip(answers[fld.id] == "no", { answers[fld.id] = "no" }, label = { Text(tr("No")) })
                    } else if (fld.type == "date") {
                        // Stored as YYYY-MM-DD, like the web's date field.
                        val picked = answers[fld.id]?.let { runCatching { java.time.LocalDate.parse(it) }.getOrNull() }
                        OutlinedButton(onClick = {
                            val d = picked ?: java.time.LocalDate.now()
                            android.app.DatePickerDialog(ctx, { _, y, m, day -> answers[fld.id] = java.time.LocalDate.of(y, m + 1, day).toString() }, d.year, d.monthValue - 1, d.dayOfMonth).show()
                        }, Modifier.fillMaxWidth()) {
                            Text(fld.label + (if (fld.required) " *" else "") + (picked?.let { ": " + it.format(java.time.format.DateTimeFormatter.ofLocalizedDate(java.time.format.FormatStyle.MEDIUM)) } ?: ""))
                        }
                    } else OutlinedTextField(answers[fld.id] ?: "", { answers[fld.id] = it }, Modifier.fillMaxWidth(), label = { Text(fld.label + if (fld.required) " *" else "") }, singleLine = fld.type != "longtext", minLines = if (fld.type == "longtext") 2 else 1)
                }
                OutlinedTextField(signed, { signed = it }, Modifier.fillMaxWidth(), label = { Text(tr("Type your full name to sign")) }, singleLine = true)
                Text(tr("Signing for {0}. Your name, the date and time are recorded.", todos.firstOrNull { it.playerId == player }?.playerName ?: ""), style = MaterialTheme.typography.bodySmall)
                Button(onClick = {
                    val pid = player ?: return@Button
                    scope.launch {
                        try {
                            vm.api.call("POST", "/forms/$formId/responses", body("playerId" to pid, "signedName" to signed, "answers" to answers.toMap()))
                            done = true; answers.clear(); todos = todos.filter { it.playerId != pid }; player = todos.firstOrNull()?.playerId; error = null
                        } catch (e: Exception) { error = e.userMessage() }
                    }
                }) { Text(tr("Sign and submit")) }
            }
            if (status != null) {
                // Staff: nudge everyone who hasn't signed, or share the link anywhere.
                val ctx = androidx.compose.ui.platform.LocalContext.current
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
                                val r: com.siliwafer.somossports.data.RemindResult = vm.api.send("POST", "/forms/$formId/remind", body("chat" to (alsoChat && f.teamId != null)))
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
                    Column(Modifier.fillMaxWidth().clickable { open = !open }.padding(vertical = 6.dp)) {
                        Row { Text(row.name, Modifier.weight(1f), fontWeight = FontWeight.SemiBold); Text(if (row.response == null) tr("Missing") else tr("Signed"), color = if (row.response == null) MaterialTheme.colorScheme.secondary else MaterialTheme.colorScheme.primary, fontWeight = FontWeight.Bold) }
                        if (open) row.response?.let { r ->
                            f.fields.forEach { fld -> r.answers[fld.id]?.let { Text("${fld.label}: $it", style = MaterialTheme.typography.bodySmall) } }
                            Text(tr("Signed by {0}, {1}", r.signedName, dayTime(r.signedAt)), style = MaterialTheme.typography.bodySmall)
                        }
                    }
                }
            }
        }
    }
}

// ---------- Team: dues, forms, stats ----------

/** On a team page: dues and shared costs, forms, and season stats. */
@Composable
fun TeamExtras(vm: AppViewModel, teamId: String, staff: Boolean, onForm: (String) -> Unit) {
    val scope = rememberCoroutineScope()
    var charges by remember { mutableStateOf<List<Charge>>(emptyList()) }
    var forms by remember { mutableStateOf<List<TLForm>>(emptyList()) }
    var stats by remember { mutableStateOf<TeamStats?>(null) }
    var open by remember { mutableStateOf<String?>(null) }
    var asking by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    suspend fun load() {
        try { charges = vm.api.get("/teams/$teamId/charges"); forms = vm.api.get("/teams/$teamId/forms"); stats = vm.api.get("/teams/$teamId/stats") } catch (e: Exception) { error = e.userMessage() }
    }
    fun act(op: suspend () -> Unit) = scope.launch { try { op(); load() } catch (e: Exception) { error = e.userMessage() } }
    LaunchedEffect(teamId) { load() }
    ErrorText(error)
    SectionLabel(tr("Dues and costs"))
    charges.forEach { c ->
        Column(Modifier.fillMaxWidth().clickable { open = if (open == c.id) null else c.id }.padding(vertical = 6.dp)) {
            Text(c.title, fontWeight = FontWeight.SemiBold)
            Text(listOfNotNull(if (c.kind == "dues") tr("{0} a player", money(c.amountCents)) else tr("{0} split", money(c.amountCents)), c.dueAt?.let { tr("due {0}", dayTime(it).substringBeforeLast(',')) }, if (c.canManage) tr("{0}/{1} paid", c.totals.paidLines, c.totals.lines) else null).joinToString(" · "),
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        if (open == c.id) {
            c.note?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
            c.lines.forEach { l ->
                LineRow(l) {
                    if (c.canManage) {
                        if (l.status == "due") {
                            TextButton(onClick = { act { vm.api.call("PATCH", "/payments/${l.id}", body("status" to "paid")) } }) { Text(tr("Paid")) }
                            TextButton(onClick = { act { vm.api.call("PATCH", "/payments/${l.id}", body("status" to "waived")) } }) { Text(tr("Waive")) }
                        } else if (l.status == "paid" && (l.method == "card" || l.method == "test")) {
                            // Two taps: the money goes back to the family's card.
                            var sure by remember(l.id) { mutableStateOf(false) }
                            TextButton(onClick = { if (sure) act { vm.api.call("POST", "/payments/${l.id}/refund") } else sure = true }) { Text(if (sure) tr("Refund {0} to their card?", money(l.amountCents)) else tr("Refund"), color = MaterialTheme.colorScheme.error) }
                        } else if (l.status == "refunded") Text(tr("Refunded"), fontWeight = FontWeight.Bold)
                        else TextButton(onClick = { act { vm.api.call("PATCH", "/payments/${l.id}", body("status" to "due")) } }) { Text(tr("Undo")) }
                    } else Text(when (l.status) { "paid" -> tr("Paid"); "due" -> tr("Due"); "refunded" -> tr("Refunded"); else -> tr("Waived") }, fontWeight = FontWeight.Bold)
                }
            }
        }
    }
    if (charges.isEmpty()) Text(if (staff) tr("Ask families for dues, or split a cost like a tournament fee.") else tr("Nothing owed to this team."), color = MaterialTheme.colorScheme.onSurfaceVariant)
    if (staff) OutlinedButton(onClick = { asking = true }) { Text(tr("+ Request payment")) }

    SectionLabel(tr("Forms"))
    forms.forEach { f ->
        Row(Modifier.fillMaxWidth().clickable { onForm(f.id) }.padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) { Text(f.title, fontWeight = FontWeight.SemiBold); Text(f.from, style = MaterialTheme.typography.bodySmall) }
            Text("${f.done}/${f.total}", fontWeight = FontWeight.Bold, color = if (f.done < f.total) MaterialTheme.colorScheme.secondary else MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
    if (forms.isEmpty()) Text(if (staff) tr("Add a waiver or medical form; families sign it from Today.") else tr("No forms for this team."), color = MaterialTheme.colorScheme.onSurfaceVariant)
    if (staff) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        OutlinedButton(onClick = { act { vm.api.call("POST", "/teams/$teamId/forms", body("kind" to "waiver")) } }) { Text(tr("+ Waiver")) }
        OutlinedButton(onClick = { act { vm.api.call("POST", "/teams/$teamId/forms", body("kind" to "medical")) } }) { Text(tr("+ Medical form")) }
    }

    stats?.let { s ->
        if (s.record.w + s.record.l + s.record.t > 0 || s.players.any { it.totals.isNotEmpty() }) {
            SectionLabel(tr("Season {0}–{1}{2}", s.record.w, s.record.l, if (s.record.t > 0) "–${s.record.t}" else ""))
            val cols = s.kinds.filter { k -> s.players.any { it.totals[k.id] != null } }
            s.players.filter { it.games > 0 || it.points > 0 || it.totals.isNotEmpty() }.forEach { p ->
                Column(Modifier.padding(vertical = 4.dp)) {
                    Row { Text("${p.jersey?.let { "#$it " } ?: ""}${p.name}", Modifier.weight(1f), fontWeight = FontWeight.SemiBold); Text(tr("{0} pts · {1} GP", p.points, p.games), fontWeight = FontWeight.Bold) }
                    Text(cols.mapNotNull { k -> p.totals[k.id]?.let { "${k.label} $it" } }.joinToString(" · "), style = MaterialTheme.typography.bodySmall)
                }
            }
        }
    }

    if (asking) {
        var kind by remember { mutableStateOf("dues") }
        var title by remember { mutableStateOf("") }
        var amount by remember { mutableStateOf("") }
        var due by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { asking = false },
            title = { Text(tr("Request payment")) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        FilterChip(kind == "dues", { kind = "dues" }, label = { Text(tr("Dues")) })
                        FilterChip(kind == "expense", { kind = "expense" }, label = { Text(tr("Split a cost")) })
                    }
                    OutlinedTextField(title, { title = it }, label = { Text(tr("What for")) }, singleLine = true)
                    OutlinedTextField(amount, { amount = it }, label = { Text(if (kind == "dues") tr("Per player ($)") else tr("Total to split ($)")) }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), singleLine = true)
                    OutlinedTextField(due, { due = it }, label = { Text(tr("Due (YYYY-MM-DD, optional)")) }, singleLine = true)
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    val cents = moneyCents(amount)
                    if (cents == null || title.isBlank()) { error = tr("Enter what it's for and an amount"); return@TextButton }
                    val dueAt = runCatching { LocalDate.parse(due).atTime(23, 59).atZone(java.time.ZoneId.systemDefault()).toInstant().toString() }.getOrNull()
                    act { vm.api.call("POST", "/teams/$teamId/charges", body("kind" to kind, "title" to title, "amountCents" to cents, "dueAt" to dueAt)); asking = false }
                }) { Text(tr("Send to families")) }
            },
            dismissButton = { TextButton(onClick = { asking = false }) { Text(tr("Cancel")) } },
        )
    }
}

// ---------- Live score ----------

/** Live score: a scoreboard for everyone, and the scorebook for whoever keeps score. */
@Composable
fun GameScore(vm: AppViewModel, eventId: String, compact: Boolean = false) {
    val scope = rememberCoroutineScope()
    var sheet by remember { mutableStateOf<GameSheet?>(null) }
    var player by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var confirmFinal by remember { mutableStateOf(false) }
    LaunchedEffect(eventId) {
        while (true) {
            runCatching { sheet = vm.api.get("/events/$eventId/score") }
            delay(5000)
            if (sheet?.score?.isLive != true) delay(25_000)
        }
    }
    fun act(op: suspend () -> GameSheet) = scope.launch { try { sheet = op(); error = null } catch (e: Exception) { error = e.userMessage() } }
    fun set(vararg pairs: Pair<String, Any?>) = act { vm.api.send("PUT", "/events/$eventId/score", body(*pairs)) }
    fun stat(id: String, side: String) = act { vm.api.send("POST", "/events/$eventId/stats", body("stat" to id, "side" to side, "playerId" to if (side == "us" && player.isNotEmpty()) player else null)) }
    val sh = sheet ?: return
    if (sh.score == null && !sh.canKeep) return
    val s = sh.score
    Card(Modifier.fillMaxWidth(), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (s != null) Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) { Text(s.teamName.uppercase(), style = kicker(11)); Text("${s.us}", fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = if (compact) 32.sp else 44.sp) }
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(if (s.isLive) tr("● Live").uppercase() else tr("Final").uppercase(), fontWeight = FontWeight.Bold, color = if (s.isLive) Color(0xFFE11D48) else MaterialTheme.colorScheme.onSurface, fontSize = 12.sp)
                    s.period?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
                }
                Column(Modifier.weight(1f), horizontalAlignment = Alignment.End) { Text((s.opponent ?: tr("Opponent")).uppercase(), style = kicker(11)); Text("${s.them}", fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = if (compact) 32.sp else 44.sp) }
            }
            ErrorText(error)
            if (sh.canKeep && !compact) {
                when {
                    s == null -> {
                        Button(onClick = { set("period" to sh.periods.firstOrNull()) }) { Text(tr("Start keeping score")) }
                        Text(tr("Everyone on the team sees the score live, and gets the final with a recap."), style = MaterialTheme.typography.bodySmall)
                    }
                    s.isLive -> {
                        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            sh.periods.forEach { p -> FilterChip(s.period == p, { set("period" to p) }, label = { Text(p) }) }
                        }
                        Text(tr("Who?"), fontWeight = FontWeight.Bold, fontSize = 13.sp)
                        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            FilterChip(player.isEmpty(), { player = "" }, label = { Text(tr("Team")) })
                            sh.players.forEach { p -> FilterChip(player == p.id, { player = p.id }, label = { Text("${p.jersey?.let { "#$it " } ?: ""}${p.firstName}") }) }
                        }
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            sh.kinds.forEach { k ->
                                if (k.points > 0) Button(onClick = { stat(k.id, "us") }) { Text(if (k.points > 1) "${k.label} +${k.points}" else k.label) }
                                else OutlinedButton(onClick = { stat(k.id, "us") }) { Text(k.label) }
                            }
                        }
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text(s.opponent ?: tr("Them"), fontWeight = FontWeight.Bold)
                            sh.kinds.filter { it.points > 0 }.map { it.points }.distinct().sorted().forEach { pts ->
                                OutlinedButton(onClick = { sh.kinds.firstOrNull { it.points == pts }?.let { stat(it.id, "them") } }) { Text("+$pts") }
                            }
                            Spacer(Modifier.weight(1f))
                            OutlinedButton(onClick = { confirmFinal = true }) { Text(tr("Final"), color = MaterialTheme.colorScheme.error) }
                        }
                        Row {
                            TextButton(onClick = { set("us" to maxOf(0, s.us - 1)) }, enabled = s.us > 0) { Text(tr("−1 us")) }
                            TextButton(onClick = { set("them" to maxOf(0, s.them - 1)) }, enabled = s.them > 0) { Text(tr("−1 them")) }
                        }
                    }
                    else -> TextButton(onClick = { set("status" to "live") }) { Text(tr("Reopen to fix the score")) }
                }
                if (sh.helpers.isNotEmpty()) {
                    var menu by remember { mutableStateOf(false) }
                    Box {
                        TextButton(onClick = { menu = true }) { Text(tr("Scorekeeper: {0}", sh.scorekeeper?.name ?: tr("Coaches only"))) }
                        DropdownMenu(menu, { menu = false }) {
                            DropdownMenuItem(text = { Text(tr("Coaches only")) }, onClick = { menu = false; act { vm.api.send("PUT", "/events/$eventId/scorekeeper", body("userId" to null)) } })
                            sh.helpers.forEach { h -> DropdownMenuItem(text = { Text(h.name) }, onClick = { menu = false; act { vm.api.send("PUT", "/events/$eventId/scorekeeper", body("userId" to h.id)) } }) }
                        }
                    }
                }
            }
            sh.recap?.let { Text(it, Modifier.background(MaterialTheme.colorScheme.surfaceContainer, RoundedCornerShape(8.dp)).padding(10.dp)) }
            if (!compact) {
                val log = if (sh.canKeep) sh.stats else sh.stats.filter { it.points > 0 }
                log.reversed().forEach { x ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("${x.period?.let { tr(it) } ?: ""} ${timeOf(x.createdAt)}", style = MaterialTheme.typography.bodySmall, modifier = Modifier.width(110.dp))
                        Text("${if (x.side == "them") s?.opponent ?: tr("Them") else x.playerName ?: tr("Team")}: ${sh.kinds.firstOrNull { it.id == x.stat }?.label ?: x.stat}", Modifier.weight(1f))
                        if (sh.canKeep && s?.isLive == true) TextButton(onClick = { act { vm.api.send("DELETE", "/stats/${x.id}") } }) { Text("×") }
                    }
                }
            }
        }
    }
    if (confirmFinal) AlertDialog(
        onDismissRequest = { confirmFinal = false },
        title = { Text(tr("End the game?")) },
        text = { Text(tr("Everyone on the team gets the final score and a recap.")) },
        confirmButton = { TextButton(onClick = { confirmFinal = false; set("status" to "final") }) { Text(tr("Final")) } },
        dismissButton = { TextButton(onClick = { confirmFinal = false }) { Text(tr("Cancel")) } },
    )
}

// ---------- Me: playing ----------

/**
 * Me → Subbing: whether teams that are short can ask you (or your teen) to play, and for what.
 * Changes save as you make them. League sign-ups live in Find a team, next to the leagues.
 */
@Composable
fun SubbingScreen(vm: AppViewModel, onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    var avail by remember { mutableStateOf<SubAvailability?>(null) }
    // What the server has, to know when there's something new to save.
    var stored by remember { mutableStateOf<SubAvailability?>(null) }
    var birthday by remember { mutableStateOf("") }
    var status by remember { mutableStateOf("idle") }
    var error by remember { mutableStateOf<String?>(null) }
    val who = vm.household?.players.orEmpty().filter { it.age >= 13 || it.id == vm.roles?.selfPlayerId }
    val canSub = vm.roles?.selfPlayerId != null || who.isNotEmpty()
    val needsSport = avail?.available == true && avail?.sports?.isEmpty() == true
    suspend fun load() {
        runCatching { vm.api.get<SubAvailability>("/me/sub-availability") }.onSuccess { got ->
            // A parent with one teen has no one to pick: it's that teen.
            val a = if (got.playerId == null || who.none { it.id == got.playerId }) got.copy(playerId = vm.roles?.selfPlayerId ?: who.firstOrNull()?.id) else got
            stored = a; avail = a; error = null
        }.onFailure { error = it.userMessage() }
    }
    LaunchedEffect(Unit) { load() }
    // Save a moment after the last change, once there's something valid to save.
    LaunchedEffect(avail) {
        val a = avail ?: return@LaunchedEffect
        if (a == stored || needsSport) return@LaunchedEffect
        kotlinx.coroutines.delay(600)
        status = "saving"
        try {
            val saved = vm.api.send<SubAvailability>("PUT", "/me/sub-availability", com.siliwafer.somossports.data.Api.json.encodeToJsonElement(SubAvailability.serializer(), a))
            stored = saved
            if (avail == a) avail = saved
            status = "saved"; error = null
        } catch (e: Exception) { status = "idle"; error = e.userMessage() }
    }
    Column(Modifier.fillMaxSize()) {
        BackBar(tr("Subbing"), onBack)
        Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (!canSub) {
                Text(tr("Do you play? Add yourself as a player so teams that are short can ask you to sub, and leagues can put you on a team."))
                OutlinedTextField(birthday, { birthday = it }, label = { Text(tr("Your birthday (YYYY-MM-DD)")) }, singleLine = true)
                Button(onClick = { scope.launch { try { vm.roles = vm.api.send("POST", "/me/player", body("birthdate" to birthday)); vm.refreshMe(); load() } catch (e: Exception) { error = e.userMessage() } } }) { Text(tr("Add me as a player")) }
                ErrorText(error)
                return@Column
            }
            val a = avail ?: run { ErrorText(error); return@Column }
            Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)) {
                Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(tr("Available to sub"), fontWeight = FontWeight.SemiBold)
                        Text(
                            when {
                                needsSport -> tr("Pick at least one sport below.")
                                status == "saving" -> tr("Saving…")
                                status == "saved" -> if (a.available) tr("Saved. Coaches can find you.") else tr("Saved. Coaches won't see you.")
                                a.available -> tr("Coaches can find you.")
                                else -> tr("Off")
                            },
                            style = MaterialTheme.typography.bodySmall,
                            color = if (needsSport) com.siliwafer.somossports.ui.Maybe else MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    Switch(a.available, { avail = a.copy(available = it) })
                }
            }
            ErrorText(error)
            who.singleOrNull()?.takeIf { it.id != vm.roles?.selfPlayerId }?.let { Text(tr("{0} will play.", it.firstName), style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.SemiBold) }
            Text(tr("Coaches near you who are short a player can find you and ask. You choose whether to go."), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (a.available) {
                if (who.size > 1) {
                    SectionLabel(tr("Who would play"))
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        who.forEach { p -> FilterChip((a.playerId ?: who.first().id) == p.id, { avail = a.copy(playerId = p.id) }, label = { Text(p.firstName) }) }
                    }
                }
                SectionLabel(tr("Sports"))
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Sport.all.filter { !it.solo }.forEach { sp ->
                        FilterChip(sp.id in a.sports, { avail = a.copy(sports = (if (sp.id in a.sports) a.sports - sp.id else a.sports + sp.id).sorted()) }, label = { Text(sp.label) })
                    }
                }
                SectionLabel(tr("Details for coaches"))
                OutlinedTextField(a.positions ?: "", { avail = a.copy(positions = it) }, Modifier.fillMaxWidth(), label = { Text(tr("Positions (e.g. goalkeeper)")) }, singleLine = true)
                OutlinedTextField(a.city ?: "", { avail = a.copy(city = it) }, Modifier.fillMaxWidth(), label = { Text(tr("Town")) }, singleLine = true)
            }
        }
    }
}

// ---------- Discover: leagues taking players ----------

@Composable
fun OpenLeagues(vm: AppViewModel) {
    val scope = rememberCoroutineScope()
    var leagues by remember { mutableStateOf<List<League>>(emptyList()) }
    var signing by remember { mutableStateOf<Division?>(null) }
    val done = remember { mutableStateListOf<String>() }
    var error by remember { mutableStateOf<String?>(null) }
    var signups by remember { mutableStateOf<List<FreeAgent>>(emptyList()) }
    val players = vm.household?.players.orEmpty().filter { it.age >= 13 || it.id == vm.roles?.selfPlayerId }
    suspend fun loadSignups() { signups = runCatching { vm.api.get<List<FreeAgent>>("/me/free-agents") }.getOrDefault(emptyList()) }
    LaunchedEffect(Unit) { leagues = runCatching { vm.api.get<List<League>>("/leagues") }.getOrDefault(emptyList()); loadSignups() }
    if (leagues.isEmpty() && signups.isEmpty()) return
    Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        ErrorText(error)
        // Your sign-ups, with where each stands.
        if (signups.isNotEmpty()) {
            SectionLabel(tr("Your league sign-ups"))
            signups.forEach { f ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("${f.leagueName} · ${f.divisionName}", fontWeight = FontWeight.SemiBold)
                        Text("${f.orgName} · ${f.playerName}", style = MaterialTheme.typography.bodySmall)
                        Text(if (f.status == "placed") tr("On {0}", f.teamName ?: tr("a team")) else tr("Waiting for a team"), style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold,
                            color = if (f.status == "placed") com.siliwafer.somossports.ui.Going else com.siliwafer.somossports.ui.Maybe)
                    }
                    if (f.status == "waiting") TextButton(onClick = { scope.launch { runCatching { vm.api.call("DELETE", "/free-agents/${f.id}") }.onFailure { error = it.userMessage() }; loadSignups() } }) { Text(tr("Withdraw")) }
                }
            }
        }
        if (leagues.isNotEmpty()) SectionLabel(tr("Leagues taking players"))
        leagues.forEach { l ->
            Text(l.name, fontWeight = FontWeight.SemiBold)
            Text("${Sport.of(l.sport).label} · ${l.orgName} · ${l.season}", style = MaterialTheme.typography.bodySmall)
            l.divisions.forEach { d ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("${d.name}${d.ageGroup?.let { " · $it" } ?: ""}", Modifier.weight(1f))
                    when {
                        d.id in done -> Text(tr("Signed up"), color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.Bold)
                        players.isNotEmpty() -> OutlinedButton(onClick = { signing = d }) { Text(tr("Sign up")) }
                    }
                }
            }
        }
        if (players.isEmpty() && leagues.isNotEmpty()) Text(tr("Add yourself as a player (Me → Subbing) to sign up for a league on your own."), style = MaterialTheme.typography.bodySmall)
    }
    signing?.let { d ->
        var who by remember { mutableStateOf(players.firstOrNull()?.id) }
        var positions by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { signing = null },
            title = { Text(d.name) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (players.size > 1) FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) { players.forEach { p -> FilterChip(who == p.id, { who = p.id }, label = { Text(p.firstName) }) } }
                    OutlinedTextField(positions, { positions = it }, label = { Text(tr("Positions (or any)")) }, singleLine = true)
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    scope.launch { try { vm.api.call("POST", "/divisions/${d.id}/free-agents", body("playerId" to who, "positions" to positions)); done.add(d.id); signing = null; loadSignups() } catch (e: Exception) { error = e.userMessage(); signing = null } }
                }) { Text(tr("Sign up")) }
            },
            dismissButton = { TextButton(onClick = { signing = null }) { Text(tr("Cancel")) } },
        )
    }
}

// ---------- Chat: reports ----------

/** Reported messages for the people responsible: team staff, organization admins, or a teen's parents. */
@Composable
fun ReportsScreen(vm: AppViewModel, onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    var reports by remember { mutableStateOf<List<MessageReport>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(Unit) { try { reports = vm.api.get("/reports") } catch (e: Exception) { error = e.userMessage() } }
    Column(Modifier.fillMaxSize()) {
        BackBar(tr("Reported messages"), onBack)
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            ErrorText(error)
            Text(tr("Reports reach a team's coaches, an organization's admins, or for a private conversation the parents of any player under 18 in it. Messages where players under 18 are present are never deleted."), style = MaterialTheme.typography.bodySmall)
            reports?.forEach { r ->
                Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)) {
                    Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(tr("{0} · reported by {1}", r.channelName, r.reporterName), style = MaterialTheme.typography.bodySmall)
                        Text("${r.senderName ?: tr("Someone")}: ${r.body}")
                        Text(tr("Why: {0}", r.reason), fontWeight = FontWeight.SemiBold)
                        TextButton(onClick = { scope.launch { runCatching { vm.api.call("DELETE", "/reports/${r.id}") }.onSuccess { reports = reports?.filter { it.id != r.id } }.onFailure { error = it.userMessage() } } }) { Text(tr("Mark handled")) }
                    }
                }
            }
            if (reports?.isEmpty() == true) Text(tr("Nothing to review."), color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Suppress("unused") private val unusedItalic = FontStyle.Italic
