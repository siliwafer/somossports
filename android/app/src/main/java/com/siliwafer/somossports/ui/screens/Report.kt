package com.siliwafer.somossports.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.siliwafer.somossports.data.body
import com.siliwafer.somossports.ui.AppViewModel
import com.siliwafer.somossports.ui.tr
import kotlinx.coroutines.launch

private val reportCategories = listOf(
    "abuse" to "Bullying, harassment or threats",
    "child_safety" to "A child’s safety",
    "fraud" to "Scam or fraud (fake team, money taken)",
    "impersonation" to "Pretending to be someone else",
    "spam" to "Spam",
    "other" to "Something else",
)

/** Report a person, team, organization, post, ticket event or (targetKind "message") a chat message. */
@Composable
fun ReportDialog(vm: AppViewModel, targetKind: String, targetId: String, name: String? = null, onDismiss: () -> Unit) {
    var category by remember { mutableStateOf<String?>(null) }
    var reason by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var sent by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    if (sent) {
        AlertDialog(
            onDismissRequest = onDismiss,
            title = { Text(tr("Thanks for telling us")) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(if (targetKind == "message") tr("The people responsible for this conversation and Somos Sports will look at it.") else tr("Somos Sports will look at it."))
                    Text(tr("They won’t be told who reported them."))
                    if (category == "child_safety") Text(tr("If a child is in danger right now, call 911."), fontWeight = FontWeight.SemiBold)
                }
            },
            confirmButton = { TextButton(onClick = onDismiss) { Text(tr("Done")) } },
        )
        return
    }
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text(if (name.isNullOrBlank()) tr("Report") else tr("Report {0}", name)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(tr("What’s wrong?"), style = MaterialTheme.typography.labelLarge)
                reportCategories.forEach { (key, label) ->
                    Row(
                        Modifier.fillMaxWidth().selectable(category == key, onClick = { category = key }, role = Role.RadioButton),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        RadioButton(category == key, onClick = null)
                        Text(tr(label), Modifier.padding(start = 8.dp))
                    }
                }
                OutlinedTextField(reason, { if (it.length <= 1000) reason = it }, Modifier.fillMaxWidth().heightIn(min = 96.dp), label = { Text(tr("Tell us what happened")) }, minLines = 3)
                error?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
            }
        },
        confirmButton = {
            TextButton(enabled = !busy && category != null && reason.isNotBlank(), onClick = {
                busy = true; error = null
                scope.launch {
                    runCatching {
                        if (targetKind == "message") vm.api.call("POST", "/messages/$targetId/report", body("reason" to reason.trim(), "category" to category))
                        else vm.api.call("POST", "/reports", body("targetKind" to targetKind, "targetId" to targetId, "category" to category, "reason" to reason.trim()))
                    }.onSuccess { sent = true }.onFailure { error = it.userMessage() }
                    busy = false
                }
            }) { Text(tr("Send report")) }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = onDismiss) { Text(tr("Cancel")) } },
    )
}
