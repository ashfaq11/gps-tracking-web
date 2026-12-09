package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import com.gpstracking.core.todayIst
import com.gpstracking.core.DeviceStatus
import com.gpstracking.core.formatDateTime
import com.gpstracking.core.formatDistanceKm
import com.gpstracking.core.formatDurationMin
import com.gpstracking.core.formatSpeed
import com.gpstracking.core.parseTime
import com.gpstracking.core.statusOf
import com.gpstracking.nativeapp.App
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** The first screen: the fleet at a glance and the last 24 hours. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun DashboardScreen(app: App, onOpen: (String) -> Unit, onAllReports: () -> Unit, onOrder: () -> Unit, onAskAi: () -> Unit, onStatus: (DeviceStatus) -> Unit = {}) {
    val devices by app.fleet.devices.collectAsStateWithLifecycle()
    val latest by app.fleet.latest.collectAsStateWithLifecycle()
    val loadedAt by app.fleet.loadedAt.collectAsStateWithLifecycle()
    val report by app.fleet.last24h.collectAsStateWithLifecycle()
    val error by app.fleet.error.collectAsStateWithLifecycle()
    val retryScope = androidx.compose.runtime.rememberCoroutineScope()
    var askAiEnabled by androidx.compose.runtime.remember { androidx.compose.runtime.mutableStateOf(false) }
    LaunchedEffect(Unit) { askAiEnabled = runCatching { app.api.aiStatus().enabled }.getOrDefault(false) }

    // The fleet and its last-24-hours figures, fresh on opening and then
    // every minute while on screen.
    // Only while the app is in front: it stops in the background and refreshes at
    // once on return. Every 30 s while a vehicle moves, every 3 minutes when all are parked.
    val lifecycle = androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(lifecycle) {
        lifecycle.repeatOnLifecycle(androidx.lifecycle.Lifecycle.State.STARTED) {
            while (true) {
                app.fleet.refresh()
                app.fleet.prefetchToday(devices.map { it.deviceId })
                delay(app.fleet.refreshDelayMs())
            }
        }
    }

    val statuses = devices.groupingBy { statusOf(it.lastSeen) }.eachCount()
    val newest = devices.mapNotNull { parseTime(it.lastSeen) }.maxOrNull()

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        app.session.user.value?.let {
            Text(tr("native.welcome", "Welcome, {name}", "name" to it.displayName), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
        }

        if (loadedAt == null && devices.isEmpty()) {
            // A failed first load: say so with a Retry instead of zero counts that look real.
            if (error != null) RetryPanel { retryScope.launch { app.fleet.refresh() } } else SkeletonRows(shape = SkeletonShape.TILES, modifier = Modifier.padding(horizontal = 0.dp))
            return@Column
        }
        // A later refresh failed: the figures below are the last good ones.
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        if (devices.isEmpty()) {
            SectionCard(tr("dash.empty.title", "No devices yet")) {
                Muted(tr("dash.empty.user", "No device has reported a position for this account yet."))
                TextButton(onClick = onOrder) { Text(tr("dash.empty.order", "Don't have a tracker yet? Order one →")) }
            }
            return@Column
        }

        SectionCard(null) {
            KpiGrid(
                listOf(
                    Triple(
                        tr("dash.tile.devices", "Devices"),
                        devices.size.toString(),
                        tr("dash.tile.devices.hint", "{count} reporting now", "count" to (statuses[DeviceStatus.LIVE] ?: 0)),
                    ),
                    Triple(tr("dash.tile.lastUpdate", "Last update"), agoText(newest), newest?.let { formatDateTime(it) }),
                ),
            )
            // The four statuses as equal tiles in one row: the count large, the name under it;
            // a tap opens Vehicles filtered to it.
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                DeviceStatus.entries.forEach { status ->
                    Column(
                        Modifier.weight(1f)
                            .clip(RoundedCornerShape(12.dp))
                            .background(MaterialTheme.colorScheme.surfaceVariant)
                            .clickable { onStatus(status) }
                            .padding(horizontal = 4.dp, vertical = 10.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            StatusDot(status)
                            Spacer(Modifier.width(6.dp))
                            Text(
                                (statuses[status] ?: 0).toString(),
                                style = MaterialTheme.typography.titleLarge,
                                fontWeight = FontWeight.SemiBold,
                            )
                        }
                        Text(
                            statusName(status),
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            textAlign = TextAlign.Center,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }
        }

        SectionCard(tr("dash.drive.title", "Today, {date}", "date" to java.time.format.DateTimeFormatter.ofPattern("d MMM", java.util.Locale.ENGLISH).format(todayIst()))) {
            val totals = report?.totals
            if (totals == null) {
                Loading()
            } else {
                KpiGrid(
                    listOfNotNull(
                        Triple(tr("report.kpi.distance", "Distance"), formatDistanceKm(totals.distanceKm), null),
                        Triple(tr("report.kpi.running", "Running time"), formatDurationMin(totals.runningMinutes), null),
                        Triple(tr("report.kpi.halts", "Halts"), totals.haltCount.toString(), null),
                        totals.maxSpeedKmh.shownSpeed()?.let { top ->
                            Triple(
                                tr("report.kpi.topSpeed", "Top speed"),
                                formatSpeed(top),
                                // Which vehicle it was: the question a fleet owner asks next.
                                report?.devices?.filter { it.maxSpeedKmh != null }?.maxByOrNull { it.maxSpeedKmh!! }
                                    ?.let { app.fleet.labelFor(it.deviceId) },
                            )
                        },
                    ),
                )
            }
            TextButton(onClick = onAllReports) { Text(tr("dash.drive.all", "All reports →")) }
        }

        SectionCard(tr("dash.recentlySeen", "Recently seen")) {
            devices.sortedByDescending { parseTime(it.lastSeen) }.take(6).forEach { device ->
                val fix = latest[device.deviceId]
                Row(
                    Modifier.fillMaxWidth().clickable { onOpen(device.deviceId) }.padding(vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    StatusDot(statusOf(device.lastSeen))
                    Spacer(Modifier.width(8.dp))
                    Column(Modifier.weight(1f)) {
                        Text(device.label, maxLines = 1, overflow = TextOverflow.Ellipsis, fontWeight = FontWeight.Medium)
                        val top = report?.devices?.firstOrNull { it.deviceId == device.deviceId }?.maxSpeedKmh.shownSpeed()
                        Muted(
                            listOfNotNull(
                                agoText(parseTime(device.lastSeen)),
                                formatSpeed(fix?.speedKmh),
                                top?.let { tr("native.top", "top {speed}", "speed" to formatSpeed(it)) },
                            ).joinToString(" · "),
                        )
                    }
                    HaltedPill(device.haltedSince)
                    Spacer(Modifier.width(6.dp))
                    IgnitionPill(device.ignition)
                }
            }
        }
        if (askAiEnabled) SectionCard(tr("native.ai.title", "GPS AI")) {
            Muted(tr("native.ai.dashboardHint", "Ask questions about your fleet and vehicle activity."))
            TextButton(onClick = onAskAi) { Text(tr("native.ai.open", "Open GPS AI →")) }
        }
    }
}

/** A status's name, translated (the web app's keys). */
@Composable
fun statusName(status: DeviceStatus): String = when (status) {
    DeviceStatus.LIVE -> tr("status.live", "Online")
    DeviceStatus.IDLE -> tr("status.idle", "Recently seen")
    DeviceStatus.STALE -> tr("status.stale", "Not updating")
    DeviceStatus.OFFLINE -> tr("status.offline", "Offline")
}
