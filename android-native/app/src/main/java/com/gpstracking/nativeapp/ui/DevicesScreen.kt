package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.core.Device
import com.gpstracking.core.DeviceProfileUpdate
import com.gpstracking.core.VEHICLE_ICONS
import com.gpstracking.core.vehicleGlyph
import com.gpstracking.nativeapp.App
import kotlinx.coroutines.launch

/**
 * Every vehicle on the account in one place: rename it, pick its map icon,
 * see its subscription, open its full details -- and add another tracker.
 */
@Composable
fun DevicesScreen(app: App, onOpen: (String) -> Unit, onAddVehicle: () -> Unit) {
    val devices by app.fleet.devices.collectAsStateWithLifecycle()
    val loadedAt by app.fleet.loadedAt.collectAsStateWithLifecycle()
    val loading by app.fleet.loading.collectAsStateWithLifecycle()
    LaunchedEffect(Unit) { if (app.fleet.loadedAt.value == null) app.fleet.refresh() }
    var details by remember { mutableStateOf<String?>(null) }
    // Each vehicle's overspeed limit, the server's: the same one the web shows.
    var limits by remember { mutableStateOf<Map<String, Int>>(emptyMap()) }
    LaunchedEffect(Unit) {
        limits = runCatching { app.api.speedLimits().associate { it.deviceId to it.limitKmh } }.getOrDefault(emptyMap())
    }
    details?.let { id -> VehicleDetailsSheet(app, id) { details = null } }

    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Muted(tr("native.devices.hint", "Name each vehicle and choose how it looks on the map."), Modifier.weight(1f))
                TextButton(onClick = onAddVehicle) { Text(tr("native.devices.add", "+ Add vehicle")) }
            }
        }
        if (devices.isEmpty()) {
            item {
                if (loadedAt == null || loading) SkeletonRows(3, shape = SkeletonShape.VEHICLE) else Muted(tr("dash.empty.title", "No devices yet"))
            }
        }
        items(devices, key = { it.deviceId }) { device ->
            DeviceEditor(
                app,
                device,
                limit = limits[device.deviceId] ?: 80,
                onLimit = { limits = limits + (device.deviceId to it) },
                onOpen = { onOpen(device.deviceId) },
                onDetails = { details = device.deviceId },
            )
        }
    }
}

@Composable
private fun DeviceEditor(app: App, device: Device, limit: Int, onLimit: (Int) -> Unit, onOpen: () -> Unit, onDetails: () -> Unit) {
    val scope = rememberCoroutineScope()
    var name by remember(device.name) { mutableStateOf(device.name.orEmpty()) }
    var icon by remember(device.icon) { mutableStateOf(device.icon ?: "car") }
    var message by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }
    val changed = name.trim() != device.name.orEmpty() || icon != (device.icon ?: "car")
    val saved = tr("settings.markers.saved", "Saved")

    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(vehicleGlyph(icon) + "  ", style = MaterialTheme.typography.titleLarge)
                Column(Modifier.weight(1f)) {
                    Text(device.label, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                    Text(device.deviceId, fontFamily = FontFamily.Monospace, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            Text(
                expiryText(device.subscriptionEndDate),
                style = MaterialTheme.typography.bodySmall,
                color = expiryColor(daysUntil(device.subscriptionEndDate)),
                fontWeight = FontWeight.Medium,
            )
            OutlinedTextField(
                value = name,
                onValueChange = { name = it.take(64) },
                label = { Text(tr("settings.vehicle.nameHint", "Vehicle number or name")) },
                singleLine = true,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                modifier = Modifier.fillMaxWidth(),
            )
            LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                items(VEHICLE_ICONS) { i ->
                    FilterChip(
                        selected = icon == i,
                        onClick = { icon = i },
                        label = { Text("${vehicleGlyph(i)} ${tr("marker.icon.$i", i.replaceFirstChar(Char::uppercase))}") },
                    )
                }
            }
            // The speed above which this vehicle raises an overspeed alert; saved at once.
            Text(tr("speedLimit.label", "Speed limit (km/h)"), style = MaterialTheme.typography.labelLarge)
            LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                items((listOf(40, 60, 80, 100, 120) + limit).distinct().sorted()) { l ->
                    FilterChip(
                        selected = limit == l,
                        onClick = {
                            scope.launch {
                                message = try {
                                    app.api.setSpeedLimit(device.deviceId, l)
                                    onLimit(l)
                                    saved
                                } catch (e: Exception) {
                                    messageFor(e)
                                }
                            }
                        },
                        label = { Text("$l") },
                    )
                }
            }
            message?.let { Muted(it) }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                Button(
                    enabled = changed && !saving,
                    onClick = {
                        scope.launch {
                            saving = true
                            message = try {
                                // An empty name goes back to showing the IMEI.
                                app.api.updateDevice(device.deviceId, DeviceProfileUpdate(name = name.trim(), icon = icon))
                                app.fleet.refresh()
                                saved
                            } catch (e: Exception) {
                                messageFor(e)
                            }
                            saving = false
                        }
                    },
                ) { Text(tr("geofence.save", "Save")) }
                OutlinedButton(onClick = onDetails) { Text(tr("native.devices.details", "Details")) }
                TextButton(onClick = onOpen) { Text(tr("nav.history", "History")) }
            }
        }
    }
}
