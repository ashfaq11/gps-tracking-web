package com.gpstracking.nativeapp.alerts

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.content.ContextCompat
import com.gpstracking.core.AlertKind
import com.gpstracking.core.ApiException
import com.gpstracking.core.EventDetector
import com.gpstracking.core.GEOFENCE_GAP_MS
import com.gpstracking.core.GEOFENCE_POLL_MS
import com.gpstracking.core.GeofenceAlerts
import com.gpstracking.core.VehicleEvent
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
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Vehicle alerts with the app closed. A foreground service (Android's rule
 * for background work that must not be killed) that:
 *
 * - holds the live socket and turns each vehicle's 0 <-> moving crossing
 *   into a "started moving" / "stopped" alert, the moment the fix lands;
 * - flags going over the chosen speed limit, and harsh braking or
 *   acceleration (the driving report's thresholds), from the same fixes;
 * - re-reads the vehicle list every minute for ignition switches, which a
 *   tracker reports in heartbeats the socket does not carry;
 * - for an account with geofences switched on, asks the server for new
 *   geofence crossings -- right after a live fix, as the server finds a
 *   crossing when it stores the position, and at least every minute.
 *
 * Free and self-contained: no Firebase or other push service, so nothing to
 * set up -- at the cost of the ongoing "Watching your vehicles" notification.
 */
class AlertService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var job: Job? = null
    private val detector = EventDetector()
    private val lock = Mutex()
    private val labels = mutableMapOf<String, String>()

    /** Poked by every live fix: a geofence crossing can only follow a new position. */
    private val geofenceNudge = Channel<Unit>(Channel.CONFLATED)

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
        launch { watchGeofences(app) }
        launch { confirmStops() }
    }

    /** "Stopped" once a vehicle has stood still long enough, even if its tracker then goes quiet. */
    private suspend fun confirmStops() {
        while (scope.isActive) {
            delay(30_000)
            lock.withLock { detector.dueStops() }.forEach(::announce)
        }
    }

    private suspend fun pollDevices(app: App) {
        while (scope.isActive) {
            try {
                val devices = app.api.devices()
                val events = lock.withLock {
                    devices.forEach { labels[it.deviceId] = it.label }
                    detector.onDevices(devices)
                }
                events.forEach(::announce)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (signedOut(e, app)) return
            }
            delay(60_000)
        }
    }

    private suspend fun followLive(app: App) {
        // The starting point: each vehicle's current state is remembered,
        // not announced -- only changes from here on are news.
        runCatching { app.api.latestAll() }.getOrNull()?.values?.forEach { fix ->
            lock.withLock { detector.onFixAll(fix) }
        }
        var backoff = 2_000L
        while (scope.isActive) {
            try {
                app.api.live().collect { fix ->
                    backoff = 2_000L
                    geofenceNudge.trySend(Unit)
                    lock.withLock {
                        detector.speedLimitKmh = app.alerts.speedLimitKmh.value
                        detector.onFixAll(fix)
                    }.forEach(::announce)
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

    /**
     * Geofence crossings (GeofenceAlerts). Where it got to is saved, so a
     * restart -- the phone rebooting, Android stopping the service -- still
     * announces a vehicle that left while it was down.
     */
    private suspend fun watchGeofences(app: App) {
        val crossings = GeofenceAlerts(app.alerts.geofenceCursor) { after, limit ->
            app.api.geofenceEvents(limit = limit, afterId = after)
        }
        while (scope.isActive) {
            if (app.session.user.value?.canUseGeofences == true && app.alerts.wants(AlertKind.GEOFENCE)) {
                try {
                    val before = crossings.cursor
                    val events = crossings.check()
                    if (crossings.cursor != before && app.alerts.enabled.value) app.alerts.geofenceCursor = crossings.cursor
                    events.forEach(::announce)
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    if (signedOut(e, app)) return
                    // An admin switched geofences off since this phone last asked.
                    if (e is ApiException && e.status == 403) runCatching { app.api.me() }.onSuccess(app.session::update)
                }
            } else {
                // Nothing to ask; switched on again, it starts from then.
                crossings.cursor = null
                app.alerts.geofenceCursor = null
            }
            delay(GEOFENCE_GAP_MS)
            withTimeoutOrNull(GEOFENCE_POLL_MS) { geofenceNudge.receive() }
        }
    }

    private fun announce(event: VehicleEvent) {
        Notifier.show(this, event, labels[event.deviceId] ?: event.deviceId)
    }

    private fun signedOut(e: Exception, app: App): Boolean {
        if (e is ApiException && e.isUnauthorized) {
            app.alerts.set(false)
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
