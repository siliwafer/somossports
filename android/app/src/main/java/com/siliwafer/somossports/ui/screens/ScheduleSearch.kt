package com.siliwafer.somossports.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.siliwafer.somossports.data.TeamEvent
import com.siliwafer.somossports.ui.AppViewModel
import com.siliwafer.somossports.ui.Tl
import com.siliwafer.somossports.ui.components.BackBar
import com.siliwafer.somossports.ui.components.ErrorText
import com.siliwafer.somossports.ui.components.LineIcon
import com.siliwafer.somossports.ui.dayKey
import com.siliwafer.somossports.ui.kicker
import com.siliwafer.somossports.ui.tr
import kotlinx.coroutines.delay
import kotlinx.serialization.Serializable

/** Schedule search results: upcoming soonest first, then past latest first. */
@Serializable data class EventSearch(val upcoming: List<TeamEvent> = emptyList(), val past: List<TeamEvent> = emptyList())

/** Search the family and coaching schedule, a year back and a year ahead. */
@Composable
fun ScheduleSearchScreen(vm: AppViewModel, onBack: () -> Unit, onOpen: (String) -> Unit) {
    var query by rememberSaveable { mutableStateOf("") }
    var result by remember { mutableStateOf<EventSearch?>(null) }
    var searching by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val focus = remember { FocusRequester() }
    val keyboard = LocalSoftwareKeyboardController.current
    val q = query.trim()

    LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
    LaunchedEffect(q) {
        if (q.isEmpty()) { result = null; error = null; return@LaunchedEffect }
        delay(250) // wait for a pause in typing
        searching = true
        try {
            result = vm.api.get<EventSearch>("/events/search?q=" + java.net.URLEncoder.encode(q, "UTF-8"))
            error = null
        } catch (e: Exception) {
            e.userMessage()?.let { error = it }
        } finally { searching = false }
    }

    Column(Modifier.fillMaxSize()) {
        BackBar(tr("Search"), onBack)
        OutlinedTextField(
            value = query, onValueChange = { query = it }, singleLine = true,
            placeholder = { Text(tr("Team, opponent, place or kid")) },
            leadingIcon = { LineIcon("search", tr("Search the schedule")) },
            trailingIcon = { if (query.isNotEmpty()) IconButton(onClick = { query = "" }) { LineIcon("x", tr("Clear")) } },
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
            keyboardActions = KeyboardActions(onSearch = { keyboard?.hide() }),
            shape = RoundedCornerShape(999.dp),
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp).focusRequester(focus),
        )
        Column(Modifier.padding(horizontal = 16.dp)) { ErrorText(error) }
        val r = result
        when {
            q.isEmpty() -> Text(tr("Search a year back and a year ahead: games, practices, opponents, fields and kids."),
                color = Tl.muted, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(32.dp))
            r != null && r.upcoming.isEmpty() && r.past.isEmpty() && !searching -> Text(tr("No events match “{0}”.", q),
                color = Tl.muted, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(32.dp))
        }
        if (r != null) {
            LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                for ((title, list, key) in listOf(Triple(tr("Upcoming"), r.upcoming, "u"), Triple(tr("Past"), r.past, "p"))) {
                    if (list.isEmpty()) continue
                    item(key = "k-$key") { Text(title.uppercase(), style = kicker(13), color = Tl.accentText, modifier = Modifier.padding(top = 8.dp)) }
                    val days = list.groupBy { dayKey(it.startsAt) }
                    days.forEach { (day, events) ->
                        item(key = "h-$key-$day") { DayHeader(events.first().startsAt) }
                        items(events, key = { "$key-${it.id}" }) { e -> EventCard(vm, e, onClick = { onOpen(e.id) }) { } }
                    }
                }
            }
        }
    }
}
