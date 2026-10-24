package com.gpstracking.nativeapp.alerts

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.content.ContextCompat
import com.gpstracking.core.ALERT_GAP_MS
import com.gpstracking.core.ALERT_POLL_MS
import com.gpstracking.core.AlertFeed
import com.gpstracking.core.ApiException
import com.gpstracking.core.VehicleEvent
import com.gpstracking.core.toEvent
import com.gpstracking.nativeapp.App
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Vehicle alerts with the app closed. A foreground service (Android's rule
 * for background work that must not be killed) that announces each new alert
 * in the server's alerts history -- started/stopped, ignition, overspeed,
 * harsh driving, geofence crossings -- the same rows the History screen and
 * the web dashboard list, so a notification and its history entry are one
 * thing. Alerts are found by the server as it stores each position, so this
 * only asks: right after a live fix (the socket is held open for that), and
 * at least every minute. Where it got to is saved, so a restart announces
 * a few of what happened while it was down.
 *
 * Free and self-contained: no Firebase or other push service, so nothing to
 * set up -- at the cost of the ongoing "Watching your vehicles" notification.
 */
class AlertService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var job: Job? = null
    private val labels = mutableMapOf<String, String>()

    /** Poked by every live fix: an alert can only follow a new position. */
    private val alertNudge = Channel<Unit>(Channel.CONFLATED)

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val notification = Notifier.serviceNotification(this)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(Notifier.SERVICE_NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(Notifier.SERVICE_NOTIFICATION_ID, notification)
        }
        val app = application as App
        if (app.session.token == null || !app.alerts.enabled.value) {
            stopSelf()
            return START_NOT_STICKY
        }
        if (job?.isActive != true) job = scope.launch { watch(app) }
        return START_STICKY
    }

    override fun onDestroy() {
        scope.cancel()
        super.onDestroy()
    }

    private suspend fun watch(app: App) = coroutineScope {
        launch { pollDevices(app) }
        launch { followLive(app) }
        launch { watchAlerts(app) }
    }

    /** The vehicle names the notifications use. */
    private suspend fun pollDevices(app: App) {
        while (scope.isActive) {
            try {
                app.api.devices().forEach { labels[it.deviceId] = it.label }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (signedOut(e, app)) return
            }
            delay(60_000)
        }
    }

    /** Holds the live socket; each fix only prompts a look at the history. */
    private suspend fun followLive(app: App) {
        var backoff = 2_000L
        while (scope.isActive) {
            try {
                app.api.live().collect {
                    backoff = 2_000L
                    alertNudge.trySend(Unit)
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (signedOut(e, app)) return
            }
            delay(backoff)
            backoff = (backoff * 2).coerceAtMost(60_000L)
        }
    }

    /** New alerts (AlertFeed); the cursor is saved so a restart still catches up. */
    private suspend fun watchAlerts(app: App) {
        val feed = AlertFeed(app.alerts.alertCursor) { after, limit -> app.api.alerts(afterId = after, size = limit).entries }
        while (scope.isActive) {
            try {
                val before = feed.cursor
                val fresh = feed.check()
                if (feed.cursor != before && app.alerts.enabled.value) app.alerts.alertCursor = feed.cursor
                fresh.mapNotNull { it.toEvent() }.forEach(::announce)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (signedOut(e, app)) return
            }
            delay(ALERT_GAP_MS)
            withTimeoutOrNull(ALERT_POLL_MS) { alertNudge.receive() }
        }
    }

    private fun announce(event: VehicleEvent) {
        Notifier.show(this, event, labels[event.deviceId] ?: event.deviceId)
    }

    private fun signedOut(e: Exception, app: App): Boolean {
        if (e is ApiException && e.isUnauthorized) {
            // The session ran out, not the user's choice: the switch stays on, so
            // signing in again (AppRoot) starts the alerts again.
            stopSelf()
            return true
        }
        return false
    }

    companion object {
        fun start(context: Context) {
            ContextCompat.startForegroundService(context, Intent(context, AlertService::class.java))
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, AlertService::class.java))
        }
    }
}
