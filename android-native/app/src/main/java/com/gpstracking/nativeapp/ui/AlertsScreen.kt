package com.gpstracking.nativeapp.ui

import android.Manifest
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.DateRange
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material3.Card
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.core.AlertKind
import com.gpstracking.core.IST
import com.gpstracking.core.formatDate
import com.gpstracking.core.formatDateTime
import com.gpstracking.core.todayIst
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.alerts.AlertService
import com.gpstracking.nativeapp.alerts.Notifier
import java.time.Instant
import java.time.LocalDate

/** Speed limits offered for overspeed alerts, as in the driving report. */
val SPEED_LIMITS = listOf(60, 80, 100, 120)

@Composable
fun kindLabel(kind: AlertKind): String = when (kind) {
    AlertKind.MOTION -> tr("native.kind.motion", "Start / stop")
    AlertKind.IGNITION -> tr("native.kind.ignition", "Ignition")
    AlertKind.OVERSPEED -> tr("native.kind.overspeed", "Overspeed")
    AlertKind.HARSH -> tr("native.kind.harsh", "Harsh driving")
    AlertKind.GEOFENCE -> tr("nav.geofences", "Geofences")
}

/** The alert kinds this account has: geofence alerts only where an admin switched geofences on. */
@Composable
fun alertKinds(app: App): List<AlertKind> {
    val user by app.session.user.collectAsStateWithLifecycle()
    return AlertKind.entries.filter { it != AlertKind.GEOFENCE || user?.canUseGeofences == true }
}

/**
 * The notifications screen: the alerts on this phone, kept until deleted or
 * cleared, newest first -- one day at a time (today unless another is
 * picked) and by kind; tap one to open the vehicle, the bin deletes it. Opening it marks every
 * alert seen (the top bar's badge counts the unseen ones). The gear shows
 * the alert settings.
 */
@Composable
fun AlertsScreen(app: App, onOpen: (String) -> Unit) {
    val entries by app.history.entries.collectAsStateWithLifecycle()
    val seenAt = remember { app.alerts.lastSeenAt.value }
    val kinds = alertKinds(app)
    var filter by rememberSaveable { mutableStateOf<String?>(null) }
    val today = remember { todayIst() }
    var day by rememberSaveable { mutableStateOf(today.toString()) }
    var picking by remember { mutableStateOf(false) }
    val shownDay = LocalDate.parse(day)
    var showSettings by rememberSaveable { mutableStateOf(false) }

    // Seen once looked at -- including alerts arriving while it is open.
    LaunchedEffect(entries) {
        entries.firstOrNull()?.let { app.alerts.markSeen(it.at) }
    }

    val shown = entries.filter {
        (filter == null || it.kind == filter) && Instant.ofEpochMilli(it.at).atZone(IST).toLocalDate() == shownDay
    }
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                LazyRow(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    item { FilterChip(selected = filter == null, onClick = { filter = null }, label = { Text(tr("native.kind.all", "All")) }) }
                    items(kinds) { k ->
                        FilterChip(selected = filter == k.name, onClick = { filter = k.name }, label = { Text(kindLabel(k)) })
                    }
                }
            }
        }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                FilterChip(selected = shownDay == today, onClick = { day = today.toString() }, label = { Text(tr("report.period.today", "Today")) })
                FilterChip(
                    selected = shownDay != today,
                    onClick = { picking = true },
                    leadingIcon = { Icon(Icons.Default.DateRange, contentDescription = null, modifier = Modifier.size(16.dp)) },
                    label = { Text(if (shownDay == today) tr("native.report.pickDate", "Date") else formatDate(shownDay)) },
                )
            }
        }
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                TextButton(onClick = { showSettings = !showSettings }) {
                    Text(if (showSettings) tr("native.alerts.hideSettings", "Hide settings") else tr("native.alerts.settings", "Alert settings"))
                }
                if (entries.isNotEmpty()) TextButton(onClick = { app.history.clear() }) { Text(tr("dash.clear", "Clear")) }
            }
        }
        if (showSettings) item { AlertSettingsCard(app) }
        if (shown.isEmpty()) {
            item {
                Muted(
                    if (entries.isEmpty()) {
                        tr("native.alerts.empty", "No alerts yet. They appear here when a vehicle starts, stops, speeds, brakes hard or its ignition switches.")
                    } else {
                        tr("native.alerts.noneOnDay", "No alerts on {day} for this filter.", "day" to formatDate(shownDay))
                    },
                    Modifier.padding(vertical = 8.dp),
                )
            }
        }
        items(shown) { e ->
            val unread = e.at > seenAt
            Card(
                Modifier.fillMaxWidth().clickable { onOpen(e.deviceId) },
                colors = if (unread) CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.secondaryContainer) else CardDefaults.cardColors(),
            ) {
                Row(Modifier.padding(start = 14.dp, top = 6.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(e.title, fontWeight = FontWeight.SemiBold)
                        Muted("${e.text} · ${formatDateTime(Instant.ofEpochMilli(e.at))}")
                    }
                    IconButton(onClick = { app.history.remove(e) }) {
                        Icon(Icons.Default.Delete, contentDescription = tr("native.alerts.delete", "Delete alert"))
                    }
                }
            }
        }
    }
    if (picking) {
        DayPickerDialog(shownDay, today.minusDays(365), today, onPick = { day = it.toString() }) { picking = false }
    }
}

/**
 * Alerts on/off in the background, which kinds, the overspeed limit and a
 * test sound -- on the notifications screen and in Settings.
 */
@Composable
fun AlertSettingsCard(app: App) {
    val context = LocalContext.current
    val alertsOn by app.alerts.enabled.collectAsStateWithLifecycle()
    val kinds by app.alerts.kinds.collectAsStateWithLifecycle()
    val limit by app.alerts.speedLimitKmh.collectAsStateWithLifecycle()
    val offered = alertKinds(app)

    fun enableAlerts() {
        app.alerts.set(true)
        AlertService.start(context)
    }

    val askPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) enableAlerts()
    }

    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(tr("native.alerts.title", "Vehicle alerts"), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                    Text(
                        tr("native.alerts.hint2", "A loud alarm for the alerts below — even with the app closed."),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                Switch(
                    checked = alertsOn,
                    onCheckedChange = { on ->
                        if (!on) {
                            app.alerts.set(false)
                            AlertService.stop(context)
                        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !Notifier.canNotify(context)) {
                            askPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
                        } else {
                            enableAlerts()
                        }
                    },
                )
            }
            offered.forEach { k ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(kindLabel(k))
                        Muted(
                            when (k) {
                                AlertKind.MOTION -> tr("native.kind.motionHint", "A vehicle starts moving or stops")
                                AlertKind.IGNITION -> tr("native.kind.ignitionHint", "Ignition switches on or off")
                                AlertKind.OVERSPEED -> tr("native.kind.overspeedHint", "Goes over {limit} km/h", "limit" to limit)
                                AlertKind.HARSH -> tr("native.kind.harshHint", "Speed changes by 40 km/h within 15 s")
                                AlertKind.GEOFENCE -> tr("native.kind.geofenceHint", "A vehicle leaves or enters a geofence set to alert")
                            },
                        )
                    }
                    Switch(checked = k in kinds, onCheckedChange = { app.alerts.setKind(k, it) })
                }
            }
            SpeedLimitPicker(limit, app.session.user.collectAsStateWithLifecycle().value?.isAdmin == true, 1..250) { app.alerts.setSpeedLimit(it) }
            OutlinedButton(onClick = { Notifier.showTest(context) }) { Text(tr("settings.sound.test", "Play test sound")) }
            Text(
                "Keep the phone's alarm volume up. While alerts are on, Android shows a small \"Watching your vehicles\" notification.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

/**
 * The speed-limit chips, plus for admins a custom value -- handy for testing
 * overspeed alerts and reports at a walking pace. `range` is what the
 * consumer accepts (the driving report's API allows 5..200).
 */
@Composable
fun SpeedLimitPicker(limit: Int, isAdmin: Boolean, range: IntRange, onPick: (Int) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(tr("driving.limit", "Speed limit"))
            SPEED_LIMITS.forEach { l ->
                FilterChip(selected = limit == l, onClick = { onPick(l) }, label = { Text("$l") })
            }
        }
        if (isAdmin) {
            var custom by remember(limit) { mutableStateOf(if (limit in SPEED_LIMITS) "" else limit.toString()) }
            val value = custom.toIntOrNull()
            val valid = value != null && value in range
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = custom,
                    onValueChange = { custom = it.filter(Char::isDigit).take(3) },
                    label = { Text(tr("native.limit.custom", "Custom km/h ({min}–{max})", "min" to range.first, "max" to range.last)) },
                    singleLine = true,
                    isError = custom.isNotEmpty() && !valid,
                    keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = androidx.compose.ui.text.input.KeyboardType.Number),
                    modifier = Modifier.weight(1f),
                )
                OutlinedButton(enabled = valid && value != limit, onClick = { onPick(value!!) }) { Text(tr("native.limit.set", "Set")) }
            }
        }
    }
}
