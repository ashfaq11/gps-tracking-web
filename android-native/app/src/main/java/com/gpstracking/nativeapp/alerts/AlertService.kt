package com.gpstracking.nativeapp.alerts

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.content.ContextCompat
import com.gpstracking.core.ALERT_GAP_MS
import com.gpstracking.core.alertPollMs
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
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.takeWhile
import androidx.lifecycle.ProcessLifecycleOwner
import androidx.lifecycle.Lifecycle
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

    /** The app's on-screen state as a flow: read without a hop to the main thread, and waited on without a timer. */
    private val appState get() = ProcessLifecycleOwner.get().lifecycle.currentStateFlow

    /** The app is on screen (started): it has its own live connection then. */
    private fun appInFront(): Boolean = appState.value.isAtLeast(Lifecycle.State.STARTED)

    /**
     * No network that reaches the internet (out of coverage, or Android's battery Doze has cut it off):
     * sleep until one is back rather than retry on a timer, since every retry wakes the phone for nothing.
     */
    private suspend fun waitForNetwork(app: App) {
        if (!app.network.online.value) app.network.online.first { it }
    }

    /** The vehicle names the notifications use. */
    private suspend fun pollDevices(app: App) {
        while (scope.isActive) {
            waitForNetwork(app)
            try {
                app.api.devices().forEach { labels[it.deviceId] = it.label }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (signedOut(e, app)) return
            }
            // Names hardly ever change: every five minutes is plenty.
            delay(300_000)
        }
    }

    /** Holds the live socket; each fix only prompts a look at the history. */
    private suspend fun followLive(app: App) {
        var backoff = 2_000L
        while (scope.isActive) {
            // With the app on screen it holds its own live connection (FleetRepository):
            // a second one here only doubled the data and battery use. Wait until it leaves the
            // screen (this used to look every 5 s, waking the phone for nothing).
            if (appInFront()) {
                appState.first { !it.isAtLeast(Lifecycle.State.STARTED) }
                continue
            }
            waitForNetwork(app)
            try {
                // Nobody is looking at a vehicle: the server sends each one at most every
                // 30 s, which is plenty to prompt a look at the alerts.
                app.backgroundApi.live(NO_FOCUS).takeWhile { !appInFront() }.collect {
                    backoff = 2_000L
                    alertNudge.trySend(Unit)
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (signedOut(e, app)) return
            }
            // A network back (or a new one) ends the wait at once: no use waiting out a minute's backoff.
            if (withTimeoutOrNull(backoff) { app.network.back.first() } != null) {
                backoff = 2_000L
            } else {
                backoff = (backoff * 2).coerceAtMost(60_000L)
            }
        }
    }

    /** New alerts (AlertFeed); the cursor is saved so a restart still catches up. */
    private suspend fun watchAlerts(app: App) {
        val feed = AlertFeed(app.alerts.alertCursor) { after, limit -> app.api.alerts(afterId = after, size = limit).entries }
        var quiet = 0
        while (scope.isActive) {
            var found = false
            waitForNetwork(app)
            try {
                val before = feed.cursor
                val fresh = feed.check()
                if (feed.cursor != before && app.alerts.enabled.value) app.alerts.alertCursor = feed.cursor
                found = fresh.isNotEmpty()
                fresh.mapNotNull { it.toEvent() }.forEach(::announce)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (signedOut(e, app)) return
            }
            delay(ALERT_GAP_MS)
            val nudged = withTimeoutOrNull(alertPollMs(quiet)) { alertNudge.receive() } != null
            quiet = if (nudged || found) 0 else quiet + 1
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

/** A focus no vehicle has: every vehicle is "another one", so each arrives at most every 30 s. */
private val NO_FOCUS = kotlinx.coroutines.flow.MutableStateFlow<String?>("-")
