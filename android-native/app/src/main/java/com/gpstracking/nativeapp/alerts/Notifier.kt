package com.gpstracking.nativeapp.alerts

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.gpstracking.core.VehicleEvent
import com.gpstracking.core.formatClock
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.BuildConfig
import com.gpstracking.nativeapp.MainActivity
import com.gpstracking.nativeapp.R

/**
 * Vehicle alert notifications. The alert channel plays the phone's default
 * notification tone on the *alarm* audio stream, so it is heard at alarm
 * volume rather than the often-muted notification volume.
 */
object Notifier {
    const val CHANNEL_ALERTS = "vehicle-alerts-v4"

    /** The same alerts with no sound and no vibration, for when the owner switches them silent. */
    const val CHANNEL_ALERTS_SILENT = "vehicle-alerts-silent-v1"

    /** Channels earlier builds created; a channel's sound cannot change. */
    private val OLD_CHANNELS = listOf("vehicle-alerts-loud", "vehicle-alerts-v2", "vehicle-alerts-v3")
    const val CHANNEL_SERVICE = "alert-service"
    const val SERVICE_NOTIFICATION_ID = 1
    const val EXTRA_DEVICE_ID = "deviceId"
    /** Set on a tapped notification that opens the Notifications screen. */
    const val EXTRA_OPEN_ALERTS = "openAlerts"

    fun createChannels(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java)
        // The phone's own default notification tone (whatever the owner chose in
        // Android's sound settings), played on the alarm stream below for volume.
        val sound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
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
        val silent = NotificationChannel(CHANNEL_ALERTS_SILENT, "Vehicle alerts (silent)", NotificationManager.IMPORTANCE_LOW).apply {
            description = "The same vehicle alerts, shown without sound or vibration"
            setSound(null, null)
            enableVibration(false)
        }
        manager.createNotificationChannels(listOf(alerts, silent, service))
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
            is VehicleEvent.Idle ->
                i18n.t("alert.idle.title", "Engine idling") + ": $label" to
                    i18n.t("alert.idle.text", "{vehicle}: engine on for 10 minutes without moving.", "vehicle" to label) +
                    " · ${formatClock(event.at)}"
            is VehicleEvent.TrackerAlarm ->
                when (event.alarm) {
                    "sos" -> i18n.t("alert.sos.title", "SOS") + ": $label" to
                        i18n.t("alert.sos.text", "{vehicle}: the SOS button on the tracker was pressed.", "vehicle" to label)
                    "tamper" -> i18n.t("alert.tamper.title", "Vehicle disturbed") + ": $label" to
                        i18n.t("alert.tamper.text", "{vehicle}: the parked vehicle was shaken or moved.", "vehicle" to label)
                    "anti_theft" -> i18n.t("alert.antiTheft.title", "Moving while locked") + ": $label" to
                        i18n.t("alert.antiTheft.text", "{vehicle}: anti-theft mode is on and the vehicle moved with its ignition off.", "vehicle" to label)
                    "low_battery" -> i18n.t("alert.lowBattery.title", "Tracker battery low") + ": $label" to
                        i18n.t("alert.lowBattery.text", "{vehicle}: the tracker battery is almost empty; it may stop reporting soon.", "vehicle" to label)
                    else -> i18n.t("alert.power.title", "Tracker power cut") + ": $label" to
                        i18n.t("native.alert.powerCut", "Power was disconnected. Check the vehicle.")
                }.let { (title, text) -> title to "$text · ${formatClock(event.at)}" }
            is VehicleEvent.Renewal ->
                i18n.t("alert.renewal.title", "Renewal due") + ": $label" to
                    if (event.sim) {
                        i18n.t("alert.renewal.sim", "{vehicle}: SIM plan expires within 30 days. Recharge it so the tracker keeps reporting.", "vehicle" to label)
                    } else {
                        i18n.t("alert.renewal.subscription", "{vehicle}: subscription expires within 30 days. Renew it to keep tracking.", "vehicle" to label)
                    }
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

    /**
     * The words for an alert (title, text) if its kind is switched on, else
     * null. Nothing is kept here: the history is the server's, and holds
     * every alert whatever is switched on.
     */
    fun record(context: Context, event: VehicleEvent, label: String): Pair<String, String>? {
        val app = context.applicationContext as App
        if (!app.alerts.wants(event.kind)) return null
        return describe(context, event, label)
    }

    fun show(context: Context, event: VehicleEvent, label: String) {
        // An admin looking in as someone else is not that account: their alerts are not announced on this phone.
        if ((context.applicationContext as App).session.viewing.value) return
        val (title, text) = record(context, event, label) ?: return
        if (!canNotify(context)) return
        // One notification per vehicle and kind (a start replaces the stop),
        // and per geofence: leaving one does not hide entering another.
        val base = event.deviceId.hashCode() * 31 + event.javaClass.simpleName.hashCode()
        val id = (if (event is VehicleEvent.Geofence) base * 31 + event.geofenceId.hashCode() else base) and 0x7fffffff
        val app = context.applicationContext as App
        val silent = app.alerts.silent.value
        val builder = NotificationCompat.Builder(context, if (silent) CHANNEL_ALERTS_SILENT else CHANNEL_ALERTS)
            .setSmallIcon(R.drawable.ic_stat_vehicle)
            .setContentTitle(title)
            .setContentText(text)
            .setPriority(if (silent) NotificationCompat.PRIORITY_LOW else NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setAutoCancel(true)
            // When it happened, not when the phone heard of it (a catch-up after a gap can be late).
            .setWhen(event.at.toEpochMilli())
            .setShowWhen(true)
            // All alerts sit under one group, so a fleet's burst doesn't fill the shade.
            .setGroup(GROUP_ALERTS)
            // Tapping it opens this vehicle's page (MainActivity turns the extra into the route).
            .setContentIntent(openApp(context, event.deviceId, id))
        // Only the first alert of a burst sounds; the rest of it arrive quietly.
        if (!silent && !soundNow()) builder.setSilent(true)
        // An alert that knows where it happened also offers to share that spot.
        val lat = event.latitude
        val lng = event.longitude
        if (lat != null && lng != null) {
            builder.addAction(
                android.R.drawable.ic_menu_share,
                app.i18n.t("native.share.location", "Share location"),
                shareLocation(context, label, lat, lng, (id xor SHARE_SALT) and 0x7fffffff),
            )
        }
        NotificationManagerCompat.from(context).notify(id, builder.build())
        showGroupSummary(context, silent)
    }

    private const val GROUP_ALERTS = "vehicle-alerts"
    private const val SUMMARY_ID = 0x5A11E7
    /** Alerts closer together than this count as one burst: the first one sounds. */
    private const val BURST_MS = 10_000L
    private var lastSoundAt = 0L

    @Synchronized
    private fun soundNow(): Boolean {
        val now = android.os.SystemClock.elapsedRealtime()
        val sound = lastSoundAt == 0L || now - lastSoundAt >= BURST_MS
        if (sound) lastSoundAt = now
        return sound
    }

    /** The group's header; it never sounds itself (the alert under it already did). */
    private fun showGroupSummary(context: Context, silent: Boolean) {
        val app = context.applicationContext as App
        val summary = NotificationCompat.Builder(context, if (silent) CHANNEL_ALERTS_SILENT else CHANNEL_ALERTS)
            .setSmallIcon(R.drawable.ic_stat_vehicle)
            .setContentTitle(app.i18n.t("native.alerts.group", "Vehicle alerts"))
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setGroup(GROUP_ALERTS)
            .setGroupSummary(true)
            .setGroupAlertBehavior(NotificationCompat.GROUP_ALERT_CHILDREN)
            .setAutoCancel(true)
            .setContentIntent(openApp(context, null, SUMMARY_ID, alerts = true))
            .build()
        NotificationManagerCompat.from(context).notify(SUMMARY_ID, summary)
    }

    /** The system share sheet with a map link for the alert's spot. */
    private fun shareLocation(context: Context, label: String, lat: Double, lng: Double, requestCode: Int): PendingIntent {
        val send = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_TEXT, "$label: https://maps.google.com/?q=$lat,$lng")
        }
        val chooser = Intent.createChooser(send, label).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
        return PendingIntent.getActivity(context, requestCode, chooser, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    /** A test alert, from Settings, so the sound and volume can be checked. */
    fun showTest(context: Context) {
        if (!canNotify(context)) return
        val silent = (context.applicationContext as App).alerts.silent.value
        val notification = NotificationCompat.Builder(context, if (silent) CHANNEL_ALERTS_SILENT else CHANNEL_ALERTS)
            .setSmallIcon(R.drawable.ic_stat_vehicle)
            .setContentTitle("Test alert")
            .setContentText(if (silent) "This is how a silent vehicle alert looks." else "This is how a vehicle alert sounds.")
            .setPriority(if (silent) NotificationCompat.PRIORITY_LOW else NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(openApp(context, null, TEST_ID, alerts = true))
            .build()
        NotificationManagerCompat.from(context).notify(TEST_ID, notification)
    }

    /** "Updated to 1.2.99 - tap to open", after the app was replaced by an update. */
    fun updated(context: Context) {
        if (!canNotify(context)) return
        val app = context.applicationContext as App
        val notification = NotificationCompat.Builder(context, CHANNEL_SERVICE)
            .setSmallIcon(R.drawable.ic_stat_vehicle)
            .setContentTitle(app.i18n.t("native.update.done", "Updated to {version} - tap to open", "version" to BuildConfig.VERSION_NAME))
            .setAutoCancel(true)
            .setContentIntent(openApp(context, null, UPDATED_ID))
            .build()
        NotificationManagerCompat.from(context).notify(UPDATED_ID, notification)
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
    private const val SHARE_SALT = 0x5a5a5a
    private const val UPDATED_ID = 998
}
