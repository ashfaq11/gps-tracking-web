package com.gpstracking.nativeapp.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.widget.RemoteViews
import com.gpstracking.core.Device
import com.gpstracking.core.DeviceStatus
import com.gpstracking.core.Fix
import com.gpstracking.core.formatClock
import com.gpstracking.core.formatDurationMin
import com.gpstracking.core.formatSpeed
import com.gpstracking.core.parseTime
import com.gpstracking.core.statusOf
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.MainActivity
import com.gpstracking.nativeapp.R
import com.gpstracking.nativeapp.alerts.Notifier
import com.gpstracking.nativeapp.ui.UiText
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import java.time.Duration
import java.time.Instant

/**
 * A home-screen widget for ONE vehicle, chosen when the widget is placed: its name, what it is doing
 * (moving with its speed, halted for how long, or last seen), and its ignition. Tapping it opens that
 * vehicle in the app. Like the fleet widget it costs the server next to nothing: the system refreshes it
 * every 30 minutes at most with one vehicle list and one latest-positions call shared by every
 * widget, the app redraws it from the list it already loaded, and the refresh button asks on demand.
 */
class VehicleWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        val pending = goAsync()
        VehicleWidget.refreshFromServer(context) { pending.finish() }
    }

    override fun onDeleted(context: Context, ids: IntArray) {
        ids.forEach { VehicleWidget.forget(context, it) }
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        if (intent.action == VehicleWidget.ACTION_REFRESH) {
            val pending = goAsync()
            VehicleWidget.refreshFromServer(context) { pending.finish() }
        }
    }
}

object VehicleWidget {
    const val ACTION_REFRESH = "com.gpstracking.nativeapp.widget.VEHICLE_REFRESH"
    private const val PREFS = "vehicle_widgets"
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun deviceFor(context: Context, widgetId: Int): String? = prefs(context).getString("w$widgetId", null)

    fun choose(context: Context, widgetId: Int, deviceId: String) {
        prefs(context).edit().putString("w$widgetId", deviceId).apply()
    }

    fun forget(context: Context, widgetId: Int) {
        prefs(context).edit().remove("w$widgetId").apply()
    }

    private fun ids(context: Context): IntArray =
        AppWidgetManager.getInstance(context).getAppWidgetIds(ComponentName(context, VehicleWidgetProvider::class.java))

    fun isPlaced(context: Context): Boolean = ids(context).isNotEmpty()

    /** One look at the server for every placed widget, then redraw. Fails quietly into a message. */
    fun refreshFromServer(context: Context, done: () -> Unit = {}) {
        val app = context.applicationContext as App
        if (!isPlaced(context)) { done(); return }
        scope.launch {
            try {
                val signedIn = app.session.token != null
                // Kept under Android's time for a broadcast; past it, the "offline" line as before.
                val fresh = if (!signedIn) null else withTimeoutOrNull(FleetWidget.BROADCAST_BUDGET_MS) {
                    val devices = runCatching { app.api.devices() }.getOrNull()
                    devices to (if (devices != null) runCatching { app.api.latestAll() }.getOrNull() else null)
                }
                render(context, fresh?.first, fresh?.second, signedIn)
            } finally {
                done()
            }
        }
    }

    /** Redraw from lists the app already has -- no request. */
    fun render(context: Context, devices: List<Device>?, latest: Map<String, Fix>?, signedIn: Boolean) {
        val manager = AppWidgetManager.getInstance(context)
        ids(context).forEach { id ->
            manager.updateAppWidget(id, build(context, id, devices, latest, signedIn))
        }
    }

    /** Draw one widget right after it was configured. */
    fun renderOne(context: Context, widgetId: Int) {
        val app = context.applicationContext as App
        val devices = app.fleet.devices.value.takeIf { it.isNotEmpty() }
        AppWidgetManager.getInstance(context)
            .updateAppWidget(widgetId, build(context, widgetId, devices, app.fleet.latest.value, app.session.token != null))
        refreshFromServer(context)
    }

    private fun minutesSince(time: String?, now: Instant): Double? =
        parseTime(time)?.let { Duration.between(it, now).toMinutes().coerceAtLeast(0).toDouble() }

    private fun build(context: Context, widgetId: Int, devices: List<Device>?, latest: Map<String, Fix>?, signedIn: Boolean): RemoteViews {
        val views = RemoteViews(context.packageName, R.layout.widget_vehicle)
        val deviceId = deviceFor(context, widgetId)
        val device = devices?.firstOrNull { it.deviceId == deviceId }
        val open = PendingIntent.getActivity(
            context, widgetId,
            Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                .apply { if (deviceId != null) putExtra(Notifier.EXTRA_DEVICE_ID, deviceId) },
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        views.setOnClickPendingIntent(R.id.widget_root, open)
        views.setOnClickPendingIntent(
            R.id.refresh,
            PendingIntent.getBroadcast(
                context, 1000 + widgetId, Intent(context, VehicleWidgetProvider::class.java).setAction(ACTION_REFRESH),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            ),
        )
        views.setTextViewText(R.id.updated, "")
        views.setTextViewText(R.id.detail, "")
        views.setTextColor(R.id.dot, Color.parseColor("#94A3B8"))
        views.setTextViewText(R.id.title, device?.label ?: deviceId ?: UiText.t("native.vehicleWidget.title", "Vehicle"))
        when {
            !signedIn -> views.setTextViewText(R.id.status, UiText.t("native.widget.signIn", "Sign in to see your vehicles"))
            deviceId == null -> views.setTextViewText(R.id.status, UiText.t("native.vehicleWidget.choose", "Tap to choose a vehicle"))
            devices == null -> views.setTextViewText(R.id.status, UiText.t("native.widget.error", "Can't reach the server"))
            device == null -> views.setTextViewText(R.id.status, UiText.t("native.vehicleWidget.gone", "This vehicle is no longer on your account"))
            else -> fill(views, device, latest?.get(device.deviceId))
        }
        return views
    }

    private fun fill(views: RemoteViews, d: Device, fix: Fix?) {
        val now = Instant.now()
        val live = statusOf(d.lastSeen, now) == DeviceStatus.LIVE
        val seen = formatDurationMin(minutesSince(d.lastSeen, now) ?: 0.0)
        val (colour, status) = when {
            live && d.haltedSince != null ->
                "#6366F1" to UiText.t("native.widget.halted", "Halted {duration}", "duration" to formatDurationMin(minutesSince(d.haltedSince, now) ?: 0.0))
            live -> "#16A34A" to UiText.t("native.widget.moving", "Moving") + " · " + formatSpeed(fix?.speedKmh)
            statusOf(d.lastSeen, now) == DeviceStatus.IDLE -> "#F59E0B" to UiText.t("native.widget.seen", "Seen {ago} ago", "ago" to seen)
            else -> "#94A3B8" to UiText.t("native.vehicleWidget.offline", "Offline · last seen {ago} ago", "ago" to seen)
        }
        views.setTextColor(R.id.dot, Color.parseColor(colour))
        views.setTextViewText(R.id.status, status)
        // Ignition only while the tracker is reporting: an offline vehicle's last reading is old news.
        if (live || statusOf(d.lastSeen, now) == DeviceStatus.IDLE) {
            d.ignition?.let {
                views.setTextViewText(R.id.detail, if (it) UiText.t("native.vehicleWidget.ignitionOn", "Ignition on") else UiText.t("native.vehicleWidget.ignitionOff", "Ignition off"))
            }
        }
        views.setTextViewText(R.id.updated, UiText.t("native.widget.updated", "Updated {time}", "time" to formatClock(now)))
    }
}
