package com.siliwafer.somossports

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import com.siliwafer.somossports.push.Push
import com.siliwafer.somossports.ui.AppViewModel
import com.siliwafer.somossports.ui.SomosSportsRoot

class MainActivity : ComponentActivity() {
    // The same instance SomosSportsRoot gets from viewModel().
    private val vm: AppViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        com.siliwafer.somossports.ui.L10n.init(this)
        enableEdgeToEdge()
        val inviteCode = intent?.data?.pathSegments?.takeIf { it.firstOrNull() == "join" }?.getOrNull(1)
        if (savedInstanceState == null && inviteCode == null) openFromNotification(intent)
        setContent { SomosSportsRoot(initialInvite = inviteCode) }
    }

    /** A notification tapped while the app is already open. */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        openFromNotification(intent)
    }

    private fun openFromNotification(intent: Intent?) {
        // An app link to the public site: an invite, or a page of the app.
        intent?.data?.let { uri ->
            val parts = uri.pathSegments
            vm.pendingRoute = if (parts.firstOrNull() == "join" && parts.size >= 2) "join/${parts[1].uppercase()}"
                else com.siliwafer.somossports.ui.screens.routeForPath((uri.path ?: "/") + (uri.query?.let { "?$it" } ?: "")) ?: return
            return
        }
        val channelId = intent?.getStringExtra(Push.EXTRA_CHANNEL_ID)
        val eventId = intent?.getStringExtra(Push.EXTRA_EVENT_ID)
        val path = intent?.getStringExtra(Push.EXTRA_PATH)
        vm.pendingRoute = when {
            !path.isNullOrEmpty() && com.siliwafer.somossports.ui.screens.routeForPath(path) != null -> com.siliwafer.somossports.ui.screens.routeForPath(path)
            !channelId.isNullOrEmpty() -> "chat/$channelId"
            !eventId.isNullOrEmpty() -> "event/$eventId"
            else -> return
        }
    }
}
