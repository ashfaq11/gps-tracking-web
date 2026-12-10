package com.gpstracking.nativeapp.ui

import androidx.compose.ui.draw.clip
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.background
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
import androidx.compose.material3.Card
import androidx.compose.material3.Icon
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
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.rememberCoroutineScope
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
import androidx.core.app.NotificationManagerCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.core.AlertKind
import com.gpstracking.core.ServerAlert
import com.gpstracking.core.dayWindow
import com.gpstracking.core.parseTime
import com.gpstracking.core.formatClock
import com.gpstracking.core.LATE_ALERT_MIN
import com.gpstracking.core.toEvent
import com.gpstracking.core.formatDate
import com.gpstracking.core.formatDateTime
import com.gpstracking.core.todayIst
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.alerts.AlertService
import com.gpstracking.nativeapp.alerts.Notifier
import java.time.Duration
import java.time.LocalDate
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** Speed limits offered by the driving report. (A vehicle's overspeed alert limit is set in Devices.) */
val SPEED_LIMITS = listOf(60, 80, 100, 120)

@Composable
fun kindLabel(kind: AlertKind): String = when (kind) {
    AlertKind.MOTION -> tr("native.kind.motion", "Start / stop")
    AlertKind.IGNITION -> tr("native.kind.ignition", "Ignition")
    AlertKind.OVERSPEED -> tr("native.kind.overspeed", "Overspeed")
    AlertKind.HARSH -> tr("native.kind.harsh", "Harsh driving")
    AlertKind.GEOFENCE -> tr("nav.geofences", "Geofences")
    AlertKind.POWER -> tr("notifications.kind.power", "Tracker alarms")
}

/**
 * The alert kinds this account has: geofence alerts only where an admin switched
 * geofences on, overspeed and harsh-driving ones only with the driving report.
 */
@Composable
fun alertKinds(app: App): List<AlertKind> {
    val user by app.session.user.collectAsStateWithLifecycle()
    return AlertKind.entries.filter {
        when (it) {
            AlertKind.GEOFENCE -> user?.canUseGeofences == true
            AlertKind.OVERSPEED, AlertKind.HARSH -> user?.canUseDriving == true
            else -> true
        }
    }
}

/** Alerts fetched at a time; "Load more" reads the next page. */
private const val PAGE_SIZE = 50

/**
 * The notifications screen: the server's alerts history -- every alert, kept
 * 3 months and the same as on the web -- newest first, one day at a time
 * (today unless another is picked), by kind and by vehicle, a page at a time.
 * Nothing here can be cleared or deleted. Tap one to open the vehicle.
 * Looking at the newest marks them read, here and on the web (the top bar's
 * badge counts the unread ones). The gear shows the alert settings.
 */
@Composable
fun AlertsScreen(app: App, onOpen: (String) -> Unit, refreshTick: Int = 0) {
    val context = LocalContext.current
    val devices by app.fleet.devices.collectAsStateWithLifecycle()
    val kinds = alertKinds(app)
    var filter by rememberSaveable { mutableStateOf<String?>(null) }
    var vehicle by rememberSaveable { mutableStateOf<String?>(null) }
    val today = remember { todayIst() }
    var day by rememberSaveable { mutableStateOf(today.toString()) }
    var picking by remember { mutableStateOf(false) }
    var shown by remember { mutableStateOf<ServerAlert?>(null) }
    val shownDay = LocalDate.parse(day)
    var showSettings by rememberSaveable { mutableStateOf(false) }

    var entries by remember { mutableStateOf<List<ServerAlert>>(emptyList()) }
    var total by remember { mutableIntStateOf(0) }
    var page by remember { mutableIntStateOf(1) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var reload by remember { mutableIntStateOf(0) }
    // The read mark when the screen opened, so what was unread stays marked.
    var seenOnOpen by remember { mutableStateOf<Long?>(null) }
    // Alerts swiped as read on this screen (the server's mark is a high-water line, set on opening).
    var readHere by remember { mutableStateOf(setOf<Long>()) }
    val scope = rememberCoroutineScope()

    suspend fun fetch(pageNo: Int): com.gpstracking.core.AlertPage {
        val window = dayWindow(shownDay)
        return app.api.alerts(
            since = window.since,
            until = window.until,
            kinds = AlertKind.entries.firstOrNull { it.name == filter }?.serverKinds.orEmpty(),
            deviceId = vehicle,
            page = pageNo,
            size = PAGE_SIZE,
        )
    }

    LaunchedEffect(Unit) { seenOnOpen = runCatching { app.api.alertsUnread().seenId }.getOrDefault(0L) }
    LaunchedEffect(day, filter, vehicle, reload, refreshTick) {
        loading = true
        error = null
        entries = emptyList()
        page = 1
        // Today, every kind, every vehicle: the view that is also kept for when there is no connection.
        val defaultView = filter == null && vehicle == null && day == today.toString()
        try {
            val first = fetch(1)
            entries = first.entries
            total = first.total
            if (defaultView) app.fleet.cacheAlerts(first.entries, first.total)
            // Looking at the newest, unfiltered: that much is read, here and on the web.
            if (filter == null && vehicle == null) first.entries.firstOrNull()?.let { app.fleet.markAlertsSeen(it.id) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            // The server could not be reached (not refused): the last list stays, under the offline banner.
            val saved = if (defaultView && e !is com.gpstracking.core.ApiException) app.fleet.cachedAlerts() else null
            if (saved != null) {
                entries = saved.entries
                total = saved.total
            } else {
                error = messageFor(e)
            }
        }
        loading = false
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
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                FilterChip(selected = shownDay == today, onClick = { day = today.toString() }, label = { Text(tr("report.period.today", "Today")) })
                FilterChip(
                    selected = shownDay != today,
                    onClick = { picking = true },
                    leadingIcon = { Icon(Icons.Default.DateRange, contentDescription = null, modifier = Modifier.size(16.dp)) },
                    label = { Text(if (shownDay == today) tr("native.report.pickDate", "Date") else formatDate(shownDay)) },
                )
                if (devices.size > 1) {
                    VehicleDropdown(
                        vehicle?.let(app.fleet::labelFor) ?: tr("notifications.allVehicles", "All vehicles"),
                        listOf<Pair<String?, String>>(null to tr("notifications.allVehicles", "All vehicles")) + devices.map { it.deviceId to it.label },
                        onPick = { vehicle = it },
                    )
                }
            }
        }
        item {
            TextButton(onClick = { showSettings = !showSettings }) {
                Text(if (showSettings) tr("native.alerts.hideSettings", "Hide settings") else tr("native.alerts.settings", "Alert settings"))
            }
        }
        if (showSettings) item { AlertSettingsCard(app) }
        item {
            if (!loading && error == null) {
                Muted(tr("notifications.count", "{count} notification(s)", "count" to total))
            }
        }
        if (loading) item { SkeletonRows(6, shape = SkeletonShape.ALERT) }
        error?.let { message -> item { ErrorText(message); TextButton(onClick = { reload++ }) { Text(tr("trackers.refresh", "Refresh")) } } }
        if (!loading && error == null && entries.isEmpty()) {
            item {
                Muted(
                    tr("native.alerts.noneOnDay", "No alerts on {day} for this filter.", "day" to formatDate(shownDay)),
                    Modifier.padding(vertical = 8.dp),
                )
            }
        }
        // One day at a time, so the list is grouped by hour (IST), newest first.
        entries.groupBy { e -> parseTime(e.occurredAt)?.atZone(IST_ZONE)?.truncatedTo(java.time.temporal.ChronoUnit.HOURS) }
            .forEach { (hour, inHour) ->
        if (hour != null) item(key = "h-$hour") {
            Text(
                formatClock(hour.toInstant()),
                style = MaterialTheme.typography.labelLarge,
                fontWeight = FontWeight.SemiBold,
                color = MaterialTheme.colorScheme.primary,
                modifier = Modifier.padding(top = 6.dp),
            )
        }
        items(inHour, key = { it.id }) { e ->
            val event = e.toEvent()
            val (title, text) = event?.let { Notifier.describe(context, it, app.fleet.labelFor(e.deviceId)) } ?: (e.kind to "")
            val unread = e.id > (seenOnOpen ?: Long.MAX_VALUE) && e.id !in readHere
            // Swipe either way to mark it read: the highlight goes, the alert stays (alerts are never deleted).
            val swipe = androidx.compose.material3.rememberSwipeToDismissBoxState(
                confirmValueChange = { v ->
                    if (v != androidx.compose.material3.SwipeToDismissBoxValue.Settled) readHere = readHere + e.id
                    false
                },
            )
            androidx.compose.material3.SwipeToDismissBox(
                state = swipe,
                backgroundContent = {
                    Box(
                        Modifier.fillMaxSize().clip(CardDefaults.shape).background(MaterialTheme.colorScheme.primaryContainer).padding(horizontal = 20.dp),
                        contentAlignment = Alignment.CenterStart,
                    ) { Text(tr("native.alert.markRead", "Mark read"), color = MaterialTheme.colorScheme.onPrimaryContainer, style = MaterialTheme.typography.labelLarge) }
                },
            ) {
            Card(
                Modifier.fillMaxWidth().clickable { shown = e },
                colors = if (unread) CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.secondaryContainer) else CardDefaults.cardColors(),
            ) {
                Column(Modifier.padding(14.dp)) {
                    Text(title, fontWeight = FontWeight.SemiBold)
                    Muted("$text · ${parseTime(e.occurredAt)?.let { formatDateTime(it) }.orEmpty()}")
                    placeName(app, e.latitude, e.longitude)?.let { address ->
                        Text(
                            address,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
                        )
                    }
                    // The tracker was offline and uploaded this later: the alert is late, the event is not.
                    val happened = parseTime(e.occurredAt)
                    val learned = parseTime(e.recordedAt)
                    if (happened != null && learned != null && Duration.between(happened, learned).toMinutes() >= LATE_ALERT_MIN) {
                        Muted(tr("native.alert.late", "Received late, at {time}: the tracker was out of signal.", "time" to formatClock(learned)))
                    }
                }
            }
            }
        }
            }
        if (!loading && entries.size < total) {
            item {
                var more by remember { mutableStateOf(false) }
                OutlinedButton(
                    enabled = !more,
                    onClick = {
                        scope.launch {
                            more = true
                            try {
                                val next = fetch(page + 1)
                                entries = entries + next.entries.filter { n -> entries.none { it.id == n.id } }
                                page += 1
                            } catch (e: CancellationException) {
                                throw e
                            } catch (e: Exception) {
                                error = messageFor(e)
                            }
                            more = false
                        }
                    },
                ) { Text(tr("notifications.loadMore", "Load more ({shown} of {total})", "shown" to entries.size, "total" to total)) }
            }
        }
    }
    shown?.let { a -> AlertPlaceDialog(app, a, onOpen) { shown = null } }
    if (picking) {
        DayPickerDialog(shownDay, today.minusDays(90), today, onPick = { day = it.toString() }) { picking = false }
    }
}

/**
 * Alerts on/off in the background, which kinds are announced and a test
 * sound -- on the notifications screen and in Settings. (Each vehicle's
 * overspeed limit is set in Devices.)
 */
@Composable
fun AlertSettingsCard(app: App) {
    val context = LocalContext.current
    val alertsOn by app.alerts.enabled.collectAsStateWithLifecycle()
    val kinds by app.alerts.kinds.collectAsStateWithLifecycle()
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
                        tr("native.alerts.hint2", "An alert tone for the alerts below — even with the app closed."),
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
            if (alertsOn) {
                val silent by app.alerts.silent.collectAsStateWithLifecycle()
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(tr("native.alerts.silent", "Silent alerts"))
                        Muted(tr("native.alerts.silentHint", "Alerts still appear, but without sound or vibration."))
                    }
                    Switch(checked = silent, onCheckedChange = { app.alerts.setSilent(it) })
                }
            }
            if (alertsOn) KeepAlertsRunningCard()
            offered.forEach { k ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(kindLabel(k))
                        Muted(
                            when (k) {
                                AlertKind.MOTION -> tr("native.kind.motionHint", "A vehicle starts moving or stops")
                                AlertKind.IGNITION -> tr("native.kind.ignitionHint", "Ignition switches on or off")
                                AlertKind.OVERSPEED -> tr("native.kind.overspeedHint2", "Goes over the vehicle's speed limit (set per vehicle in Devices)")
                                AlertKind.HARSH -> tr("native.kind.harshHint", "Speed changes by 50 km/h within 10 s")
                                AlertKind.GEOFENCE -> tr("native.kind.geofenceHint", "A vehicle leaves or enters a geofence set to alert")
                                AlertKind.POWER -> tr("native.kind.powerHint2", "Power cut, SOS button, or the parked vehicle shaken or moved")
                            },
                        )
                    }
                    Switch(checked = k in kinds, onCheckedChange = { app.alerts.setKind(k, it) })
                }
            }
            var testBlocked by remember { mutableStateOf<Boolean?>(null) }
            OutlinedButton(onClick = {
                // Posts through the same channel the real alerts use; says so if Android will not show it.
                testBlocked = !Notifier.canNotify(context) || !NotificationManagerCompat.from(context).areNotificationsEnabled()
                Notifier.showTest(context)
            }) { Text(tr("settings.sound.test", "Play test sound")) }
            when (testBlocked) {
                true -> Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        tr("native.alerts.test.blocked", "Android is blocking notifications for this app, so nothing was shown."),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.error,
                        modifier = Modifier.weight(1f),
                    )
                    TextButton(onClick = { notificationSettings(context) }) { Text(tr("native.alerts.blocked.open", "Open settings")) }
                }
                false -> Muted(tr("native.alerts.test.sent", "Test notification sent. Look at your notification bar."))
                null -> Unit
            }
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

private val IST_ZONE: java.time.ZoneId = java.time.ZoneId.of("Asia/Kolkata")
