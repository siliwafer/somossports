package com.siliwafer.somossports.push

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.siliwafer.somossports.data.Api
import com.siliwafer.somossports.data.SessionStore
import com.siliwafer.somossports.sync.InstantSync
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Debug builds only. The development server (web/src/lib/server/push.ts) runs
 * `adb shell am broadcast -a com.siliwafer.somossports.DEV_PUSH …` with the same fields an
 * FCM data message carries, and this does what PushService does with them.
 */
class DevPushReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val data = listOf("title", "body", "kind", "eventId", "channelId")
            .mapNotNull { k -> intent.getStringExtra(k)?.let { k to it } }
            .toMap()
        Push.show(context, data)
        if (data["kind"] == "chat") return
        val pending = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            try {
                withTimeoutOrNull(9_000) {
                    val session = SessionStore(context)
                    val auth = session.token() ?: return@withTimeoutOrNull
                    InstantSync(context).sync(Api(session.server(), auth))
                }
            } finally {
                pending.finish()
            }
        }
    }
}
