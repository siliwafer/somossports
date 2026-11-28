package com.siliwafer.somossports.push

import com.siliwafer.somossports.ui.tr

import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.location.Location
import android.location.LocationManager
import android.os.Build
import com.siliwafer.somossports.data.DriveTime
import kotlinx.coroutines.suspendCancellableCoroutine
import java.time.Instant
import kotlin.coroutines.resume

/**
 * "When to leave": the phone's location (asked for only when you tap), the
 * drive time from the server, and a notification 5 minutes before it's time to leave.
 */
object LeaveAlarm {
    private fun prefs(context: Context) = context.getSharedPreferences("leave_alarms", Context.MODE_PRIVATE)

    private fun intent(context: Context, eventId: String) =
        PendingIntent.getBroadcast(context, eventId.hashCode(), Intent(context, LeaveReceiver::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

    /** A game was cancelled or changed: its alarm goes until drive times are worked out again. */
    fun cancel(context: Context, eventId: String) {
        context.getSystemService(AlarmManager::class.java).cancel(intent(context, eventId))
        prefs(context).edit().remove(eventId).apply()
    }

    /** Clears alarms whose event was cancelled or moved (its start differs from when the alarm was set). */
    fun reconcile(context: Context, events: List<Triple<String, Boolean, String>>) {
        val set = prefs(context).all
        for ((id, cancelled, startsAt) in events) {
            val was = set[id] as? String ?: continue
            if (cancelled || was != startsAt) cancel(context, id)
        }
    }

    /** Signing out: nobody's alarms stay behind. */
    fun cancelAll(context: Context) {
        prefs(context).all.keys.forEach { cancel(context, it) }
    }

    fun schedule(context: Context, d: DriveTime, title: String, startsAt: String? = null) {
        val at = Instant.parse(d.leaveAt).minusSeconds(5 * 60).toEpochMilli()
        if (at <= System.currentTimeMillis() || d.minutes > com.siliwafer.somossports.data.LONG_DRIVE_MINUTES) return
        val intent = Intent(context, LeaveReceiver::class.java)
            .putExtra("title", tr("Leave in 5 minutes"))
            .putExtra("body", tr(if (d.source == "traffic") "{0}: {1} min drive with traffic." else "{0}: {1} min drive.", title, d.minutes))
            .putExtra("eventId", d.eventId)
        val pi = PendingIntent.getBroadcast(context, d.eventId.hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        // Inexact is fine (a minute or two), and needs no exact-alarm permission.
        context.getSystemService(AlarmManager::class.java).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
        if (startsAt != null) prefs(context).edit().putString(d.eventId, startsAt).apply()
    }

    /** The device's last known or current location, or null without permission. */
    @SuppressLint("MissingPermission")
    suspend fun location(context: Context): Location? {
        val lm = context.getSystemService(LocationManager::class.java)
        val providers = listOf(LocationManager.NETWORK_PROVIDER, LocationManager.GPS_PROVIDER).filter { runCatching { lm.isProviderEnabled(it) }.getOrDefault(false) }
        val recent = providers.mapNotNull { runCatching { lm.getLastKnownLocation(it) }.getOrNull() }.maxByOrNull { it.time }
        if (recent != null && System.currentTimeMillis() - recent.time < 5 * 60_000) return recent
        if (Build.VERSION.SDK_INT >= 30 && providers.isNotEmpty()) {
            return suspendCancellableCoroutine { cont ->
                runCatching { lm.getCurrentLocation(providers.first(), null, context.mainExecutor) { cont.resume(it ?: recent) } }
                    .onFailure { cont.resume(recent) }
            }
        }
        return recent
    }
}

class LeaveReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        Push.show(context, buildMap {
            put("title", intent.getStringExtra("title") ?: return)
            put("body", intent.getStringExtra("body") ?: "")
            put("kind", "leave")
            intent.getStringExtra("eventId")?.let { put("eventId", it) }
        })
    }
}
