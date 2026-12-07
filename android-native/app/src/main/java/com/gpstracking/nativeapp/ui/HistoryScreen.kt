package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.DateRange
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.core.Device
import com.gpstracking.core.formatDate
import com.gpstracking.core.todayIst
import com.gpstracking.nativeapp.App
import java.time.LocalDate

/**
 * History: pick a vehicle and a day (up to 90 days back), then open that day's route, stops and
 * replay on the vehicle's page. Nothing is fetched here: the vehicle page loads the day when it opens.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun HistoryScreen(app: App, onOpen: (deviceId: String, day: LocalDate) -> Unit) {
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

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Text(tr("history.subtitle", "Pick a day and a vehicle to replay its route."), color = MaterialTheme.colorScheme.onSurfaceVariant)
        if (devices.isEmpty()) {
            Muted(tr("dash.empty.title", "No devices yet"))
            return@Column
        }
        VehicleDropdown(
            chosen?.let(app.fleet::labelFor) ?: "",
            devices.map<Device, Pair<String?, String>> { it.deviceId to app.fleet.labelFor(it.deviceId) },
            onPick = { vehicle = it; saved.edit().putString("vehicle", it).apply() },
        )
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            FilterChip(selected = day == today, onClick = { dayText = today.toString() }, label = { Text(tr("report.period.today", "Today")) })
            FilterChip(selected = day == today.minusDays(1), onClick = { dayText = today.minusDays(1).toString() }, label = { Text(tr("report.period.yesterday", "Yesterday")) })
            FilterChip(
                selected = day != today && day != today.minusDays(1),
                onClick = { picking = true },
                leadingIcon = { Icon(Icons.Default.DateRange, contentDescription = null, modifier = Modifier.size(16.dp)) },
                label = { Text(if (day != today && day != today.minusDays(1)) formatDate(day) else tr("native.report.pickDate", "Date")) },
            )
        }
        Button(onClick = { chosen?.let { onOpen(it, day) } }, enabled = chosen != null, modifier = Modifier.fillMaxWidth()) {
            Text(tr("history.replay", "Replay"))
        }
    }
    if (picking) {
        DayPickerDialog(day, today.minusDays(90), today, onPick = { dayText = it.toString() }) { picking = false }
    }
}
