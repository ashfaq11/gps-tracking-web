package com.gpstracking.nativeapp.alerts

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.gpstracking.nativeapp.App

/** Alerts carry on after the phone restarts or the app is updated. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val app = context.applicationContext as App
        if (app.alerts.enabled.value && app.session.token != null) {
            runCatching { AlertService.start(context) }
        }
    }
}
