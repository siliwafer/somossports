package com.siliwafer.somossports.sync

import com.siliwafer.somossports.ui.tr

import android.Manifest
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.content.pm.PackageManager
import android.provider.CalendarContract
import android.provider.CalendarContract.Calendars
import android.provider.CalendarContract.Events
import android.provider.CalendarContract.Reminders
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.ContextCompat
import com.siliwafer.somossports.data.Api
import com.siliwafer.somossports.data.TeamEvent
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.time.Instant

/** A calendar on the phone the user can sync into (usually their Google account calendar). */
data class PhoneCalendar(val id: Long, val name: String, val account: String)

/**
 * "Instant sync": writes events straight into a calendar on the phone through
 * CalendarContract, instead of waiting hours for Google to refresh a subscribed feed.
 * Writing into the user's Google-account calendar means the events also reach
 * Google Calendar on the web through Android's own sync.
 *
 * Apps that aren't sync adapters can't tag rows they write, so the mapping from
 * server event id to calendar row id is kept in SharedPreferences.
 */
class InstantSync(private val context: Context) {
    private val prefs = context.getSharedPreferences("instant_sync", Context.MODE_PRIVATE)

    var enabled by mutableStateOf(prefs.getBoolean("enabled", false)); private set
    var calendarId by mutableStateOf(prefs.getLong("calendarId", -1L)); private set
    var scope by mutableStateOf(prefs.getString("scope", "household")!!); private set
    var scopeId by mutableStateOf(prefs.getString("scopeId", null)); private set
    var lastSync by mutableStateOf(prefs.getLong("lastSync", 0L).takeIf { it > 0 }?.let(Instant::ofEpochMilli)); private set
    var lastError by mutableStateOf<String?>(null); private set
    var syncing by mutableStateOf(false); private set

    val hasPermission: Boolean
        get() = listOf(Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR).all {
            ContextCompat.checkSelfPermission(context, it) == PackageManager.PERMISSION_GRANTED
        }

    fun writableCalendars(): List<PhoneCalendar> {
        if (!hasPermission) return emptyList()
        val out = mutableListOf<PhoneCalendar>()
        context.contentResolver.query(
            Calendars.CONTENT_URI,
            arrayOf(Calendars._ID, Calendars.CALENDAR_DISPLAY_NAME, Calendars.ACCOUNT_NAME),
            "${Calendars.CALENDAR_ACCESS_LEVEL} >= ? AND ${Calendars.VISIBLE} = 1",
            arrayOf(Calendars.CAL_ACCESS_CONTRIBUTOR.toString()),
            null,
        )?.use { c ->
            while (c.moveToNext()) out += PhoneCalendar(c.getLong(0), c.getString(1) ?: tr("Calendar"), c.getString(2) ?: "")
        }
        return out
    }

    fun enable(calendar: PhoneCalendar) {
        enabled = true
        calendarId = calendar.id
        prefs.edit().putBoolean("enabled", true).putLong("calendarId", calendar.id).apply()
    }

    fun setScope(scope: String, scopeId: String?) {
        this.scope = scope
        this.scopeId = scopeId
        prefs.edit().putString("scope", scope).putString("scopeId", scopeId).apply()
    }

    /** Turns sync off and deletes the events this app wrote. */
    fun disable() {
        if (hasPermission) {
            for (rowId in mapping().values) {
                runCatching { context.contentResolver.delete(ContentUris.withAppendedId(Events.CONTENT_URI, rowId), null, null) }
            }
        }
        enabled = false
        prefs.edit().clear().apply()
    }

    private fun mapping(): MutableMap<String, Long> =
        prefs.getStringSet("map", emptySet())!!.mapNotNull { entry ->
            entry.split('=', limit = 2).takeIf { it.size == 2 }?.let { it[0] to it[1].toLong() }
        }.toMap().toMutableMap()

    private fun saveMapping(map: Map<String, Long>) {
        prefs.edit().putStringSet("map", map.map { "${it.key}=${it.value}" }.toSet()).apply()
    }

    suspend fun sync(api: Api) {
        if (!enabled || !hasPermission || calendarId < 0 || syncing) return
        syncing = true
        try {
            val path = "/calendar/events?scope=$scope" + if (scopeId != null && (scope == "player" || scope == "team")) "&scopeId=$scopeId" else ""
            val events: List<TeamEvent> = api.get(path)
            withContext(Dispatchers.IO) { write(events) }
            lastSync = Instant.now()
            prefs.edit().putLong("lastSync", lastSync!!.toEpochMilli()).apply()
            lastError = null
        } catch (e: Exception) {
            lastError = e.message
        } finally {
            syncing = false
        }
    }

    private fun write(events: List<TeamEvent>) {
        val resolver = context.contentResolver
        val map = mapping()
        val seen = events.map { it.id }.toSet()
        for (e in events) {
            val start = Instant.parse(e.startsAt).toEpochMilli()
            val values = ContentValues().apply {
                put(Events.CALENDAR_ID, calendarId)
                put(Events.TITLE, e.displayTitle)
                put(Events.DTSTART, start)
                put(Events.DTEND, Instant.parse(e.endsAt).toEpochMilli())
                put(Events.EVENT_TIMEZONE, "UTC")
                put(Events.EVENT_LOCATION, listOfNotNull(e.locationName, e.address).joinToString(", "))
                put(Events.DESCRIPTION, buildList {
                    if (e.isCancelled) add(e.cancelReason?.let { tr("Cancelled: {0}", it) } ?: tr("CANCELLED"))
                    e.arriveAt?.let { add(tr("Arrive {0} · Starts {1}", formatTime(it), formatTime(e.startsAt))) }
                    e.notes?.let(::add)
                    if (e.drivers.isNotEmpty()) add(tr("Driving: {0}", e.drivers.joinToString()))
                    e.mapsUrl?.let { add(tr("Directions: {0}", it)) }
                    add(tr("Team: {0}", e.teamName))
                }.joinToString("\n"))
                put(Events.STATUS, if (e.isCancelled) Events.STATUS_CANCELED else Events.STATUS_CONFIRMED)
                put(Events.HAS_ALARM, if (e.isCancelled) 0 else 1)
            }
            val existing = map[e.id]
            val updated = existing?.let { resolver.update(ContentUris.withAppendedId(Events.CONTENT_URI, it), values, null, null) } ?: 0
            if (updated == 0) {
                val uri = resolver.insert(Events.CONTENT_URI, values) ?: continue
                val rowId = ContentUris.parseId(uri)
                map[e.id] = rowId
                if (!e.isCancelled) {
                    // Remind an hour before arrival.
                    val lead = e.arriveAt?.let { ((start - Instant.parse(it).toEpochMilli()) / 60000).toInt() } ?: 0
                    resolver.insert(Reminders.CONTENT_URI, ContentValues().apply {
                        put(Reminders.EVENT_ID, rowId)
                        put(Reminders.MINUTES, 60 + lead)
                        put(Reminders.METHOD, Reminders.METHOD_ALERT)
                    })
                }
            }
        }
        // Events that left the schedule. The server returns the last 60 days, so keep older history.
        val cutoff = Instant.now().minusSeconds(59L * 86400).toEpochMilli()
        for ((serverId, rowId) in map.toMap()) {
            if (serverId in seen) continue
            val uri = ContentUris.withAppendedId(Events.CONTENT_URI, rowId)
            val start = resolver.query(uri, arrayOf(Events.DTSTART), null, null, null)?.use { if (it.moveToFirst()) it.getLong(0) else null }
            if (start != null && start > cutoff) resolver.delete(uri, null, null)
            map.remove(serverId)
        }
        saveMapping(map)
    }

    private fun formatTime(iso: String) =
        java.time.format.DateTimeFormatter.ofPattern("h:mm a").withZone(java.time.ZoneId.systemDefault()).format(Instant.parse(iso))
}
