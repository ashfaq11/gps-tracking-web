package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.gpstracking.core.DeviceStatus
import com.gpstracking.core.dayWindow
import com.gpstracking.core.formatDistanceKm
import com.gpstracking.core.todayIst
import com.gpstracking.nativeapp.App
import com.gpstracking.core.ApiException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.roundToInt

/** A status's colour on the dashboard ring and legend: the app's status colours. */
fun statusColor(status: DeviceStatus): Color = when (status) {
    DeviceStatus.LIVE -> StatusColors.live
    DeviceStatus.IDLE -> StatusColors.idle
    DeviceStatus.STALE -> StatusColors.stale
    DeviceStatus.OFFLINE -> StatusColors.offline
}

/**
 * "Fleet now": a ring with one segment per status around the vehicle count, and the four
 * statuses beside it; a tap on one opens Vehicles filtered to it.
 */
@Composable
fun FleetRing(counts: Map<DeviceStatus, Int>, updated: String, onStatus: (DeviceStatus) -> Unit) {
    val total = counts.values.sum()
    val track = MaterialTheme.colorScheme.surfaceVariant
    val vehiclesWord = tr("native.dash.vehicles", "vehicles")
    val summary = DeviceStatus.entries.joinToString(", ") { "${counts[it] ?: 0} ${statusNameText(it)}" }
    SectionCard(null) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(tr("native.dash.fleetNow", "Fleet now"), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            Muted(updated)
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(Modifier.size(120.dp).semantics { contentDescription = "$total $vehiclesWord: $summary" }, contentAlignment = Alignment.Center) {
                Canvas(Modifier.size(120.dp)) {
                    val stroke = 16.dp.toPx()
                    val inset = stroke / 2
                    val arcSize = Size(size.width - stroke, size.height - stroke)
                    drawArc(track, 0f, 360f, false, Offset(inset, inset), arcSize, style = Stroke(stroke))
                    if (total > 0) {
                        var start = -90f
                        // A small gap between segments, only when there is more than one.
                        val parts = DeviceStatus.entries.filter { (counts[it] ?: 0) > 0 }
                        val gap = if (parts.size > 1) 2f else 0f
                        parts.forEach { status ->
                            val sweep = 360f * (counts[status] ?: 0) / total
                            drawArc(statusColor(status), start + gap / 2, (sweep - gap).coerceAtLeast(0.5f), false, Offset(inset, inset), arcSize, style = Stroke(stroke))
                            start += sweep
                        }
                    }
                }
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(total.toString(), style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                    Text(vehiclesWord, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            Column(Modifier.weight(1f)) {
                DeviceStatus.entries.forEach { status ->
                    Row(
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).clickable { onStatus(status) }.padding(horizontal = 6.dp, vertical = 9.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box(Modifier.size(10.dp).clip(RoundedCornerShape(3.dp)).background(statusColor(status)))
                        Spacer(Modifier.width(8.dp))
                        Text(statusName(status), style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f), maxLines = 1)
                        Text((counts[status] ?: 0).toString(), fontWeight = FontWeight.Bold)
                        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null, modifier = Modifier.size(16.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
        Muted(tr("native.dash.tapStatus", "Tap a status to see those vehicles"))
    }
}

/** The status name outside composition (for the ring's spoken summary). */
private fun statusNameText(status: DeviceStatus): String = when (status) {
    DeviceStatus.LIVE -> UiText.t("status.live", "Online")
    DeviceStatus.IDLE -> UiText.t("status.idle", "Recently seen")
    DeviceStatus.STALE -> UiText.t("status.stale", "Not updating")
    DeviceStatus.OFFLINE -> UiText.t("status.offline", "Offline")
}

/**
 * Past days' fleet distance never changes: kept for the app's lifetime, per account, so the
 * chart costs one request (today) after the first visit.
 */
private object WeekDistanceCache {
    val days = HashMap<String, Double>()
    val weeks = HashMap<String, Double>()
}

private class WeekDistance(val days: List<Pair<LocalDate, Double>>, val previousWeekKm: Double?)

/** Fleet km per IST day for the last 7 days (today last), and the 7 days before them in total. */
private suspend fun loadWeek(app: App): WeekDistance {
    // One request for the whole chart; an older server without it (404) gets the per-day requests below.
    val user = app.session.user.value?.id ?: 0L
    val batch = try {
        app.api.dailyDistance(7)
    } catch (e: CancellationException) {
        throw e
    } catch (e: ApiException) {
        if (e.status == 404) null else throw e
    }
    if (batch != null && batch.days.size == 7) {
        val days = batch.days.map { java.time.LocalDate.parse(it.day) to it.distanceKm }
        days.forEach { (d, km) -> if (d != todayIst()) WeekDistanceCache.days["$user|$d"] = km }
        return WeekDistance(days, batch.previousKm)
    }
    return loadWeekByDay(app)
}

private suspend fun loadWeekByDay(app: App): WeekDistance = coroutineScope {
    val user = app.session.user.value?.id ?: 0L
    val today = todayIst()
    val dates = (6 downTo 0).map { today.minusDays(it.toLong()) }
    val km = dates.map { day ->
        async {
            val key = "$user|$day"
            // Today's figure is the one the Dashboard's tiles already loaded (at most 50 s old).
            val shared = if (day == today) app.fleet.todayReport()?.totals?.distanceKm else null
            shared ?: WeekDistanceCache.days[key]?.takeIf { day != today } ?: run {
                val w = dayWindow(day)
                app.api.tripReport(w.since, w.until).totals.distanceKm.also { WeekDistanceCache.days[key] = it }
            }
        }
    }
    val previous = async {
        val key = "$user|${today.minusDays(7)}"
        WeekDistanceCache.weeks[key] ?: runCatching {
            val since = dayWindow(today.minusDays(13)).since
            val until = dayWindow(today.minusDays(7)).since
            app.api.tripReport(since, until).totals.distanceKm
        }.getOrNull()?.also { WeekDistanceCache.weeks[key] = it }
    }
    WeekDistance(dates.zip(km.awaitAll()), previous.await())
}

/** "Distance, last 7 days": a bar per day, today highlighted, the week's total and change. */
@Composable
fun WeekDistanceCard(app: App) {
    var week by remember { mutableStateOf<WeekDistance?>(null) }
    var failed by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        try {
            week = loadWeek(app)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            failed = true
        }
    }
    SectionCard(null) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(tr("native.dash.week", "Distance, last 7 days"), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            Muted("km")
        }
        val data = week
        when {
            data == null && failed -> Muted(tr("native.dash.weekFailed", "Could not load the last 7 days."))
            data == null -> SkeletonRows(1)
            else -> {
                val max = data.days.maxOf { it.second }.coerceAtLeast(1.0)
                val today = todayIst()
                val dayName = DateTimeFormatter.ofPattern("EEE", Locale.ENGLISH)
                Row(Modifier.fillMaxWidth().height(150.dp), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.Bottom) {
                    data.days.forEach { (day, km) ->
                        val isToday = day == today
                        val color = if (isToday) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.primary.copy(alpha = 0.35f)
                        Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(
                                km.roundToInt().toString(),
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = if (isToday) FontWeight.Bold else FontWeight.Normal,
                                maxLines = 1,
                            )
                            Box(
                                Modifier.fillMaxWidth().height((100 * km / max).dp.coerceAtLeast(2.dp))
                                    .clip(RoundedCornerShape(topStart = 6.dp, topEnd = 6.dp, bottomStart = 2.dp, bottomEnd = 2.dp))
                                    .background(color),
                            )
                            Text(
                                if (isToday) tr("report.period.today", "Today") else dayName.format(day),
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = if (isToday) FontWeight.Bold else FontWeight.Normal,
                                maxLines = 1,
                                textAlign = TextAlign.Center,
                            )
                        }
                    }
                }
                val total = data.days.sumOf { it.second }
                val previous = data.previousWeekKm
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    WeekFigure(tr("native.dash.weekTotal", "Week total"), formatDistanceKm(total), null, Modifier.weight(1f))
                    val change = previous?.takeIf { it > 0.0 }?.let { ((total - it) / it * 100).roundToInt() }
                    WeekFigure(
                        tr("native.dash.vsLastWeek", "vs last week"),
                        change?.let { (if (it > 0) "+" else "") + "$it%" } ?: "–",
                        change?.let { if (it >= 0) Tones.success else Tones.danger },
                        Modifier.weight(1f),
                    )
                }
            }
        }
    }
}

@Composable
private fun WeekFigure(label: String, value: String, color: Color?, modifier: Modifier) {
    Column(
        modifier.clip(RoundedCornerShape(10.dp)).background(MaterialTheme.colorScheme.surfaceVariant).padding(horizontal = 10.dp, vertical = 8.dp),
    ) {
        Text(label, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, fontWeight = FontWeight.Bold, color = color ?: MaterialTheme.colorScheme.onSurface)
    }
}
