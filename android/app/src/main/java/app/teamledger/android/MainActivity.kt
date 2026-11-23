package app.teamledger.android

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import app.teamledger.android.push.Push
import app.teamledger.android.ui.AppViewModel
import app.teamledger.android.ui.TeamLedgerRoot

class MainActivity : ComponentActivity() {
    // The same instance TeamLedgerRoot gets from viewModel().
    private val vm: AppViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        app.teamledger.android.ui.L10n.init(this)
        enableEdgeToEdge()
        val inviteCode = intent?.data?.pathSegments?.takeIf { it.firstOrNull() == "join" }?.getOrNull(1)
        if (savedInstanceState == null) openFromNotification(intent)
        setContent { TeamLedgerRoot(initialInvite = inviteCode) }
    }

    /** A notification tapped while the app is already open. */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        openFromNotification(intent)
    }

    private fun openFromNotification(intent: Intent?) {
        val channelId = intent?.getStringExtra(Push.EXTRA_CHANNEL_ID)
        val eventId = intent?.getStringExtra(Push.EXTRA_EVENT_ID)
        val path = intent?.getStringExtra(Push.EXTRA_PATH)
        vm.pendingRoute = when {
            !path.isNullOrEmpty() && app.teamledger.android.ui.screens.routeForPath(path) != null -> app.teamledger.android.ui.screens.routeForPath(path)
            !channelId.isNullOrEmpty() -> "chat/$channelId"
            !eventId.isNullOrEmpty() -> "event/$eventId"
            else -> return
        }
    }
}
