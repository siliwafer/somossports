package app.teamledger.android

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import app.teamledger.android.ui.TeamLedgerRoot

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val inviteCode = intent?.data?.pathSegments?.takeIf { it.firstOrNull() == "join" }?.getOrNull(1)
        setContent { TeamLedgerRoot(initialInvite = inviteCode) }
    }
}
