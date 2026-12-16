package com.gpstracking.nativeapp.ui

import com.gpstracking.core.todayIst
import com.gpstracking.nativeapp.data.isFor
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import com.gpstracking.core.DeviceStatus
import com.gpstracking.core.parseTime
import com.gpstracking.core.statusOf
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.ui.vm.DriverModeViewModel
import kotlinx.coroutines.delay
import java.time.Instant
import java.util.Locale

/**
 * Driver mode: one vehicle in large type for a phone mounted on the dashboard -- speed,
 * ignition, where it is and today's distance -- with the screen kept on and the vehicle
 * followed in real time. Read-only, nothing to tap while driving except Exit.
 */
@Composable
fun DriverModeScreen(app: App, deviceId: String, onExit: () -> Unit) {
    val vm: DriverModeViewModel = hiltViewModel()
    val ui by vm.state.collectAsStateWithLifecycle()
    val latest = ui.latest
    val devices = ui.devices
    val today = ui.today
    val view = LocalView.current
    DisposableEffect(view) {
        view.keepScreenOn = true
        onDispose { view.keepScreenOn = false }
    }
    // This vehicle in real time; the trip figures refresh at most once a minute.
    // Set again every few seconds: the vehicle page left behind clears the focus when it is disposed.
    // Only while the app is in front, so a backgrounded driver screen asks the server nothing
    // and its timers don't wake the phone.
    val lifecycle = androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(deviceId, lifecycle) {
        lifecycle.repeatOnLifecycle(androidx.lifecycle.Lifecycle.State.STARTED) {
            while (true) {
                vm.setFocus(deviceId)
                delay(5_000)
            }
        }
    }
    DisposableEffect(deviceId) { onDispose { vm.setFocus(null) } }
    LaunchedEffect(lifecycle) {
        lifecycle.repeatOnLifecycle(androidx.lifecycle.Lifecycle.State.STARTED) {
            while (true) {
                vm.refreshLast24h()
                delay(60_000)
            }
        }
    }
    // "Updated 12 s ago" keeps counting.
    var now by remember { mutableStateOf(Instant.now()) }
    LaunchedEffect(lifecycle) {
        lifecycle.repeatOnLifecycle(androidx.lifecycle.Lifecycle.State.STARTED) {
            while (true) {
                now = Instant.now()
                delay(1_000)
            }
        }
    }

    val fix = latest[deviceId]
    val device = devices.firstOrNull { it.deviceId == deviceId }
    val status = statusOf(device?.lastSeen, now)
    val speed = if (status == DeviceStatus.LIVE) fix?.speedKmh ?: 0 else 0
    val report = today?.takeIf { it.isFor(todayIst()) }?.devices?.firstOrNull { it.deviceId == deviceId }
    val place = placeName(app, fix?.latitude, fix?.longitude, fix?.gpsFixed)

    Column(
        Modifier.fillMaxSize().padding(20.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Text(
            device?.label ?: deviceId,
            style = MaterialTheme.typography.headlineSmall,
            fontWeight = FontWeight.SemiBold,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Text(
            "$speed",
            fontSize = 120.sp,
            fontWeight = FontWeight.Bold,
            color = if (speed > 0) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Text("km/h", style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)

        val ignition = fix?.ignition ?: device?.ignition
        Text(
            when (ignition) {
                true -> tr("native.driver.ignitionOn", "Ignition on")
                false -> tr("native.driver.ignitionOff", "Ignition off")
                null -> status.label
            },
            style = MaterialTheme.typography.titleLarge,
            color = if (ignition == true) Tones.success else MaterialTheme.colorScheme.onSurfaceVariant,
        )

        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            DriverFigure(
                tr("native.driver.today", "Today"),
                report?.let { String.format(Locale.ENGLISH, "%.1f km", it.distanceKm) } ?: "--",
                Modifier.weight(1f),
            )
            DriverFigure(
                tr("native.driver.top", "Top speed"),
                report?.maxSpeedKmh?.let { "$it km/h" } ?: "--",
                Modifier.weight(1f),
            )
        }

        place?.let {
            Text(it, style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        Muted(tr("native.driver.updated", "Updated {ago}", "ago" to agoText(parseTime(fix?.receivedAt), now)))

        OutlinedButton(onClick = onExit) { Text(tr("native.driver.exit", "Exit driver mode")) }
    }
}

@Composable
private fun DriverFigure(label: String, value: String, modifier: Modifier = Modifier) {
    Card(modifier) {
        Column(Modifier.fillMaxWidth().padding(16.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Muted(label)
            Text(value, style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
        }
    }
}
