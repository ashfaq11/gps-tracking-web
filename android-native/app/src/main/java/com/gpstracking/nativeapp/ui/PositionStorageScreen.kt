package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Card
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.gpstracking.core.DailyPositionReport
import com.gpstracking.core.Device
import com.gpstracking.core.todayIst
import com.gpstracking.nativeapp.App
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import java.text.NumberFormat
import java.util.Locale

/**
 * Daily position storage (admin), as on the web: positions actually saved per IST day,
 * fleet-wide and tracker by tracker, for the last 7, 30 or 92 days.
 */
@Composable
fun PositionStorageScreen(app: App) {
    var days by remember { mutableStateOf(7) }
    var report by remember { mutableStateOf<DailyPositionReport?>(null) }
    var names by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    suspend fun load() {
        error = null
        try {
            val until = todayIst()
            report = app.api.dailyPositions(until.minusDays(days - 1L), until)
            // Archived trackers count too, so their names come from both lists (best effort).
            if (names.isEmpty()) {
                val all: List<Device> = runCatching { app.api.devices() }.getOrDefault(emptyList()) +
                    runCatching { app.api.archivedDevices() }.getOrDefault(emptyList())
                names = all.associate { it.deviceId to it.label }
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            error = messageFor(e)
        }
    }
    LaunchedEffect(days) { report = null; load() }

    Column(Modifier.fillMaxSize()) {
        Muted(
            tr("native.storage.hint", "Positions saved per day, fleet-wide and per tracker. Dates use India Standard Time."),
            Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
        )
        Row(Modifier.padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf(7, 30, 92).forEach { d ->
                FilterChip(selected = days == d, onClick = { days = d }, label = { Text(tr("renew.window", "{days} days", "days" to d)) })
            }
        }
        error?.let { Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(16.dp)) }
        val data = report
        if (data == null) {
            if (error != null) RetryPanel { scope.launch { load() } } else SkeletonRows(5)
            return@Column
        }
        val withData = data.days.count { it.positions > 0 }
        LazyColumn(
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    StorageMetric(tr("native.storage.total", "Positions stored"), count(data.totalPositions), Modifier.weight(1f))
                    StorageMetric(tr("native.storage.trackers", "Trackers reporting"), count(data.trackers.size.toLong()), Modifier.weight(1f))
                }
            }
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    StorageMetric(tr("native.storage.days", "Days with data"), "$withData / $days", Modifier.weight(1f))
                    StorageMetric(tr("native.storage.average", "Daily average"), count(data.totalPositions / days), Modifier.weight(1f))
                }
            }
            item { DayBars(data) }
            item {
                Text(
                    tr("native.storage.byTracker", "By tracker"),
                    style = MaterialTheme.typography.titleSmall,
                    modifier = Modifier.padding(top = 6.dp),
                )
            }
            items(data.trackers.sortedByDescending { it.positions }, key = { it.deviceId }) { t ->
                Card(Modifier.fillMaxWidth()) {
                    Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(names[t.deviceId] ?: t.deviceId, fontWeight = FontWeight.SemiBold)
                            if (names[t.deviceId] != null) Muted(t.deviceId)
                        }
                        Text(count(t.positions), style = MaterialTheme.typography.titleMedium)
                    }
                }
            }
        }
    }
}

@Composable
private fun StorageMetric(label: String, value: String, modifier: Modifier = Modifier) {
    Card(modifier) {
        Column(Modifier.padding(14.dp)) {
            Muted(label)
            Text(value, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
        }
    }
}

/** One bar per day, scaled to the busiest day; scrolls sideways for long ranges. */
@Composable
private fun DayBars(data: DailyPositionReport) {
    val max = (data.days.maxOfOrNull { it.positions } ?: 0L).coerceAtLeast(1L)
    val bar = MaterialTheme.colorScheme.primary
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(14.dp)) {
            Text(tr("native.storage.daily", "Daily fleet volume"), style = MaterialTheme.typography.titleSmall)
            Row(
                Modifier.padding(top = 10.dp).height(140.dp).horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.Bottom,
            ) {
                data.days.forEach { d ->
                    Column(Modifier.fillMaxHeight().width(28.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Bottom) {
                        Box(
                            Modifier.width(18.dp)
                                .fillMaxHeight(fraction = (d.positions.toFloat() / max).coerceIn(0.02f, 0.85f))
                                .background(bar, RoundedCornerShape(topStart = 4.dp, topEnd = 4.dp)),
                        )
                        Text(d.day.takeLast(2), style = MaterialTheme.typography.labelSmall)
                    }
                }
            }
        }
    }
}

private fun count(n: Long): String = NumberFormat.getIntegerInstance(Locale.ENGLISH).format(n)
