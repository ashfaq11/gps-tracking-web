package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.DateRange
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import com.gpstracking.core.Stop
import com.gpstracking.core.drawingRoute
import com.gpstracking.nativeapp.ui.map.GoogleLayers
import com.gpstracking.nativeapp.ui.map.GoogleMapView
import com.gpstracking.nativeapp.ui.map.MapLayers
import com.gpstracking.nativeapp.ui.map.MapLibreView
import com.gpstracking.nativeapp.ui.map.SpeedLegend
import com.gpstracking.nativeapp.ui.map.useGoogleMap
import org.maplibre.android.geometry.LatLng
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.maps.Style
import com.gpstracking.core.DeviceReport
import com.gpstracking.core.Fix
import com.gpstracking.core.dayWindow
import com.gpstracking.core.DayTimeline
import com.gpstracking.core.TimelineEntry
import com.gpstracking.core.formatClock
import com.gpstracking.core.formatDate
import com.gpstracking.core.formatDistanceKm
import com.gpstracking.core.formatDurationMin
import com.gpstracking.core.formatSpeed
import com.gpstracking.core.time
import com.gpstracking.core.todayIst
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.data.FleetRepository
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import java.time.Instant
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.roundToInt

/**
 * Every vehicle's trip report for one IST day. A past day never changes: kept for the app's
 * lifetime, per account, so the week strip costs one request (today) after the first visit and
 * switching vehicle costs none.
 */
private object HistoryDays {
    val reports = HashMap<String, Map<String, DeviceReport>>()
}

internal suspend fun dayReports(app: App, day: LocalDate): Map<String, DeviceReport> {
    val key = "${app.session.user.value?.id ?: 0}|$day"
    HistoryDays.reports[key]?.takeIf { day != todayIst() }?.let { return it }
    val w = dayWindow(day)
    return app.api.tripReport(w.since, w.until).devices.associateBy { it.deviceId }.also { HistoryDays.reports[key] = it }
}

/**
 * History: pick a vehicle (chips) and a day (the week strip, or any day up to 90 days back), see
 * that day at a glance -- its route, figures and trips and halts in order -- and open the replay.
 */
@Composable
fun HistoryScreen(app: App, refreshTick: Int = 0, onOpen: (deviceId: String, day: LocalDate) -> Unit) {
    val devices by app.fleet.devices.collectAsStateWithLifecycle()
    val today = remember { todayIst() }
    // The vehicle picked last time, kept on the phone so History opens on it.
    val context = androidx.compose.ui.platform.LocalContext.current
    val saved = remember { context.getSharedPreferences("history", android.content.Context.MODE_PRIVATE) }
    var vehicle by rememberSaveable { mutableStateOf(saved.getString("vehicle", null)) }
    var dayText by rememberSaveable { mutableStateOf(today.toString()) }
    var picking by remember { mutableStateOf(false) }
    val day = runCatching { LocalDate.parse(dayText) }.getOrDefault(today)
    val chosen = vehicle?.takeIf { id -> devices.any { it.deviceId == id } } ?: devices.firstOrNull()?.deviceId

    // The last 7 days' reports (the week strip) and the picked day's, when it is older.
    var week by remember { mutableStateOf<Map<LocalDate, Map<String, DeviceReport>>>(emptyMap()) }
    LaunchedEffect(Unit) {
        val days = (6 downTo 0).map { today.minusDays(it.toLong()) }
        week = runCatching {
            // One request for the whole strip; an older server without it (404) gets one per day.
            val batch = try {
                app.api.dailyReports(7).days.takeIf { it.size == 7 }
            } catch (e: CancellationException) {
                throw e
            } catch (e: com.gpstracking.core.ApiException) {
                if (e.status == 404) null else throw e
            }
            if (batch != null) {
                val user = app.session.user.value?.id ?: 0
                days.zip(batch).associate { (d, report) ->
                    val byDevice = report.devices.associateBy { it.deviceId }
                    HistoryDays.reports["$user|$d"] = byDevice
                    d to byDevice
                }
            } else {
                coroutineScope { days.map { d -> async { d to dayReports(app, d) } }.awaitAll().toMap() }
            }
        }.getOrDefault(emptyMap())
    }
    var picked by remember { mutableStateOf<DeviceReport?>(null) }
    // Refresh re-reads today's figures (a past day never changes; see dayReports).
    LaunchedEffect(day, chosen, week, refreshTick) {
        val id = chosen ?: return@LaunchedEffect
        val cached = week[day].takeUnless { refreshTick > 0 && day == todayIst() }
        picked = cached?.get(id) ?: runCatching { dayReports(app, day)[id] }.getOrNull()
    }
    // The picked day's trips, halts and figures: the server's one calculation (the reports' too).
    var timeline by remember { mutableStateOf<DayTimeline?>(null) }
    var timelineFailed by remember { mutableStateOf(false) }
    LaunchedEffect(day, chosen, refreshTick) {
        timeline = null
        timelineFailed = false
        val id = chosen ?: return@LaunchedEffect
        val w = dayWindow(day)
        try {
            timeline = app.api.dayTimeline(id, w.since, day.plusDays(1).atStartOfDay(com.gpstracking.core.IST).toInstant())
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            timelineFailed = true
        }
    }
    // The picked day's positions: the route preview.
    var view by remember { mutableStateOf<FleetRepository.DayView?>(null) }
    var viewFailed by remember { mutableStateOf(false) }
    LaunchedEffect(day, chosen, refreshTick) {
        view = null
        viewFailed = false
        val id = chosen ?: return@LaunchedEffect
        try {
            view = app.fleet.dayView(id, day)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            viewFailed = true
        }
    }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        if (devices.isEmpty()) {
            Muted(tr("dash.empty.title", "No devices yet"), Modifier.padding(horizontal = 16.dp))
            return@Column
        }
        // The vehicles as chips: one tap switches.
        LazyRow(contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            items(devices, key = { it.deviceId }) { d ->
                FilterChip(
                    selected = d.deviceId == chosen,
                    onClick = { vehicle = d.deviceId; saved.edit().putString("vehicle", d.deviceId).apply() },
                    leadingIcon = { StatusDot(com.gpstracking.core.statusOf(d.lastSeen)) },
                    label = { Text(app.fleet.labelFor(d.deviceId), maxLines = 1) },
                )
            }
        }
        Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            WeekStrip(today, day, week, chosen, onPick = { dayText = it.toString() }, onPickDate = { picking = true })
            val lastFix = chosen?.let { app.fleet.latest.collectAsStateWithLifecycle().value[it] }
            val vehicleType = devices.firstOrNull { it.deviceId == chosen }?.icon ?: "car"
            // A day's view is kept while its fixes are unchanged, and a parked tracker sends none, so its halt
            // still going on is measured again to now here: else one under ten minutes when first seen never got its P.
            val stops = remember(view) { view?.stops.orEmpty().map { it.upTo(Instant.now()) } }
            RoutePreview(view?.route.orEmpty(), stops, view == null && !viewFailed, app.fleet.labelFor(chosen ?: ""), vehicleType, day, lastFix)
            // Replay sits right under the map it plays.
            Button(onClick = { chosen?.let { onOpen(it, day) } }, enabled = chosen != null, modifier = Modifier.fillMaxWidth().height(48.dp)) {
                Icon(Icons.Default.PlayArrow, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text(tr("native.history.replayDay", "Replay this day"))
            }
            // The cards and the timeline come from one calculation, so they always agree.
            DayFigures(timeline, picked)
            DayTimelineCard(timeline, timelineFailed, day)
        }
    }
    if (picking) {
        DayPickerDialog(day, today.minusDays(90), today, onPick = { dayText = it.toString() }) { picking = false }
    }
}

/** The last 7 days as tappable cells, each with a bar for the picked vehicle's km. */
@Composable
private fun WeekStrip(
    today: LocalDate,
    day: LocalDate,
    week: Map<LocalDate, Map<String, DeviceReport>>,
    vehicle: String?,
    onPick: (LocalDate) -> Unit,
    onPickDate: () -> Unit,
) {
    val days = (6 downTo 0).map { today.minusDays(it.toLong()) }
    val km = days.map { d -> vehicle?.let { week[d]?.get(it)?.distanceKm } }
    val max = km.maxOfOrNull { it ?: 0.0 }?.coerceAtLeast(1.0) ?: 1.0
    val dayName = DateTimeFormatter.ofPattern("EEE", Locale.ENGLISH)
    SectionCard(null) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                if (day.isBefore(days.first())) formatDate(day) else DateTimeFormatter.ofPattern("MMMM yyyy", Locale.ENGLISH).format(day),
                fontWeight = FontWeight.SemiBold,
            )
            Text(
                " · " + tr("native.history.kmPerDay", "km per day"),
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.weight(1f),
            )
            TextButton(onClick = onPickDate) {
                Icon(Icons.Default.DateRange, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(4.dp))
                Text(tr("native.report.pickDate", "Date"))
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
            days.forEachIndexed { i, d ->
                val on = d == day
                val fg = if (on) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface
                Column(
                    Modifier.weight(1f).clip(RoundedCornerShape(12.dp))
                        .background(if (on) MaterialTheme.colorScheme.primary else Color.Transparent)
                        .clickable { onPick(d) }.padding(vertical = 8.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(3.dp),
                ) {
                    Text(dayName.format(d), style = MaterialTheme.typography.labelSmall, color = fg.copy(alpha = 0.8f))
                    Text(d.dayOfMonth.toString(), fontWeight = FontWeight.Bold, color = fg)
                    Box(Modifier.height(30.dp), contentAlignment = Alignment.BottomCenter) {
                        val k = km[i] ?: 0.0
                        Box(
                            Modifier.width(8.dp).height((30 * k / max).dp.coerceAtLeast(2.dp)).clip(RoundedCornerShape(3.dp))
                                .background(
                                    when {
                                        on -> MaterialTheme.colorScheme.onPrimary
                                        k > 0 -> MaterialTheme.colorScheme.primary.copy(alpha = 0.4f)
                                        else -> MaterialTheme.colorScheme.outlineVariant
                                    },
                                ),
                        )
                    }
                    Text(km[i]?.takeIf { it > 0 }?.roundToInt()?.toString() ?: "–", style = MaterialTheme.typography.labelSmall, color = fg.copy(alpha = 0.85f))
                }
            }
        }
        Muted(tr("native.history.weekHint", "Any day up to 90 days back from Date"))
    }
}

/**
 * The picked day on a small map: the route and its halts over the basemap, with the vehicle where it
 * ended up. With no positions that day, the vehicle at its last reported place. Gestures are off so the
 * page still scrolls over it; Replay below opens the full map.
 */
@Composable
private fun RoutePreview(
    route: List<Fix>,
    stops: List<Stop>,
    loading: Boolean,
    vehicle: String,
    vehicleType: String,
    day: LocalDate,
    lastFix: Fix? = null,
    speedLimitKmh: Int? = null,
) {
    val context = LocalContext.current
    val padding = with(LocalDensity.current) { 28.dp.roundToPx() }
    var map by remember { mutableStateOf<MapLibreMap?>(null) }
    var style by remember { mutableStateOf<Style?>(null) }
    var gMap by remember { mutableStateOf<com.google.android.gms.maps.GoogleMap?>(null) }
    val here = if (route.isNotEmpty()) route.last() else lastFix?.takeIf { it.latitude != 0.0 || it.longitude != 0.0 }
    LaunchedEffect(style, gMap, route, stops, here, speedLimitKmh) {
        if (style == null && gMap == null) return@LaunchedEffect
        val line = drawingRoute(route)
        style?.let { s ->
            MapLayers.setRoute(s, line, stops, speedLimitKmh = speedLimitKmh)
            MapLayers.setVehicles(s, emptyList())
            here?.let { MapLayers.setVehicleHere(s, "", vehicleType, it.latitude, it.longitude, parked = route.isEmpty()) }
        }
        gMap?.let { g ->
            GoogleLayers.setRoute(g, line, stops, speedLimitKmh = speedLimitKmh)
            GoogleLayers.setVehicles(g, emptyList())
            here?.let { GoogleLayers.setVehicleHere(g, "", vehicleType, it.latitude, it.longitude, parked = route.isEmpty()) }
        }
        val points = (if (route.size >= 2) route else listOfNotNull(here)).map { LatLng(it.latitude, it.longitude) }
        if (points.isEmpty()) return@LaunchedEffect
        map?.let { if (style != null) MapLayers.fit(it, points, padding) }
        gMap?.let { GoogleLayers.fit(it, points, padding) }
    }
    Box(Modifier.fillMaxWidth().height(200.dp).clip(RoundedCornerShape(16.dp)).background(MaterialTheme.colorScheme.surfaceVariant)) {
        if (useGoogleMap()) {
            GoogleMapView(Modifier.fillMaxSize(), stylePicker = false, loading = loading) { g ->
                g.uiSettings.setAllGesturesEnabled(false)
                gMap = g
            }
        } else MapLibreView(Modifier.fillMaxSize(), stylePicker = false, loading = loading) { readyMap, readyStyle ->
            readyMap.uiSettings.setAllGesturesEnabled(false)
            MapLayers.addImages(context, readyStyle)
            MapLayers.addDay(readyStyle)
            MapLayers.addVehicles(readyStyle)
            map = readyMap
            style = readyStyle
        }
        val note = when {
            loading -> null
            route.isEmpty() && lastFix != null -> tr("native.day.empty", "No positions on {date}.", "date" to formatDate(day)) + " " +
                tr("native.day.lastReported", "Last reported on {time}.", "time" to com.gpstracking.core.formatDateTime(lastFix.time()))
            route.isEmpty() -> tr("native.history.noRoute", "No movement on this day")
            else -> null
        }
        note?.let {
            Text(
                it,
                style = MaterialTheme.typography.bodySmall,
                fontWeight = FontWeight.SemiBold,
                modifier = Modifier.align(Alignment.BottomCenter).padding(10.dp)
                    .background(MaterialTheme.colorScheme.surface, RoundedCornerShape(12.dp)).padding(horizontal = 10.dp, vertical = 6.dp),
            )
        }
        if (route.size >= 2) SpeedLegend(speedLimitKmh, Modifier.align(Alignment.BottomStart).padding(8.dp))
        Text(
            "${formatDate(day)} · $vehicle",
            style = MaterialTheme.typography.labelMedium,
            fontWeight = FontWeight.SemiBold,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.align(Alignment.TopStart).padding(10.dp)
                .background(MaterialTheme.colorScheme.surface, RoundedCornerShape(50)).padding(horizontal = 10.dp, vertical = 3.dp),
        )
    }
}

/**
 * Distance, running time, halts and top speed for the picked vehicle and day: added up from the
 * timeline below ([summary]); the server's report only while the day's positions are loading.
 */
@Composable
private fun DayFigures(summary: DayTimeline?, report: DeviceReport?) {
    val distance = summary?.distanceKm ?: report?.distanceKm
    val running = summary?.runningMinutes ?: report?.runningMinutes
    val halts = summary?.haltCount ?: report?.haltCount
    val top = (summary?.maxSpeedKmh ?: report?.maxSpeedKmh).shownSpeed()
    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        listOf(
            tr("report.kpi.distance", "Distance") to (distance?.let { formatDistanceKm(it) } ?: "–"),
            tr("native.history.running", "Running") to (running?.let { formatDurationMin(it) } ?: "–"),
            (if (halts == 1) tr("native.history.halt1", "Halt") else tr("report.kpi.halts", "Halts")) to (halts?.toString() ?: "–"),
            tr("native.history.top", "Top") to (top?.let { formatSpeed(it) } ?: "–"),
        ).forEach { (label, value) ->
            Column(
                Modifier.weight(1f).clip(RoundedCornerShape(12.dp)).background(MaterialTheme.colorScheme.surfaceVariant).padding(vertical = 8.dp, horizontal = 4.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(value, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.labelLarge, maxLines = 1)
                Text(label, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
            }
        }
    }
}

/** The day in order: each trip (times, km, top speed) and each halt (times, how long). */
@Composable
private fun DayTimelineCard(summary: DayTimeline?, failed: Boolean, day: LocalDate) {
    SectionCard(tr("native.history.timeline", "Day timeline")) {
        when {
            failed -> Muted(offlineMessage())
            summary == null -> SkeletonRows(2, shape = SkeletonShape.ALERT)
            else -> {
                val dayEnd = day.plusDays(1).atStartOfDay(com.gpstracking.core.IST).toInstant()
                val entries = summary.entries.map { it.toRow(dayEnd) }
                if (entries.isEmpty()) Muted(tr("native.history.noRoute", "No movement on this day"))
                entries.forEachIndexed { i, e ->
                    Row(Modifier.height(androidx.compose.foundation.layout.IntrinsicSize.Min)) {
                        Column(Modifier.width(16.dp).fillMaxHeight(), horizontalAlignment = Alignment.CenterHorizontally) {
                            Box(Modifier.size(12.dp).clip(RoundedCornerShape(50)).background(if (e.trip) MaterialTheme.colorScheme.primary else Color(0xFF4F46E5)))
                            if (i < entries.lastIndex) Box(Modifier.width(2.dp).weight(1f).background(MaterialTheme.colorScheme.outlineVariant))
                        }
                        Spacer(Modifier.width(10.dp))
                        Column(Modifier.weight(1f).padding(bottom = 10.dp)) {
                            Row {
                                Text(e.title, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
                                Text(e.time, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            if (e.detail.isNotEmpty()) Text(e.detail, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }
        }
    }
}

private class TimelineEntry2(val trip: Boolean, val title: String, val time: String, val detail: String)

private fun Instant.toMinute(): Instant = truncatedTo(java.time.temporal.ChronoUnit.MINUTES)

private fun TimelineEntry.toRow(dayEnd: Instant): TimelineEntry2 {
    val from = Instant.parse(start)
    val to = Instant.parse(end)
    // A halt to the end of a finished day ends at 11:59 pm, not the next 12:00 am.
    val shownEnd = if (to == dayEnd) to.minusSeconds(1) else to
    return if (isTrip) TimelineEntry2(
        true,
        UiText.t("native.history.trip", "Trip · {km}", "km" to formatDistanceKm(distanceKm)),
        formatClock(from) + " – " + formatClock(shownEnd),
        listOfNotNull(
            maxSpeedKmh.shownSpeed()?.let { UiText.t("native.top", "top {speed}", "speed" to formatSpeed(it)) },
            if (fromBefore) UiText.t("native.history.fromPrevDay", "continued from previous day") else null,
        ).joinToString(" · "),
    ) else TimelineEntry2(
        false,
        // Minutes between the clock times shown, so "1:38 am – 9:59 pm" reads 20h 21m.
        UiText.t("native.history.halt", "Halt · {duration}", "duration" to formatDurationMin(java.time.Duration.between(from.toMinute(), shownEnd.toMinute()).toMinutes().toDouble())),
        formatClock(from) + " – " + if (ongoing) UiText.t("native.halt.now", "now") else formatClock(shownEnd),
        if (ongoing) UiText.t("native.history.ongoing", "still parked") else "",
    )
}
