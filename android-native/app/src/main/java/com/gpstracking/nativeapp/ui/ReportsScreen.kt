package com.gpstracking.nativeapp.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Build
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.DateRange
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.Place
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.Card
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.core.Device
import com.gpstracking.core.DrivingEvent
import com.gpstracking.core.DrivingReport
import com.gpstracking.core.EngineHoursReport
import com.gpstracking.core.ReportTotals
import com.gpstracking.core.TripReport
import com.gpstracking.core.Driver
import com.gpstracking.core.DriverReport
import com.gpstracking.core.TrendReport
import com.gpstracking.core.dayWindow
import com.gpstracking.core.fleetReportText
import com.gpstracking.core.formatDate
import com.gpstracking.core.formatDateTime
import com.gpstracking.core.formatDistanceKm
import com.gpstracking.core.formatDurationMin
import com.gpstracking.core.formatSpeed
import com.gpstracking.core.parseTime
import com.gpstracking.core.todayIst
import com.gpstracking.nativeapp.App
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDate

/**
 * A report's time span: one of the fixed periods, or one picked IST day.
 * [key] changes whenever the span does, so reports reload.
 */
data class ReportSpan(val period: Period, val day: LocalDate?, val dayTo: LocalDate? = null) {
    val key: String get() = day?.let { "$it..${dayTo ?: ""}" } ?: period.name

    /** A picked day, or a picked range of days (`day` to `dayTo`), or the period. */
    fun window(): Pair<Instant, Instant> = day?.let { d ->
        val first = dayWindow(d)
        first.since to (dayTo?.let { dayWindow(it).until } ?: first.until)
    } ?: period.window()
}

@Composable
fun ReportSpan.label(): String = day?.let { d -> dayTo?.let { "${formatDate(d)} – ${formatDate(it)}" } ?: formatDate(d) } ?: tr(period.key, period.fallback)

/**
 * The period chips, then a date chip that opens a day picker -- the
 * reports' and the geofence alerts'. They wrap onto a second line rather
 * than scroll, so the date chip is never off the edge of a narrow phone.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SpanChips(
    periods: List<Period>,
    span: ReportSpan,
    onPeriod: (Period) -> Unit,
    onPickDate: () -> Unit,
    // Reports that take a range show a second chip, once a first day is picked.
    onPickEnd: (() -> Unit)? = null,
) {
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        periods.forEach { p ->
            FilterChip(selected = span.day == null && p == span.period, onClick = { onPeriod(p) }, label = { Text(tr(p.key, p.fallback)) })
        }
        FilterChip(
            selected = span.day != null,
            onClick = onPickDate,
            leadingIcon = { Icon(Icons.Default.DateRange, contentDescription = null, modifier = Modifier.size(16.dp)) },
            label = { Text(span.day?.let { formatDate(it) } ?: tr("native.report.pickDate", "Date")) },
        )
        if (onPickEnd != null && span.day != null) {
            FilterChip(
                selected = span.dayTo != null,
                onClick = onPickEnd,
                label = { Text(span.dayTo?.let { "→ " + formatDate(it) } ?: tr("native.report.pickEnd", "To (last day)")) },
            )
        }
    }
}

/** The reports a customer can open from the summary, in the order listed. */
private enum class ReportKind { TRIPS, HALTS, DRIVING, ENGINE, GEOFENCE, TREND, DRIVERS }

/**
 * Summary first: the chosen vehicle's (or fleet's) headline figures for the
 * period, then one row per report. Tapping a row opens that report full
 * screen, with a back arrow (and the system back gesture) to the summary.
 * Replaces a five-tab row that cramped and wrapped its labels on a phone.
 * Period, day and vehicle are shared, so a report opens on what the summary
 * showed.
 */
@Composable
fun ReportsScreen(app: App) {
    var openName by rememberSaveable { mutableStateOf<String?>(null) }
    val open = openName?.let { name -> ReportKind.entries.firstOrNull { it.name == name } }
    var period by rememberSaveable { mutableStateOf(Period.TODAY) }
    var day by rememberSaveable { mutableStateOf<String?>(null) }
    var dayTo by rememberSaveable { mutableStateOf<String?>(null) }
    var picking by remember { mutableStateOf(false) }
    var pickingEnd by remember { mutableStateOf(false) }
    val user by app.session.user.collectAsStateWithLifecycle()
    val isAdmin = user?.isAdmin == true
    // The geofence report only for an account an admin switched geofences on for.
    val geofences = user?.canUseGeofences == true
    LaunchedEffect(geofences) { if (!geofences && open == ReportKind.GEOFENCE) openName = null }
    // Driving and engine hours, likewise: only where an admin switched them on.
    val driving = user?.canUseDriving == true
    val engineHours = user?.canUseEngineHours == true
    val halts = user?.canUseHalts == true
    LaunchedEffect(driving, engineHours, halts) {
        if ((!driving && open == ReportKind.DRIVING) || (!engineHours && open == ReportKind.ENGINE) || (!halts && open == ReportKind.HALTS)) openName = null
    }
    BackHandler(enabled = open != null) { openName = null }
    val periods = when {
        // Halts are found from one day's positions: a day at a time for everyone.
        // Customers report a day at a time; admins also get 7 and 30 days.
        open == ReportKind.DRIVERS -> Period.entries
        !isAdmin || open == ReportKind.HALTS -> listOf(Period.TODAY, Period.YESTERDAY)
        // The driving report covers at most 8 days (the API refuses more).
        open == ReportKind.DRIVING -> Period.entries - Period.MONTH
        open == ReportKind.DRIVERS -> Period.entries
        else -> Period.entries
    }
    val shownPeriod = if (period in periods) period else periods.last()
    val span = ReportSpan(shownPeriod, day?.let(LocalDate::parse), dayTo?.let(LocalDate::parse))
    // Only these take a range of days: the longest the API answers (31 and 92 days).
    val rangeDays = when (open) { ReportKind.TRIPS, ReportKind.DRIVERS -> 31; ReportKind.ENGINE -> 92; else -> 0 }
    val today = remember { todayIst() }
    // One vehicle picker for every report. Trips and driving can also show
    // the whole fleet (null); halts are one vehicle's, the first by default.
    val devices by app.fleet.devices.collectAsStateWithLifecycle()
    var vehicle by rememberSaveable { mutableStateOf<String?>(null) }
    val picked = vehicle?.takeIf { id -> devices.any { it.deviceId == id } }
    val haltsVehicle = picked ?: devices.firstOrNull()?.deviceId
    val allVehicles = tr("native.vehicle.all", "All vehicles")
    val vehiclePicker: @Composable () -> Unit = {
        val choices = devices.map<Device, Pair<String?, String>> { it.deviceId to app.fleet.labelFor(it.deviceId) }
        if (open == ReportKind.HALTS) {
            haltsVehicle?.let { VehicleDropdown(app.fleet.labelFor(it), choices, onPick = { id -> vehicle = id }) }
        } else if (devices.size > 1) {
            VehicleDropdown(picked?.let(app.fleet::labelFor) ?: allVehicles, listOf<Pair<String?, String>>(null to allVehicles) + choices, onPick = { vehicle = it })
        }
    }
    val periodChips: @Composable () -> Unit = {
        SpanChips(
            periods,
            span,
            onPeriod = { period = it; day = null; dayTo = null },
            onPickDate = { picking = true },
            onPickEnd = if (rangeDays > 0) ({ pickingEnd = true }) else null,
        )
    }
    Column(Modifier.fillMaxSize()) {
        if (open != null) {
            Row(Modifier.fillMaxWidth().padding(start = 4.dp, end = 16.dp, top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = { openName = null }) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = tr("native.a11y.back", "Back"))
                }
                Text(open.title(), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
            }
        }
        when (open) {
            // Not scrollable: its list scrolls itself.
            ReportKind.HALTS -> Column(Modifier.fillMaxSize()) {
                Column(Modifier.padding(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 4.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    periodChips()
                    vehiclePicker()
                }
                val haltDay = span.day ?: if (shownPeriod == Period.YESTERDAY) today.minusDays(1) else today
                HaltsReportView(app, haltsVehicle, haltDay, Modifier.weight(1f))
            }
            else -> Column(
                Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                if (open != ReportKind.TREND) periodChips()
                if (open != ReportKind.TREND && open != ReportKind.DRIVERS) vehiclePicker()
                when (open) {
                    null -> ReportsSummary(app, span, picked, geofences, driving, engineHours, halts) { openName = it.name }
                    ReportKind.TRIPS -> TripReportView(app, span, picked)
                    ReportKind.ENGINE -> EngineHoursView(app, span, picked)
                    ReportKind.GEOFENCE -> GeofenceReportView(app, span, picked)
                    ReportKind.DRIVING -> DrivingView(app, span, picked)
                    ReportKind.TREND -> TrendView(app)
                    ReportKind.DRIVERS -> DriversView(app, span)
                    ReportKind.HALTS -> Unit
                }
            }
        }
    }
    if (picking) {
        DayPickerDialog(span.day ?: today, today.minusDays(90), today, onPick = { day = it.toString(); dayTo = null }) { picking = false }
    }
    val first = span.day
    if (pickingEnd && first != null) {
        val last = minOf(today, first.plusDays((rangeDays - 1).toLong()))
        DayPickerDialog(span.dayTo ?: first, first, last, onPick = { dayTo = if (it == first) null else it.toString() }) { pickingEnd = false }
    }
}

@Composable
private fun ReportKind.title(): String = when (this) {
    ReportKind.TRIPS -> tr("native.reports.trips", "Trips")
    ReportKind.HALTS -> tr("native.halts.title", "Halts")
    ReportKind.DRIVING -> tr("driving.title", "Driving")
    ReportKind.ENGINE -> tr("enghrs.title", "Engine hours")
    ReportKind.GEOFENCE -> tr("nav.geofences", "Geofences")
    ReportKind.TREND -> tr("native.trend.title", "Weekly trend")
    ReportKind.DRIVERS -> tr("native.drivers.title", "Drivers")
}

/**
 * The summary: one card of headline figures from the trip report and the
 * engine-hours report (two requests, nothing else loads until a report is
 * opened), a share button, then a row per report with its key figure.
 */
@Composable
private fun ReportsSummary(
    app: App,
    span: ReportSpan,
    deviceId: String?,
    geofences: Boolean,
    driving: Boolean,
    engineHoursOn: Boolean,
    haltsOn: Boolean,
    onOpen: (ReportKind) -> Unit,
) {
    val context = LocalContext.current
    val spanLabel = span.label()
    val (fleet, error) = rememberReport<TripReport>(span) {
        val (since, until) = span.window()
        app.api.tripReport(since, until)
    }
    // Engine time is extra: a failure here only blanks its figure.
    val (engine, _) = rememberReport<EngineHoursReport?>(span, engineHoursOn) {
        if (!engineHoursOn) return@rememberReport null
        val (since, until) = span.window()
        app.api.engineHours(since, until)
    }
    val report = fleet?.only(deviceId)
    val engineHours = engine?.devices?.filter { deviceId == null || it.deviceId == deviceId }?.sumOf { it.engineHours }
    ErrorText(error)
    SectionCard(spanLabel) {
        if (report == null) {
            if (error == null) Loading()
        } else {
            val t = report.totals
            KpiGrid(
                listOfNotNull(
                    Triple(tr("report.kpi.distance", "Distance"), formatDistanceKm(t.distanceKm), null),
                    Triple(tr("report.kpi.running", "Running time"), formatDurationMin(t.runningMinutes), null),
                    Triple(tr("report.kpi.halts", "Halts"), t.haltCount.toString(), formatDurationMin(t.haltMinutes)),
                    engineHours?.let { Triple(tr("enghrs.title", "Engine hours"), formatDurationMin(it * 60), null) },
                    t.maxSpeedKmh.shownSpeed()?.let { Triple(tr("report.kpi.topSpeed", "Top speed"), formatSpeed(it), null) },
                ),
            )
            if (report.devices.isEmpty()) {
                Muted(tr("report.empty", "No trips in this period."))
            } else {
                OutlinedButton(onClick = {
                    shareText(context, "Trip report — $spanLabel", fleetReportText(spanLabel, report, app.fleet::labelFor))
                }) {
                    Icon(Icons.Default.Share, contentDescription = null, modifier = Modifier.size(18.dp))
                    Text("  " + tr("native.report.share", "Share report"))
                }
            }
        }
    }
    Card(Modifier.fillMaxWidth()) {
        ReportLink(ReportKind.TRIPS, Icons.Default.Place, report?.totals?.let { "${formatDistanceKm(it.distanceKm)} · ${formatDurationMin(it.runningMinutes)}" }, onOpen)
        if (haltsOn) {
            HorizontalDivider()
            ReportLink(ReportKind.HALTS, Icons.Default.LocationOn, report?.totals?.let { tr("native.reports.haltsCount", "{count} halts", "count" to it.haltCount) }, onOpen)
        }
        HorizontalDivider()
        if (driving) {
            HorizontalDivider()
            ReportLink(ReportKind.DRIVING, Icons.Default.Star, tr("native.reports.drivingHint", "Score, overspeed, sudden stops"), onOpen)
        }
        if (engineHoursOn) {
            HorizontalDivider()
            ReportLink(ReportKind.ENGINE, Icons.Default.Build, engineHours?.let { formatDurationMin(it * 60) }, onOpen)
        }
        HorizontalDivider()
        ReportLink(ReportKind.TREND, Icons.Default.DateRange, tr("native.trend.hint", "Distance, halts and score, week by week"), onOpen)
        HorizontalDivider()
        ReportLink(ReportKind.DRIVERS, Icons.Default.Person, tr("native.drivers.hint", "Who drove what, and how far"), onOpen)
        if (geofences) {
            HorizontalDivider()
            ReportLink(ReportKind.GEOFENCE, Icons.Default.Warning, tr("native.reports.geofenceHint", "Entries and exits"), onOpen)
        }
    }
}

/** One tappable row: icon, report name, its key figure, and an arrow. */
@Composable
private fun ReportLink(kind: ReportKind, icon: ImageVector, detail: String?, onOpen: (ReportKind) -> Unit) {
    Row(
        Modifier.fillMaxWidth().clickable { onOpen(kind) }.padding(horizontal = 16.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
        Column(Modifier.weight(1f).padding(start = 16.dp)) {
            Text(kind.title(), style = MaterialTheme.typography.titleMedium)
            if (detail != null) Muted(detail)
        }
        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** Loads `load` for each span; null while loading, error text on failure. */
@Composable
internal fun <T> rememberReport(span: ReportSpan, vararg keys: Any, load: suspend () -> T): Pair<T?, String?> {
    var data by remember { mutableStateOf<T?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(span.key, *keys) {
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
private fun TripReportView(app: App, span: ReportSpan, deviceId: String?) {
    val context = LocalContext.current
    val spanLabel = span.label()
    val (fleet, error) = rememberReport<TripReport>(span) {
        val (since, until) = span.window()
        app.api.tripReport(since, until)
    }
    ExportCsvButton(app, "report", span)
    ErrorText(error)
    if (fleet == null) {
        if (error == null) Loading()
        return
    }
    val report = fleet.only(deviceId)
    val t = report.totals
    SectionCard(null) {
        KpiGrid(
            listOfNotNull(
                Triple(tr("report.kpi.distance", "Distance"), formatDistanceKm(t.distanceKm), tr("report.vehicles", "{count} vehicle(s)", "count" to t.devices)),
                Triple(tr("report.kpi.running", "Running time"), formatDurationMin(t.runningMinutes), tr("report.kpi.runningHint", "time spent moving")),
                Triple(tr("report.kpi.halts", "Halts"), t.haltCount.toString(), tr("report.kpi.haltsHint", "stops of {minutes} min or more", "minutes" to 10)),
                Triple(tr("report.kpi.halted", "Halted time"), formatDurationMin(t.haltMinutes), tr("report.kpi.haltedHint", "incl. silent parked time")),
                Triple(tr("report.kpi.shortStops", "Short stops"), formatDurationMin(t.shortStopMinutes), tr("report.kpi.shortStopsHint", "stops under {minutes} min", "minutes" to 10)),
                Triple(tr("report.kpi.noData", "No data"), formatDurationMin(t.noDataMinutes), tr("report.kpi.noDataHint", "tracker silent or offline")),
                t.maxSpeedKmh.shownSpeed()?.let { Triple(tr("report.kpi.topSpeed", "Top speed"), formatSpeed(it), tr("report.kpi.topSpeedHint", "fastest reading")) },
            ),
        )
    }
    if (report.devices.isEmpty()) {
        Muted(tr("report.empty", "No trips in this period."))
        return
    }
    OutlinedButton(onClick = {
        shareText(context, "Trip report — $spanLabel", fleetReportText(spanLabel, report, app.fleet::labelFor))
    }) {
        Icon(Icons.Default.Share, contentDescription = null, modifier = Modifier.size(18.dp))
        Text("  " + tr("native.report.share", "Share report"))
    }
    report.devices.forEach { d ->
        SectionCard(app.fleet.labelFor(d.deviceId)) {
            KpiGrid(
                listOfNotNull(
                    Triple(tr("report.col.distance", "Distance"), formatDistanceKm(d.distanceKm), null),
                    Triple(tr("report.col.running", "Running"), formatDurationMin(d.runningMinutes), null),
                    Triple(tr("report.col.halts", "Halts"), "${d.haltCount} · ${formatDurationMin(d.haltMinutes)}", null),
                    d.maxSpeedKmh.shownSpeed()?.let { Triple(tr("report.col.topSpeed", "Top speed"), formatSpeed(it), null) },
                ),
            )
        }
    }
}

/** Ignition-on time per vehicle, from the ignition log: a vehicle that never moves still counts. */
@Composable
private fun EngineHoursView(app: App, span: ReportSpan, deviceId: String?) {
    val (report, error) = rememberReport<EngineHoursReport>(span) {
        val (since, until) = span.window()
        app.api.engineHours(since, until)
    }
    ExportCsvButton(app, "engine-hours", span)
    ErrorText(error)
    if (report == null) {
        if (error == null) Loading()
        return
    }
    val shown = report.devices.filter { deviceId == null || it.deviceId == deviceId }
    if (shown.isEmpty()) {
        Muted(tr("enghrs.empty", "No engine time recorded in this period."))
        return
    }
    SectionCard(null) {
        KpiGrid(
            listOf(
                Triple(
                    tr("enghrs.total", "Total engine time"),
                    formatDurationMin(shown.sumOf { it.engineHours } * 60),
                    tr("enghrs.hint", "Ignition on, even when the vehicle did not move."),
                ),
            ),
        )
    }
    shown.forEach { d ->
        SectionCard(app.fleet.labelFor(d.deviceId)) {
            KpiGrid(
                listOf(
                    Triple(tr("enghrs.title", "Engine hours"), formatDurationMin(d.engineHours * 60), null),
                    Triple(tr("enghrs.sessions", "Sessions"), d.sessions.toString(), null),
                    Triple(tr("enghrs.longest", "Longest"), formatDurationMin(d.longestSessionHours * 60), null),
                ),
            )
            if (d.days.size > 1) {
                d.days.forEach { day ->
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Muted(day.day)
                        Text(formatDurationMin(day.hours * 60), style = MaterialTheme.typography.bodyMedium)
                    }
                }
            }
        }
    }
}

@Composable
private fun DrivingView(app: App, span: ReportSpan, deviceId: String?) {
    var limit by rememberSaveable { mutableIntStateOf(app.alerts.speedLimitKmh.value.coerceIn(5, 200)) }
    // An overspeed opened on the map, and a share that could not be made.
    var opened by remember { mutableStateOf<Pair<String, DrivingEvent>?>(null) }
    var shareError by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val context0 = LocalContext.current
    val prefs = remember { context0.getSharedPreferences("reports", android.content.Context.MODE_PRIVATE) }
    // What an hour of idling costs, in rupees (0 = not shown); remembered on this phone.
    var idleRate by rememberSaveable { mutableStateOf(prefs.getFloat("idle_rate", 0f).takeIf { it > 0f }?.let { it.toInt().toString() } ?: "") }
    val rate = idleRate.toDoubleOrNull()?.coerceIn(0.0, 100000.0) ?: 0.0
    val (report, error) = rememberReport<DrivingReport>(span, limit, rate) {
        val (since, until) = span.window()
        app.api.drivingReport(since, until, limit, rate)
    }
    OutlinedTextField(
        value = idleRate,
        onValueChange = { v ->
            idleRate = v.filter { it.isDigit() }.take(6)
            prefs.edit().putFloat("idle_rate", idleRate.toFloatOrNull() ?: 0f).apply()
        },
        label = { Text(tr("driving.idleRate", "Idle cost (₹/hour)")) },
        singleLine = true,
        keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = androidx.compose.ui.text.input.KeyboardType.Number),
        modifier = Modifier.fillMaxWidth(),
    )
    ExportCsvButton(app, "driving", span, buildMap { put("speed_limit_kmh", limit.toString()); if (rate > 0) put("idle_cost_per_hour", rate.toString()) })
    SpeedLimitPicker(limit, app.session.user.collectAsStateWithLifecycle().value?.isAdmin == true, 5..200) { limit = it }
    ErrorText(error)
    if (report == null) {
        if (error == null) Loading()
        return
    }
    val shown = report.devices.filter { deviceId == null || it.deviceId == deviceId }
    if (shown.isEmpty()) {
        Muted(tr("driving.empty", "No vehicles drove in this period."))
        return
    }
    ErrorText(shareError)
    opened?.let { (id, event) -> OverspeedDialog(app, id, event, report.speedLimitKmh) { opened = null } }
    shown.sortedBy { it.score ?: 101 }.forEach { d ->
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
            // Every figure, zero or not, in the web report's order.
            KpiGrid(
                listOfNotNull(
                    Triple(tr("report.kpi.running", "Running time"), formatDurationMin(d.drivingMinutes), null),
                    d.maxSpeedKmh.shownSpeed()?.let { top ->
                        Triple(
                            tr("report.kpi.topSpeed", "Top speed"),
                            formatSpeed(top),
                            top.takeIf { it > report.speedLimitKmh }
                                ?.let { tr("native.overLimit", "over the {limit} km/h limit", "limit" to report.speedLimitKmh) },
                        )
                    },
                    Triple(tr("driving.overspeed", "Overspeed"), formatDurationMin(d.overspeedMinutes), null),
                    Triple(tr("driving.suddenStops", "Sudden stops"), d.suddenStops.toString(), null),
                    Triple(tr("driving.suddenStarts", "Sudden starts"), d.suddenStarts.toString(), null),
                    Triple(tr("driving.night", "Night driving"), formatDurationMin(d.nightMinutes), null),
                    Triple(tr("driving.idle", "Idling"), d.idleMinutes?.let { formatDurationMin(it) } ?: "--", null),
                    d.idleCost?.let { Triple(tr("driving.idleCost", "Idle cost"), "₹" + Math.round(it), null) },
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
                val line = "${parseTime(e.at)?.let { formatDateTime(it) } ?: ""} · $text"
                if (e.kind == "overspeed") {
                    // Where it happened, on a map, and shareable -- as a halt is.
                    Row(Modifier.fillMaxWidth().clickable { opened = d.deviceId to e }, verticalAlignment = Alignment.CenterVertically) {
                        Muted(line, Modifier.weight(1f))
                        IconButton(onClick = { opened = d.deviceId to e }) {
                            Icon(Icons.Default.LocationOn, contentDescription = tr("native.overspeed.map", "Show on map"))
                        }
                        IconButton(onClick = { scope.launch { shareOverspeed(context, app, d.deviceId, e) { shareError = it } } }) {
                            Icon(Icons.Default.Share, contentDescription = tr("native.overspeed.share", "Share overspeed"))
                        }
                    }
                } else {
                    Muted(line)
                }
            }
        }
    }
}

/** The report for one vehicle -- its row, and totals of just that row -- or the whole fleet's for null. */
private fun TripReport.only(deviceId: String?): TripReport {
    if (deviceId == null) return this
    val rows = devices.filter { it.deviceId == deviceId }
    return copy(
        devices = rows,
        totals = ReportTotals(
            devices = rows.size,
            distanceKm = rows.sumOf { it.distanceKm },
            maxSpeedKmh = rows.mapNotNull { it.maxSpeedKmh }.maxOrNull(),
            runningMinutes = rows.sumOf { it.runningMinutes },
            haltCount = rows.sumOf { it.haltCount },
            haltMinutes = rows.sumOf { it.haltMinutes },
            shortStopMinutes = rows.sumOf { it.shortStopMinutes },
            noDataMinutes = rows.sumOf { it.noDataMinutes },
        ),
    )
}

/** "Export CSV" and "Export PDF" for a report: the API's file for the span on screen, handed to the share sheet. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun ExportCsvButton(app: App, kind: String, span: ReportSpan, extra: Map<String, String> = emptyMap()) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf<String?>(null) }
    val title = when (kind) {
        "driving" -> tr("driving.title", "Driving")
        "engine-hours" -> tr("enghrs.title", "Engine hours")
        else -> tr("native.reports.trips", "Trips")
    }
    val spanLabel = span.label()
    fun export(pdf: Boolean) {
        busy = true
        failed = null
        scope.launch {
            try {
                val (since, until) = span.window()
                val bytes = app.api.csv(kind, since, until, extra)
                val name = "${kind}_${span.key.replace("..", "_").replace(" ", "")}"
                if (pdf) {
                    val rows = csvRows(bytes)
                    // The IMEI in the first column becomes the vehicle's name, as on screen.
                    val body = rows.drop(1).map { r -> listOf(r.firstOrNull()?.let(app.fleet::labelFor) ?: "") + r.drop(1) }
                    shareFile(context, "$name.pdf", "application/pdf", buildPdf(title, spanLabel, rows.firstOrNull().orEmpty(), body))
                } else {
                    shareFile(context, "$name.csv", "text/csv", bytes)
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                failed = messageFor(e)
            } finally {
                busy = false
            }
        }
    }
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        OutlinedButton(enabled = !busy, onClick = { export(false) }) {
            Icon(Icons.Default.Share, contentDescription = null, modifier = Modifier.size(18.dp))
            Text("  " + tr("report.exportCsv", "Export CSV"))
        }
        OutlinedButton(enabled = !busy, onClick = { export(true) }) {
            Icon(Icons.Default.Share, contentDescription = null, modifier = Modifier.size(18.dp))
            Text("  " + tr("report.exportPdf", "Export PDF"))
        }
    }
    ErrorText(failed)
}

/** Week by week: distance, halts and the mean driving score, with the distance as a bar. */
@Composable
private fun TrendView(app: App) {
    val (report, error) = rememberReport<TrendReport>(ReportSpan(Period.TODAY, null)) { app.api.trend(8) }
    ErrorText(error)
    if (report == null) {
        if (error == null) Loading()
        return
    }
    val max = report.weeks.maxOfOrNull { it.distanceKm }?.takeIf { it > 0 } ?: 1.0
    SectionCard(tr("native.trend.title", "Weekly trend")) {
        report.weeks.reversed().forEach { w ->
            Column(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    val label = java.time.LocalDate.parse(w.weekStart).let { formatDate(it) }
                    Text(label + if (w.partial) " · " + tr("native.trend.thisWeek", "this week") else "", Modifier.weight(1f), fontWeight = FontWeight.SemiBold)
                    Text(formatDistanceKm(w.distanceKm))
                }
                androidx.compose.material3.LinearProgressIndicator(progress = { (w.distanceKm / max).toFloat() }, modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp))
                Muted(
                    tr("native.trend.line", "{halts} halts · {vehicles} vehicles", "halts" to w.haltCount, "vehicles" to w.vehicles) +
                        (w.avgScore?.let { " · " + tr("native.report.score", "Driving score") + " $it" } ?: ""),
                )
            }
        }
    }
}

/** The drivers: a report per driver for the span, then who the account's drivers are and which vehicle each has. */
@Composable
private fun DriversView(app: App, span: ReportSpan) {
    val scope = rememberCoroutineScope()
    var reload by remember { mutableIntStateOf(0) }
    var actionError by remember { mutableStateOf<String?>(null) }
    val (report, error) = rememberReport<DriverReport>(span, reload) {
        val (since, until) = span.window()
        app.api.driverReport(since, until)
    }
    val (drivers, driversError) = rememberReport<List<Driver>>(span, reload) { app.api.drivers() }
    val devices by app.fleet.devices.collectAsStateWithLifecycle()
    ErrorText(error ?: driversError ?: actionError)
    fun act(block: suspend () -> Unit) {
        scope.launch {
            try {
                block()
                actionError = null
                reload++
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                actionError = messageFor(e)
            }
        }
    }
    if (report != null) {
        if (report.drivers.isEmpty()) Muted(tr("native.drivers.noneDriving", "No driver had a vehicle in this period."))
        report.drivers.forEach { r ->
            SectionCard(r.name) {
                KpiGrid(
                    listOfNotNull(
                        Triple(tr("report.kpi.distance", "Distance"), formatDistanceKm(r.distanceKm), null),
                        Triple(tr("report.kpi.running", "Running time"), formatDurationMin(r.runningMinutes), null),
                        r.maxSpeedKmh.shownSpeed()?.let { Triple(tr("report.kpi.topSpeed", "Top speed"), formatSpeed(it), null) },
                        Triple(tr("report.kpi.halts", "Halts"), r.haltCount.toString(), null),
                        r.overspeedMinutes?.let { Triple(tr("driving.overspeed", "Overspeed"), formatDurationMin(it), null) },
                        r.suddenEvents?.let { Triple(tr("native.drivers.sudden", "Sudden stops/starts"), it.toString(), null) },
                    ),
                )
                r.vehicles.forEach { v -> Muted("${app.fleet.labelFor(v.deviceId)} · ${formatDistanceKm(v.distanceKm)} · ${formatDurationMin(v.minutes)}") }
            }
        }
    } else if (error == null) {
        Loading()
    }
    SectionCard(tr("native.drivers.manage", "Manage drivers")) {
        var name by rememberSaveable { mutableStateOf("") }
        var phone by rememberSaveable { mutableStateOf("") }
        OutlinedTextField(value = name, onValueChange = { name = it.take(120) }, label = { Text(tr("native.drivers.name", "Driver name")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(value = phone, onValueChange = { phone = it.take(32) }, label = { Text(tr("native.drivers.phone", "Phone (optional)")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
        OutlinedButton(enabled = name.isNotBlank(), onClick = { val n = name; val p = phone; name = ""; phone = ""; act { app.api.createDriver(n, p) } }) {
            Text(tr("native.drivers.add", "Add driver"))
        }
        drivers?.forEach { d ->
            HorizontalDivider()
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(d.name, fontWeight = FontWeight.SemiBold)
                    Muted(d.devices.takeIf { it.isNotEmpty() }?.joinToString { app.fleet.labelFor(it) } ?: tr("native.drivers.noVehicle", "No vehicle"))
                }
                IconButton(onClick = { act { app.api.deleteDriver(d.id) } }) {
                    Icon(Icons.Default.Delete, contentDescription = tr("native.drivers.remove", "Remove driver"))
                }
            }
            // Give a vehicle to this driver from now on (it leaves whoever had it).
            VehicleDropdown(
                tr("native.drivers.give", "Give a vehicle…"),
                devices.map<Device, Pair<String?, String>> { it.deviceId to app.fleet.labelFor(it.deviceId) },
                onPick = { id -> if (id != null) act { app.api.assignDriver(d.id, id) } },
            )
            d.devices.forEach { id ->
                TextButtonLine(tr("native.drivers.free", "Free {vehicle}", "vehicle" to app.fleet.labelFor(id))) { act { app.api.freeVehicle(id) } }
            }
        }
    }
}

@Composable
private fun TextButtonLine(text: String, onClick: () -> Unit) {
    androidx.compose.material3.TextButton(onClick = onClick) { Text(text) }
}
