package com.siliwafer.somossports.ui.screens

import com.siliwafer.somossports.ui.tr
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import com.siliwafer.somossports.data.*
import com.siliwafer.somossports.ui.AppViewModel
import com.siliwafer.somossports.ui.Going
import com.siliwafer.somossports.ui.Maybe
import com.siliwafer.somossports.ui.components.ErrorText
import com.siliwafer.somossports.ui.components.SectionLabel
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable

@Serializable data class PayoutTransfer(
    val id: String, val title: String, val amountCents: Int,
    /** held, sent, failed or reversed. */
    val status: String,
    val holdUntil: String? = null, val createdAt: String, val sentAt: String? = null, val recipient: String? = null
)
@Serializable data class PayoutViaClub(val id: String, val name: String, val status: String)
@Serializable data class PayoutAccount(
    val payeeKind: String, val payeeId: String, val name: String, val provider: String? = null,
    /** none, onboarding, pending, action or ready. */
    val status: String,
    val payoutsEnabled: Boolean, val canManage: Boolean, val viaClub: PayoutViaClub? = null,
    val heldCents: Int, val sentCents: Int, val failedCents: Int, val recent: List<PayoutTransfer>
)

/**
 * Where a team or organization gets paid: connect a bank account through Stripe (in the
 * browser), then see what's been sent and what's waiting. Shows nothing to people who can't see it.
 */
@Composable
fun PayoutsSection(vm: AppViewModel, kind: String, id: String) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var acct by remember { mutableStateOf<PayoutAccount?>(null) }
    var busy by remember { mutableStateOf(false) }
    var showAll by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    // A 404 means this person can't see it.
    suspend fun load() { acct = try { vm.api.get<PayoutAccount>("/payouts/$kind/$id") } catch (e: Exception) { null } }
    // Back from Stripe in the browser: see where the account stands.
    LifecycleResumeEffect(id) { scope.launch { load() }; onPauseOrDispose { } }
    fun open(path: String) = scope.launch {
        busy = true; error = null
        try {
            val c: CheckoutUrl = vm.api.send("POST", "/payouts/$kind/$id/$path")
            // Stripe's pages open in the browser; a test server just connects and comes back here.
            if (c.url.startsWith("http") && Uri.parse(c.url).host != Uri.parse(vm.webUrl("")).host) context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(c.url)))
            load()
        } catch (e: Exception) { error = e.userMessage() } finally { busy = false }
    }
    val a = acct ?: return
    val usesClub = a.status == "none" && a.viaClub?.status == "ready"
    SectionLabel(tr("Payouts"))
    Text(
        if (usesClub) tr("Paid through {0}", a.viaClub!!.name) else when (a.status) { "ready" -> tr("Payouts on"); "pending" -> tr("Stripe is checking"); "action" -> tr("Needs your attention"); "onboarding" -> tr("Not finished"); else -> tr("Not set up") },
        fontWeight = FontWeight.Bold, style = MaterialTheme.typography.bodySmall,
        color = if (a.status == "ready" || usesClub) Going else if (a.status == "pending") MaterialTheme.colorScheme.onSurfaceVariant else Maybe
    )
    Text(
        when {
            a.status == "ready" -> tr("Card payments go to your bank account. Stripe pays out weekly.")
            usesClub -> tr("Card payments go to {0}’s bank account. Set up your own to be paid directly.", a.viaClub!!.name)
            a.status == "pending" -> tr("Stripe is verifying your details. This usually takes a few minutes, sometimes a day or two.")
            a.status == "action" -> tr("Stripe needs a little more information before it can send money.")
            a.status == "onboarding" -> tr("Finish setting up with Stripe to get paid.")
            else -> tr("Connect a bank account to receive card payments. Stripe checks your identity and bank details; we never see them.")
        },
        color = MaterialTheme.colorScheme.onSurfaceVariant
    )
    if (a.canManage) {
        if (a.status in listOf("none", "onboarding", "action")) {
            Button(onClick = { open("onboard") }, enabled = !busy) { Text(when (a.status) { "none" -> tr("Set up payouts"); "onboarding" -> tr("Finish setup"); else -> tr("Update details") }) }
        } else if (a.provider == "stripe") {
            OutlinedButton(onClick = { open("dashboard") }, enabled = !busy) { Text(tr("Stripe dashboard ↗")) }
        }
    } else if (a.status != "ready" && !usesClub) {
        Text(if (kind == "team") tr("The head coach can set this up.") else tr("An organization admin can set this up."), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
    if (a.provider == "test") Text(tr("Test mode: no money moves."), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    ErrorText(error)
    if (a.recent.isNotEmpty()) {
        Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            Text(tr("{0} sent", money(a.sentCents)), fontWeight = FontWeight.Bold, style = MaterialTheme.typography.bodySmall)
            if (a.heldCents > 0) Text(tr("{0} waiting", money(a.heldCents)), fontWeight = FontWeight.Bold, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary)
            if (a.failedCents > 0) Text(tr("{0} delayed", money(a.failedCents)), fontWeight = FontWeight.Bold, style = MaterialTheme.typography.bodySmall, color = Maybe)
        }
        (if (showAll) a.recent else a.recent.take(5)).forEach { t ->
            Row(Modifier.fillMaxWidth().padding(vertical = 6.dp)) {
                Column(Modifier.weight(1f)) {
                    Text(t.title)
                    Text(dayTime(t.createdAt).substringBeforeLast(','), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                Column {
                    Text(money(t.amountCents), fontWeight = FontWeight.SemiBold)
                    Text(
                        when (t.status) { "sent" -> t.recipient?.let { tr("Sent to {0}", it) } ?: tr("Sent"); "reversed" -> tr("Refunded"); "failed" -> tr("Retrying"); else -> if (t.holdUntil != null) tr("After the event") else tr("Waiting") },
                        style = MaterialTheme.typography.bodySmall, color = if (t.status == "sent") Going else MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
        }
        if (a.recent.size > 5) TextButton(onClick = { showAll = !showAll }) { Text(if (showAll) tr("Show less") else tr("Show all")) }
    }
}
