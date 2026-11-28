package com.siliwafer.somossports

import android.app.Application
import com.siliwafer.somossports.push.Push

class SomosSportsApp : Application() {
    override fun onCreate() {
        super.onCreate()
        com.siliwafer.somossports.ui.L10n.init(this)
        Push.createChannels(this)
    }
}
