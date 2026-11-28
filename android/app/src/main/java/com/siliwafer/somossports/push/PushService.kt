package com.siliwafer.somossports.push

import com.siliwafer.somossports.data.Api
import com.siliwafer.somossports.data.SessionStore
import com.siliwafer.somossports.data.body
import com.siliwafer.somossports.sync.InstantSync
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull

class PushService : FirebaseMessagingService() {
    /** FCM rotated this install's token: tell the server, if someone is signed in. */
    override fun onNewToken(token: String) {
        runBlocking {
            val session = SessionStore(applicationContext)
            val auth = session.token() ?: return@runBlocking
            runCatching { Api(session.server(), auth).call("POST", "/devices", body("token" to token, "platform" to "android")) }
        }
    }

    /** Runs on a background thread, for data messages, whether or not the app is open. */
    override fun onMessageReceived(message: RemoteMessage) {
        val data = message.data
        // A cancelled or moved game: its "time to leave" alarm must not fire.
        if (data["kind"] in setOf("event_cancelled", "event_changed", "weather")) data["eventId"]?.let { LeaveAlarm.cancel(applicationContext, it) }
        Push.show(applicationContext, data)
        // A schedule change: bring the phone calendar up to date (FCM allows ~20 s here).
        if (data["kind"] != "chat") {
            runBlocking {
                withTimeoutOrNull(15_000) {
                    val session = SessionStore(applicationContext)
                    val auth = session.token() ?: return@withTimeoutOrNull
                    InstantSync(applicationContext).sync(Api(session.server(), auth))
                }
            }
        }
    }
}
