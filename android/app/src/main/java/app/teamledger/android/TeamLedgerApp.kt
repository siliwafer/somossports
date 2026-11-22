package app.teamledger.android

import android.app.Application
import app.teamledger.android.push.Push

class TeamLedgerApp : Application() {
    override fun onCreate() {
        super.onCreate()
        app.teamledger.android.ui.L10n.init(this)
        Push.createChannels(this)
    }
}
