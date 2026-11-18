package app.teamledger.android

import android.app.Application
import app.teamledger.android.push.Push

class TeamLedgerApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Push.createChannels(this)
    }
}
