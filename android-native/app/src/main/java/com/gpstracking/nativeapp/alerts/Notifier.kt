package com.gpstracking.nativeapp.alerts

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.gpstracking.core.VehicleEvent
import com.gpstracking.core.formatClock
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.MainActivity
import com.gpstracking.nativeapp.data.AlertEntry
import com.gpstracking.nativeapp.R

/**
 * Vehicle alert notifications. The alert channel plays the same sharp
 * two-tone alarm as the existing app (res/raw/vehicle_alert.wav), on the
 * *alarm* audio stream, so it is heard at alarm volume rather than the
 * often-muted notification volume.
 */
object Notifier {
    const val CHANNEL_ALERTS = "vehicle-alerts-v2"

    /** Channels earlier builds created; a channel's sound cannot change. */
    private val OLD_CHANNELS = listOf("vehicle-alerts-loud")
    const val CHANNEL_SERVICE = "alert-service"
    const val SERVICE_NOTIFICATION_ID = 1
    const val EXTRA_DEVICE_ID = "deviceId"
    /** Set on a tapped notification that opens the Notifications screen. */
    const val EXTRA_OPEN_ALERTS = "openAlerts"

    fun createChannels(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java)
        // By name, not by R.raw id: the channel stores this URI for good,
        // and a resource id can change from one build to the next.
        val sound = Uri.parse("${ContentResolver.SCHEME_ANDROID_RESOURCE}://${context.packageName}/raw/vehicle_alert")
        val alerts = NotificationChannel(CHANNEL_ALERTS, "Vehicle alerts", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "A vehicle starting, stopping, speeding, braking hard, crossing a geofence, or its ignition switching"
            setSound(
                sound,
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build(),
            )
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 400, 200, 400)
        }
        val service = NotificationChannel(CHANNEL_SERVICE, "Alert service", NotificationManager.IMPORTANCE_LOW).apply {
            description = "Shown while the app watches your vehicles for alerts"
            setShowBadge(false)
        }
        manager.createNotificationChannels(listOf(alerts, service))
        OLD_CHANNELS.forEach(manager::deleteNotificationChannel)
    }

    fun serviceNotification(context: Context): Notification =
        NotificationCompat.Builder(context, CHANNEL_SERVICE)
            .setSmallIcon(R.drawable.ic_stat_vehicle)
            .setContentTitle("Watching your vehicles")
            .setContentText("You'll get an alert when a vehicle starts, stops or its ignition changes.")
            .setOngoing(true)
            .setContentIntent(openApp(context, null, 0))
            .build()

    /** Title and text for an alert, in the chosen language. */
    fun describe(context: Context, event: VehicleEvent, label: String): Pair<String, String> {
        val i18n = (context.applicationContext as App).i18n
        return when (event) {
            is VehicleEvent.Motion ->
                if (event.moving) {
                    i18n.t("native.alert.started", "{vehicle} started moving", "vehicle" to label) to
                        listOfNotNull(event.speedKmh?.let { "$it km/h" }, formatClock(event.at)).joinToString(" · ")
                } else {
                    i18n.t("native.alert.stopped", "{vehicle} stopped", "vehicle" to label) to formatClock(event.at)
                }
            is VehicleEvent.Ignition ->
                (
                    if (event.on) {
                        i18n.t("native.alert.ignitionOn", "{vehicle}: ignition on", "vehicle" to label)
                    } else {
                        i18n.t("native.alert.ignitionOff", "{vehicle}: ignition off", "vehicle" to label)
                    }
                    ) to formatClock(event.at)
            is VehicleEvent.Overspeed ->
                i18n.t("native.alert.overspeed", "{vehicle} over {limit} km/h", "vehicle" to label, "limit" to event.limitKmh) to
                    "${event.speedKmh} km/h · ${formatClock(event.at)}"
            is VehicleEvent.Harsh ->
                (
                    if (event.braking) {
                        i18n.t("native.alert.harshBraking", "{vehicle}: harsh braking", "vehicle" to label)
                    } else {
                        i18n.t("native.alert.harshAcceleration", "{vehicle}: harsh acceleration", "vehicle" to label)
                    }
                    ) to "${event.fromKmh} → ${event.toKmh} km/h · ${formatClock(event.at)}"
            // The web dashboard's own words, so they come translated.
            is VehicleEvent.Geofence ->
                (
                    if (event.entered) {
                        i18n.t("geofence.alert.enter", "{vehicle} entered {fence}", "vehicle" to label, "fence" to event.geofenceName)
                    } else {
                        i18n.t("geofence.alert.exit", "{vehicle} left {fence}", "vehicle" to label, "fence" to event.geofenceName)
                    }
                    ) to formatClock(event.at)
        }
    }

    /** Records the alert in the history, if its kind is switched on; false if it is not. */
    fun record(context: Context, event: VehicleEvent, label: String): Pair<String, String>? {
        val app = context.applicationContext as App
        if (!app.alerts.wants(event.kind)) return null
        val described = describe(context, event, label)
        app.history.add(AlertEntry(event.deviceId, described.first, described.second, event.at.toEpochMilli(), event.kind.name))
        return described
    }

    fun show(context: Context, event: VehicleEvent, label: String) {
        val (title, text) = record(context, event, label) ?: return
        if (!canNotify(context)) return
        // One notification per vehicle and kind (a start replaces the stop),
        // and per geofence: leaving one does not hide entering another.
        val base = event.deviceId.hashCode() * 31 + event.javaClass.simpleName.hashCode()
        val id = (if (event is VehicleEvent.Geofence) base * 31 + event.geofenceId.hashCode() else base) and 0x7fffffff
        val notification = NotificationCompat.Builder(context, CHANNEL_ALERTS)
            .setSmallIcon(R.drawable.ic_stat_vehicle)
            .setContentTitle(title)
            .setContentText(text)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setAutoCancel(true)
            .setContentIntent(openApp(context, event.deviceId, id))
            .build()
        NotificationManagerCompat.from(context).notify(id, notification)
    }

    /** A test alert, from Settings, so the sound and volume can be checked. */
    fun showTest(context: Context) {
        if (!canNotify(context)) return
        val notification = NotificationCompat.Builder(context, CHANNEL_ALERTS)
            .setSmallIcon(R.drawable.ic_stat_vehicle)
            .setContentTitle("Test alert")
            .setContentText("This is how a vehicle alert sounds.")
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(openApp(context, null, TEST_ID, alerts = true))
            .build()
        NotificationManagerCompat.from(context).notify(TEST_ID, notification)
    }

    fun canNotify(context: Context): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    private fun openApp(context: Context, deviceId: String?, requestCode: Int, alerts: Boolean = false): PendingIntent {
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            deviceId?.let { putExtra(EXTRA_DEVICE_ID, it) }
            if (alerts) putExtra(EXTRA_OPEN_ALERTS, true)
        }
        return PendingIntent.getActivity(context, requestCode, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    private const val TEST_ID = 999
}
