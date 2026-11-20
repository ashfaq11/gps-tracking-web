package com.gpstracking.nativeapp.ui

import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.app.NotificationManagerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.alerts.Notifier

/** Phone makers whose battery managers stop background apps unless told otherwise. */
private val AGGRESSIVE = setOf(
    "xiaomi", "redmi", "poco", "oppo", "realme", "oneplus", "vivo", "iqoo", "huawei", "honor",
    "samsung", "asus", "tecno", "infinix", "itel", "meizu", "lenovo", "motorola",
)

/** Each maker's own "auto-start" screen, where it has one; tried in turn, then the app's settings page. */
private val AUTOSTART = mapOf(
    "xiaomi" to ComponentName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"),
    "redmi" to ComponentName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"),
    "poco" to ComponentName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"),
    "oppo" to ComponentName("com.coloros.safecenter", "com.coloros.safecenter.startupapp.StartupAppListActivity"),
    "realme" to ComponentName("com.coloros.safecenter", "com.coloros.safecenter.startupapp.StartupAppListActivity"),
    "vivo" to ComponentName("com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"),
    "iqoo" to ComponentName("com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"),
    "huawei" to ComponentName("com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"),
    "honor" to ComponentName("com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"),
)

private fun appSettings(context: Context) {
    context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
}

internal fun notificationSettings(context: Context) {
    val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
        .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    try { context.startActivity(intent) } catch (_: ActivityNotFoundException) { appSettings(context) }
}

/** A counter that goes up each time the app comes back to the front -- to look at a system setting again. */
@Composable
private fun rememberResumeCount(): Int {
    val owner = LocalLifecycleOwner.current
    var count by remember { mutableIntStateOf(0) }
    DisposableEffect(owner) {
        val observer = LifecycleEventObserver { _, event -> if (event == Lifecycle.Event.ON_RESUME) count++ }
        owner.lifecycle.addObserver(observer)
        onDispose { owner.lifecycle.removeObserver(observer) }
    }
    return count
}

/**
 * Alerts are switched on but Android will not show them (the permission was refused, or
 * notifications are turned off for the app): say so, with the way to the setting, instead of
 * failing silently. Checked again whenever the app comes back to the front.
 */
@Composable
fun NotificationsBlockedBanner(app: App) {
    val context = LocalContext.current
    val alertsOn by app.alerts.enabled.collectAsStateWithLifecycle()
    val resumed = rememberResumeCount()
    val blocked = remember(resumed, alertsOn) {
        alertsOn && (!Notifier.canNotify(context) || !NotificationManagerCompat.from(context).areNotificationsEnabled())
    }
    if (!blocked) return
    Card(
        Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer),
    ) {
        Row(Modifier.padding(start = 16.dp, end = 8.dp, top = 8.dp, bottom = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(
                tr("native.alerts.blocked", "Alerts can't reach you: notifications are blocked for this app."),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onErrorContainer,
                modifier = Modifier.weight(1f),
            )
            TextButton(onClick = { notificationSettings(context) }) { Text(tr("native.alerts.blocked.open", "Open settings")) }
        }
    }
}

/**
 * On phones whose battery manager kills background apps, how to keep the alerts running:
 * allow auto-start and unrestricted battery use. Shown once, with the alerts on; "Got it" hides it.
 */
@Composable
fun KeepAlertsRunningCard() {
    val context = LocalContext.current
    val prefs = remember { context.getSharedPreferences("alerts_help", Context.MODE_PRIVATE) }
    var done by remember { mutableStateOf(prefs.getBoolean("done", false)) }
    val maker = Build.MANUFACTURER.lowercase()
    if (done || maker !in AGGRESSIVE) return
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(tr("native.alerts.keep.title", "Keep alerts running"), fontWeight = FontWeight.SemiBold)
        Muted(
            tr(
                "native.alerts.keep.body",
                "Some phones stop background apps to save battery. Allow this app to auto-start and set its battery use to unrestricted, or alerts may arrive late or not at all.",
            ),
        )
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            AUTOSTART[maker]?.let { component ->
                OutlinedButton(onClick = {
                    try {
                        context.startActivity(Intent().setComponent(component).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    } catch (_: Exception) {
                        appSettings(context)
                    }
                }) { Text(tr("native.alerts.keep.autostart", "Auto-start")) }
            }
            OutlinedButton(onClick = {
                try {
                    context.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                } catch (_: Exception) {
                    appSettings(context)
                }
            }) { Text(tr("native.alerts.keep.battery", "Battery")) }
            TextButton(onClick = { prefs.edit().putBoolean("done", true).apply(); done = true }) { Text(tr("native.alerts.keep.done", "Got it")) }
        }
    }
}
