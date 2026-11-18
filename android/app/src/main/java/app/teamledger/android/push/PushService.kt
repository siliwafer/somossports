package app.teamledger.android.push

import app.teamledger.android.data.Api
import app.teamledger.android.data.SessionStore
import app.teamledger.android.data.body
import app.teamledger.android.sync.InstantSync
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
