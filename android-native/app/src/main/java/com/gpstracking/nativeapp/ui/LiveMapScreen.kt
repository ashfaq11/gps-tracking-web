package com.gpstracking.nativeapp.ui

import android.graphics.PointF
import androidx.compose.foundation.background
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.core.Fix
import com.gpstracking.core.byFixTime
import com.gpstracking.core.cleanRoute
import com.gpstracking.core.formatDistanceKm
import com.gpstracking.core.formatSpeed
import com.gpstracking.core.parseTime
import com.gpstracking.core.statusOf
import com.gpstracking.core.time
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.withContext
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.ui.map.MapLayers
import com.gpstracking.nativeapp.ui.map.VehiclePulse
import com.gpstracking.nativeapp.ui.map.MapLibreView
import org.maplibre.android.camera.CameraUpdateFactory
import org.maplibre.android.geometry.LatLng
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.maps.Style

/**
 * Every vehicle on one map, framed to show all their current positions and
 * updating live; tap one for its card. The tapped
 * vehicle (or the only one) gets its live trail -- from where it was when
 * watching began, a line to each position as it arrives, with the history
 * page's direction arrows (the day's whole route is the History tab's) --
 * and once tapped the camera follows it.
 */
@Composable
fun LiveMapScreen(app: App, onOpen: (String) -> Unit) {
    val context = LocalContext.current
    val padding = with(LocalDensity.current) { 64.dp.roundToPx() }
    val devices by app.fleet.devices.collectAsStateWithLifecycle()
    val latest by app.fleet.latest.collectAsStateWithLifecycle()
    val saving by app.saver.active.collectAsStateWithLifecycle()
    val last24h by app.fleet.last24h.collectAsStateWithLifecycle()
    val loadedAt by app.fleet.loadedAt.collectAsStateWithLifecycle()
    val fleetLoading by app.fleet.loading.collectAsStateWithLifecycle()
    var map by remember { mutableStateOf<MapLibreMap?>(null) }
    var style by remember { mutableStateOf<Style?>(null) }
    // Not saved: coming back to the map shows every vehicle again.
    var selectedId by remember { mutableStateOf<String?>(null) }
    var framed by remember { mutableStateOf(false) }
    // Dragged or zoomed by hand: stop re-framing the fleet until "show all".
    var userMoved by remember { mutableStateOf(false) }
    // Focus: the camera on one vehicle, following it as it moves until the
    // map is dragged.
    var following by remember { mutableStateOf<String?>(null) }
    // Bumped by every tap on a vehicle, so tapping the same one again still
    // closes in on it and follows it (after a drag ended following).
    var focusTaps by remember { mutableIntStateOf(0) }
    // Where the followed vehicle was when the camera last went to it, so the
    // camera moves only when the vehicle does.
    val followedAt = remember { arrayOfNulls<LatLng>(1) }
    // The map the tap and drag listeners are on.
    var listening by remember { mutableStateOf<MapLibreMap?>(null) }

    LaunchedEffect(Unit) { if (app.fleet.loadedAt.value == null) app.fleet.refresh() }
    // The server sends the tapped vehicle in real time and the rest every 30 s.
    LaunchedEffect(selectedId) { app.fleet.setFocus(selectedId) }
    androidx.compose.runtime.DisposableEffect(Unit) { onDispose { app.fleet.setFocus(null) } }
    // A tapped vehicle's card shows its last 24 hours; make sure they are recent.
    LaunchedEffect(selectedId) {
        if (selectedId != null) {
            app.fleet.refreshLast24h()
            // The vehicle just tapped: its History for today, ready before the button is.
            app.fleet.prefetchTodayOf(selectedId!!)
        }
    }
    VehiclePulse(style, active = latest.values.any { (it.speedKmh ?: 0) > 0 })

    val markers = devices.mapNotNull { device ->
        val fix = latest[device.deviceId] ?: return@mapNotNull null
        // A tracker that never had a lock reports 0,0: no place to draw (or fly to).
        if (fix.latitude == 0.0 && fix.longitude == 0.0) return@mapNotNull null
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

    // The vehicle whose trail is drawn and followed: the tapped one, or the only one.
    val target = selectedId ?: markers.singleOrNull()?.id

    LaunchedEffect(style, markers) {
        val s = style ?: return@LaunchedEffect
        // A style still settling is not ready for the icons: try again shortly,
        // rather than leave the map without them until the next position.
        var tries = 0
        while (!MapLayers.setVehicles(s, markers) && tries++ < 20) delay(250)
        val m = map
        if (!framed && m != null && markers.isNotEmpty()) {
            // Every vehicle's current position in view; a tap closes in on one.
            MapLayers.fit(m, markers.map { LatLng(it.lat, it.lng) }, padding)
            framed = true
        } else if (m != null && following == null && !userMoved) {
            // Keep every vehicle in view as they move -- as the web's live map does.
            val shown = runCatching { m.projection.visibleRegion.latLngBounds }.getOrNull()
            if (shown != null && markers.any { !shown.contains(LatLng(it.lat, it.lng)) }) {
                MapLayers.fit(m, markers.map { LatLng(it.lat, it.lng) }, padding, animate = true)
            }
        }
        val f = markers.firstOrNull { it.id == following }
        val here = f?.let { LatLng(it.lat, it.lng) }
        if (m != null && here != null && here != followedAt[0]) {
            followedAt[0] = here
            m.animateCamera(CameraUpdateFactory.newLatLng(here), 500)
        }
    }

    var trail by remember { mutableStateOf<List<Fix>>(emptyList()) }
    LaunchedEffect(target) {
        trail = emptyList()
        val id = target ?: return@LaunchedEffect
        // From where it is now, not the day's earlier route: that is the
        // History tab's. Each position that arrives extends it.
        trail = listOfNotNull(app.fleet.latest.value[id])
        app.fleet.liveFixes.filter { it.deviceId == id }.collect { fix ->
            if (trail.any { it.id == fix.id }) return@collect
            // Positions arrive in order nearly always: append, and sort only
            // for the odd late one. Capped, so a long watch stays light.
            val last = trail.lastOrNull()
            val next = if (last == null || !fix.time().isBefore(last.time())) trail + fix else (trail + fix).byFixTime()
            trail = next.takeLast(MAX_LIVE_TRAIL)
        }
    }
    // Close in on a tapped vehicle, then keep it in view as it moves.
    LaunchedEffect(target, map, focusTaps) {
        if (focusTaps == 0) return@LaunchedEffect
        val m = map ?: return@LaunchedEffect
        val id = target ?: return@LaunchedEffect
        val fix = app.fleet.latest.value[id] ?: return@LaunchedEffect
        if (fix.latitude == 0.0 && fix.longitude == 0.0) return@LaunchedEffect
        val here = LatLng(fix.latitude, fix.longitude)
        following = id
        followedAt[0] = here
        m.animateCamera(CameraUpdateFactory.newLatLngZoom(here, maxOf(m.cameraPosition.zoom, 16.0)), 600)
    }
    LaunchedEffect(style, trail) {
        val s = style ?: return@LaunchedEffect
        val route = withContext(Dispatchers.Default) { cleanRoute(trail) }
        MapLayers.setRoute(s, route, emptyList())
    }

    fun showAll() {
        following = null
        userMoved = false
        map?.let { MapLayers.fit(it, markers.map { m -> LatLng(m.lat, m.lng) }, padding, animate = true) }
    }

    fun focus(id: String) {
        val m = map ?: return
        val f = markers.firstOrNull { it.id == id } ?: return
        following = id
        followedAt[0] = LatLng(f.lat, f.lng)
        m.animateCamera(CameraUpdateFactory.newLatLngZoom(LatLng(f.lat, f.lng), maxOf(m.cameraPosition.zoom, 16.0)), 600)
    }

    Box(Modifier.fillMaxSize()) {
        // Waiting for the vehicles' positions: the first load, or a refresh of an empty map.
        val waiting = markers.isEmpty() && (loadedAt == null || fleetLoading)
        MapLibreView(Modifier.fillMaxSize(), loading = waiting) { readyMap, readyStyle ->
            // The vehicles first, and each step on its own: nothing that goes
            // wrong with the trail's layers may cost the map its vehicles.
            runCatching { MapLayers.addImages(context, readyStyle) }
            runCatching { MapLayers.addVehicles(readyStyle) }
            runCatching { MapLayers.addDay(readyStyle, below = MapLayers.VEHICLES) }
            map = readyMap
            style = readyStyle
            // Once per map: a basemap switch reloads the style, not the map.
            if (listening === readyMap) return@MapLibreView
            listening = readyMap
            // Dragging the map ends following a vehicle.
            readyMap.addOnCameraMoveStartedListener { reason ->
                if (reason == MapLibreMap.OnCameraMoveStartedListener.REASON_API_GESTURE) {
                    following = null
                    userMoved = true
                }
            }
            readyMap.addOnMapClickListener { point ->
                val screen: PointF = readyMap.projection.toScreenLocation(point)
                val hit = readyMap.queryRenderedFeatures(screen, MapLayers.VEHICLES).firstOrNull()
                hit?.getStringProperty("id")?.let { id ->
                    selectedId = id
                    focusTaps++
                }
                // A tap on empty map leaves the selection alone; the card's ✕ clears it.
                hit != null
            }
        }

        if (saving) {
            Text(
                tr("native.saver.chip", "Battery saver on"),
                modifier = Modifier.align(Alignment.TopStart).padding(12.dp)
                    .background(MaterialTheme.colorScheme.surface.copy(alpha = 0.92f), RoundedCornerShape(50))
                    .padding(horizontal = 10.dp, vertical = 4.dp),
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurface,
            )
        }

        Column(Modifier.align(Alignment.TopEnd).padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            SmallFloatingActionButton(
                onClick = { showAll() },
            ) { Icon(Icons.Default.LocationOn, contentDescription = tr("native.a11y.showAll", "Show all vehicles")) }
            // Focus on the tapped vehicle (or the only one), and follow it.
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
                        TextButton(onClick = { selectedId = null; showAll() }) { Text("✕") }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(agoText(parseTime(selected.lastSeen)))
                        Text(formatSpeed(fix?.speedKmh))
                        IgnitionPill(selected.ignition)
                        HaltedPill(selected.haltedSince)
                    }
                    last24h?.devices?.firstOrNull { it.deviceId == selected.deviceId }?.let { d ->
                        Text(
                            listOfNotNull(
                                d.maxSpeedKmh.shownSpeed()?.let { "${tr("popup.topSpeed", "Top speed (today)")}: ${formatSpeed(it)}" },
                                "${tr("popup.distance", "Distance (today)")}: ${formatDistanceKm(d.distanceKm)}",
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

/** The most positions a live trail keeps: hours of driving, still light to redraw. */
private const val MAX_LIVE_TRAIL = 2000
