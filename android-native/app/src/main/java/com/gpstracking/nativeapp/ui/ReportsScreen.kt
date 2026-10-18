package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.gpstracking.core.DrivingReport
import com.gpstracking.core.GeofenceReport
import com.gpstracking.core.TripReport
import com.gpstracking.core.formatDateTime
import com.gpstracking.core.formatDistanceKm
import com.gpstracking.core.formatDurationMin
import com.gpstracking.core.formatSpeed
import com.gpstracking.core.parseTime
import com.gpstracking.nativeapp.App
import kotlinx.coroutines.CancellationException

/** Trips, driving behaviour and geofence activity, for a chosen period. */
@Composable
fun ReportsScreen(app: App) {
    var tab by rememberSaveable { mutableIntStateOf(0) }
    var period by rememberSaveable { mutableStateOf(Period.TODAY) }
    Column(Modifier.fillMaxSize()) {
        TabRow(selectedTabIndex = tab) {
            Tab(selected = tab == 0, onClick = { tab = 0 }, text = { Text(tr("report.title.mine", "Trip report")) })
            Tab(selected = tab == 1, onClick = { tab = 1 }, text = { Text(tr("driving.title", "Driving")) })
            Tab(selected = tab == 2, onClick = { tab = 2 }, text = { Text(tr("nav.geofences", "Geofences")) })
        }
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            PeriodChips(period, { period = it })
            when (tab) {
                0 -> TripReportView(app, period)
                1 -> DrivingView(app, period)
                else -> GeofenceReportView(app, period)
            }
        }
    }
}

/** Loads `load` for each period; null while loading, error text on failure. */
@Composable
private fun <T> rememberReport(period: Period, vararg keys: Any, load: suspend () -> T): Pair<T?, String?> {
    var data by remember { mutableStateOf<T?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(period, *keys) {
        data = null
        error = null
        try {
            data = load()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            error = messageFor(e)
        }
    }
    return data to error
}

@Composable
private fun TripReportView(app: App, period: Period) {
    val (report, error) = rememberReport<TripReport>(period) {
        val (since, until) = period.window()
        app.api.tripReport(since, until)
    }
    ErrorText(error)
    if (report == null) {
        if (error == null) Loading()
        return
    }
    val t = report.totals
    SectionCard(null) {
        KpiGrid(
            listOf(
                Triple(tr("report.kpi.distance", "Distance"), formatDistanceKm(t.distanceKm), tr("report.vehicles", "{count} vehicle(s)", "count" to t.devices)),
                Triple(tr("report.kpi.running", "Running time"), formatDurationMin(t.runningMinutes), tr("report.kpi.runningHint", "time spent moving")),
                Triple(tr("report.kpi.halts", "Halts"), t.haltCount.toString(), tr("report.kpi.haltsHint", "stops of {minutes} min or more", "minutes" to 10)),
                Triple(tr("report.kpi.halted", "Halted time"), formatDurationMin(t.haltMinutes), tr("report.kpi.haltedHint", "incl. silent parked time")),
                Triple(tr("report.kpi.shortStops", "Short stops"), formatDurationMin(t.shortStopMinutes), tr("report.kpi.shortStopsHint", "stops under {minutes} min", "minutes" to 10)),
                Triple(tr("report.kpi.noData", "No data"), formatDurationMin(t.noDataMinutes), tr("report.kpi.noDataHint", "tracker silent or offline")),
                Triple(tr("report.kpi.topSpeed", "Top speed"), formatSpeed(t.maxSpeedKmh), tr("report.kpi.topSpeedHint", "fastest reading")),
            ),
        )
    }
    if (report.devices.isEmpty()) {
        Muted(tr("report.empty", "No trips in this period."))
        return
    }
    report.devices.forEach { d ->
        SectionCard(app.fleet.labelFor(d.deviceId)) {
            KpiGrid(
                listOf(
                    Triple(tr("report.col.distance", "Distance"), formatDistanceKm(d.distanceKm), null),
                    Triple(tr("report.col.running", "Running"), formatDurationMin(d.runningMinutes), null),
                    Triple(tr("report.col.halts", "Halts"), "${d.haltCount} · ${formatDurationMin(d.haltMinutes)}", null),
                    Triple(tr("report.col.topSpeed", "Top speed"), formatSpeed(d.maxSpeedKmh), null),
                ),
            )
        }
    }
}

@Composable
private fun DrivingView(app: App, period: Period) {
    var limit by rememberSaveable { mutableIntStateOf(80) }
    val (report, error) = rememberReport<DrivingReport>(period, limit) {
        val (since, until) = period.window()
        app.api.drivingReport(since, until, limit)
    }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(tr("driving.limit", "Speed limit"))
        listOf(60, 80, 100, 120).forEach { l ->
            FilterChip(selected = limit == l, onClick = { limit = l }, label = { Text("$l") })
        }
    }
    ErrorText(error)
    if (report == null) {
        if (error == null) Loading()
        return
    }
    if (report.devices.isEmpty()) {
        Muted(tr("driving.empty", "No vehicles drove in this period."))
        return
    }
    report.devices.sortedBy { it.score ?: 101 }.forEach { d ->
        SectionCard(app.fleet.labelFor(d.deviceId)) {
            val score = d.score
            Text(
                score?.toString() ?: tr("driving.noScore", "Not enough driving to score"),
                style = if (score != null) MaterialTheme.typography.displaySmall else MaterialTheme.typography.bodyMedium,
                fontWeight = FontWeight.Bold,
                color = when {
                    score == null -> MaterialTheme.colorScheme.onSurfaceVariant
                    score >= 80 -> StatusColors.live
                    score >= 60 -> StatusColors.idle
                    else -> Color(0xFFDC2626)
                },
            )
            KpiGrid(
                listOf(
                    Triple(tr("driving.overspeed", "Overspeed"), formatDurationMin(d.overspeedMinutes), null),
                    Triple(tr("driving.night", "Night driving"), formatDurationMin(d.nightMinutes), null),
                    Triple(tr("driving.suddenStops", "Sudden stops"), d.suddenStops.toString(), null),
                    Triple(tr("driving.suddenStarts", "Sudden starts"), d.suddenStarts.toString(), null),
                    Triple(tr("driving.idle", "Idling"), d.idleMinutes?.let { formatDurationMin(it) } ?: "--", null),
                    Triple(tr("report.col.distance", "Distance"), formatDistanceKm(d.distanceKm), null),
                ),
            )
            d.events.take(5).forEach { e ->
                HorizontalDivider()
                val text = when (e.kind) {
                    "overspeed" -> tr("driving.event.overspeed", "Over the limit for {duration}, up to {speed}", "duration" to formatDurationMin(e.minutes), "speed" to formatSpeed(e.maxSpeedKmh))
                    "night_drive" -> tr("driving.event.night_drive", "Drove at night for {duration}", "duration" to formatDurationMin(e.minutes))
                    "long_idle" -> tr("driving.event.long_idle", "Engine on without moving for {duration}", "duration" to formatDurationMin(e.minutes))
                    else -> tr("driving.event.long_halt", "Parked for {duration}", "duration" to formatDurationMin(e.minutes))
                }
                Muted("${parseTime(e.at)?.let { formatDateTime(it) } ?: ""} · $text")
            }
        }
    }
}

@Composable
private fun GeofenceReportView(app: App, period: Period) {
    val (report, error) = rememberReport<GeofenceReport>(period) {
        val (since, until) = period.window()
        app.api.geofenceReport(since, until)
    }
    ErrorText(error)
    if (report == null) {
        if (error == null) Loading()
        return
    }
    val t = report.totals
    SectionCard(null) {
        KpiGrid(
            listOf(
                Triple(tr("native.geo.crossings", "Crossings"), (t.entries + t.exits).toString(), "${t.entries} in · ${t.exits} out"),
                Triple(tr("native.geo.vehicles", "Vehicles"), t.vehicles.toString(), null),
                Triple(tr("native.geo.inside", "Time inside"), formatDurationMin(t.timeInsideMinutes), null),
                Triple(tr("native.geo.outside", "Time outside"), formatDurationMin(t.timeOutsideMinutes), null),
                Triple(tr("native.geo.alerts", "Alerts sent"), t.alerts.toString(), null),
            ),
        )
    }
    if (report.geofences.isEmpty()) {
        Muted(tr("geofence.reportEmpty", "No vehicle has crossed a geofence yet."))
        return
    }
    report.geofences.forEach { g ->
        SectionCard(g.name) {
            Muted("${g.entries} in · ${g.exits} out · ${g.alerts} alerts · inside ${formatDurationMin(g.timeInsideMinutes)}")
        }
    }
}
