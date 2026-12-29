package com.lockin27.app

import android.content.Intent
import android.os.Bundle
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(LockInWidgetBridgePlugin::class.java)
        registerPlugin(StudyNotificationPlugin::class.java)
        super.onCreate(savedInstanceState)
        StudyNotificationPlugin.handleIncomingIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        StudyNotificationPlugin.handleIncomingIntent(intent)
    }
}
