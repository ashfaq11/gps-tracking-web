package com.gpstracking.nativeapp.ui

import android.graphics.PointF
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SmallFloatingActionButton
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.core.formatDistanceKm
import com.gpstracking.core.formatSpeed
import com.gpstracking.core.parseTime
import com.gpstracking.core.relativeTime
import com.gpstracking.core.statusOf
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.ui.map.MapLayers
import com.gpstracking.nativeapp.ui.map.MapLibreView
import org.maplibre.android.camera.CameraUpdateFactory
import org.maplibre.android.geometry.LatLng
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.maps.Style

/** Every vehicle on one map, updating live; tap one for its card. */
@Composable
fun LiveMapScreen(app: App, onOpen: (String) -> Unit) {
    val context = LocalContext.current
    val padding = with(LocalDensity.current) { 64.dp.roundToPx() }
    val devices by app.fleet.devices.collectAsStateWithLifecycle()
    val latest by app.fleet.latest.collectAsStateWithLifecycle()
    val last24h by app.fleet.last24h.collectAsStateWithLifecycle()
    var map by remember { mutableStateOf<MapLibreMap?>(null) }
    var style by remember { mutableStateOf<Style?>(null) }
    var selectedId by rememberSaveable { mutableStateOf<String?>(null) }
    var framed by remember { mutableStateOf(false) }
    // Focus: the camera on one vehicle, following it as it moves until the
    // map is dragged.
    var following by remember { mutableStateOf<String?>(null) }
    // Where the followed vehicle was when the camera last went to it, so the
    // camera moves only when the vehicle does.
    val followedAt = remember { arrayOfNulls<LatLng>(1) }

    LaunchedEffect(Unit) { if (app.fleet.loadedAt.value == null) app.fleet.refresh() }
    // A tapped vehicle's card shows its last 24 hours; make sure they are recent.
    LaunchedEffect(selectedId) { if (selectedId != null) app.fleet.refreshLast24h() }

    val markers = devices.mapNotNull { device ->
        val fix = latest[device.deviceId] ?: return@mapNotNull null
        MapLayers.VehicleMarker(
            id = device.deviceId,
            label = device.label,
            lat = fix.latitude,
            lng = fix.longitude,
            bearing = fix.courseDeg?.toDouble(),
            moving = (fix.speedKmh ?: 0) > 0,
            status = statusOf(device.lastSeen),
            vehicleType = device.icon ?: "car",
        )
    }

    LaunchedEffect(style, markers) {
        val s = style ?: return@LaunchedEffect
        MapLayers.setVehicles(s, markers)
        val m = map
        if (!framed && m != null && markers.isNotEmpty()) {
            MapLayers.fit(m, markers.map { LatLng(it.lat, it.lng) }, padding)
            framed = true
        }
        val f = markers.firstOrNull { it.id == following }
        val here = f?.let { LatLng(it.lat, it.lng) }
        if (m != null && here != null && here != followedAt[0]) {
            followedAt[0] = here
            m.animateCamera(CameraUpdateFactory.newLatLng(here), 500)
        }
    }

    fun focus(id: String) {
        val m = map ?: return
        val f = markers.firstOrNull { it.id == id } ?: return
        following = id
        followedAt[0] = LatLng(f.lat, f.lng)
        m.animateCamera(CameraUpdateFactory.newLatLngZoom(LatLng(f.lat, f.lng), maxOf(m.cameraPosition.zoom, 16.0)), 600)
    }

    Box(Modifier.fillMaxSize()) {
        MapLibreView(Modifier.fillMaxSize()) { readyMap, readyStyle ->
            MapLayers.addImages(context, readyStyle)
            MapLayers.addVehicles(readyStyle)
            // Dragging the map ends following a vehicle.
            readyMap.addOnCameraMoveStartedListener { reason ->
                if (reason == MapLibreMap.OnCameraMoveStartedListener.REASON_API_GESTURE) following = null
            }
            readyMap.addOnMapClickListener { point ->
                val screen: PointF = readyMap.projection.toScreenLocation(point)
                val hit = readyMap.queryRenderedFeatures(screen, MapLayers.VEHICLES).firstOrNull()
                selectedId = hit?.getStringProperty("id")
                hit != null
            }
            map = readyMap
            style = readyStyle
        }

        Column(Modifier.align(Alignment.TopEnd).padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            SmallFloatingActionButton(
                onClick = {
                    following = null
                    map?.let { MapLayers.fit(it, markers.map { m -> LatLng(m.lat, m.lng) }, padding, animate = true) }
                },
            ) { Icon(Icons.Default.LocationOn, contentDescription = "Show all vehicles") }
            // Focus on the tapped vehicle (or the only one), and follow it.
            val target = selectedId ?: markers.singleOrNull()?.id
            if (target != null) {
                SmallFloatingActionButton(
                    onClick = { focus(target) },
                    containerColor = if (following == target) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.primaryContainer,
                    contentColor = if (following == target) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onPrimaryContainer,
                ) { Icon(FocusIcon, contentDescription = tr("native.map.focus", "Focus on vehicle")) }
            }
        }

        val selected = devices.firstOrNull { it.deviceId == selectedId }
        if (selected != null) {
            val fix = latest[selected.deviceId]
            Card(
                Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(12.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface.copy(alpha = 0.92f)),
            ) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        StatusDot(statusOf(selected.lastSeen))
                        Spacer(Modifier.width(8.dp))
                        Text(selected.label, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                        IconButton(onClick = { focus(selected.deviceId) }) {
                            Icon(FocusIcon, contentDescription = tr("native.map.focus", "Focus on vehicle"), tint = MaterialTheme.colorScheme.primary)
                        }
                        TextButton(onClick = { selectedId = null; following = null }) { Text("✕") }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(relativeTime(parseTime(selected.lastSeen)))
                        Text(formatSpeed(fix?.speedKmh))
                        IgnitionPill(selected.ignition)
                    }
                    last24h?.devices?.firstOrNull { it.deviceId == selected.deviceId }?.let { d ->
                        Text(
                            listOfNotNull(
                                d.maxSpeedKmh.shownSpeed()?.let { "${tr("popup.topSpeed", "Top speed (24h)")}: ${formatSpeed(it)}" },
                                "${tr("popup.distance", "Distance (24h)")}: ${formatDistanceKm(d.distanceKm)}",
                            ).joinToString(" · "),
                            style = MaterialTheme.typography.bodyMedium,
                        )
                    }
                    Button(onClick = { onOpen(selected.deviceId) }) { Text(tr("nav.history", "History")) }
                }
            }
        }
    }
}
