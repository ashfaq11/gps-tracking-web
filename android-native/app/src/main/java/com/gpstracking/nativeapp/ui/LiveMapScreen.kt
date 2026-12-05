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
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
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
import kotlinx.coroutines.launch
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
    // Google Maps (when built in and switched on) draws this screen instead of MapLibre.
    val mapStyle by app.map.style.collectAsStateWithLifecycle()
    val mapAllowed by app.map.allowed.collectAsStateWithLifecycle()
    val google = mapStyle.engine == com.gpstracking.nativeapp.data.MapEngine.GOOGLE
    val gCamera = com.google.maps.android.compose.rememberCameraPositionState()
    var gLoaded by remember { mutableStateOf(false) }
    val gScope = rememberCoroutineScope()

    LaunchedEffect(Unit) { if (app.fleet.loadedAt.value == null) app.fleet.refresh() }
    // Positions come over the live socket. While it is down (a network change, a
    // reconnect backing off), look the way the vehicle list does, so the markers
    // never freeze: every 30 s while a vehicle moves, every 3 minutes when all are
    // parked, and only while the app is in front.
    val lifecycle = androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(lifecycle) {
        lifecycle.repeatOnLifecycle(androidx.lifecycle.Lifecycle.State.STARTED) {
            while (true) {
                delay(app.fleet.refreshDelayMs())
                if (!app.fleet.live.value) app.fleet.refresh()
            }
        }
    }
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
            // A small speed tag while it moves -- only for a live fix, so a stale last speed never shows.
            speedText = if ((fix.speedKmh ?: 0) > 0 && statusOf(device.lastSeen) == com.gpstracking.core.DeviceStatus.LIVE) formatSpeed(fix.speedKmh) else "",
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

    // Every vehicle's positions since this screen opened, so a line follows each one that moves --
    // not only the tapped one, and from when the map was opened rather than from the tap. Kept per
    // vehicle and capped; arrivals are appended (a late one is sorted in), duplicates dropped.
    var trails by remember { mutableStateOf<Map<String, List<Fix>>>(emptyMap()) }
    // withTrail replaces only the changed vehicle's immutable list. Reuse its cleaned
    // geometry for every other vehicle instead of cleaning the whole fleet on each fix.
    val cleanedTrailCache = remember { mutableMapOf<String, Pair<List<Fix>, List<Fix>>>() }
    // The vehicles' current positions seed their trails (and add every refresh's new position).
    LaunchedEffect(latest) { trails = withTrail(trails, latest.values) }
    // Each live fix as it arrives.
    LaunchedEffect(Unit) { app.fleet.liveFixes.collect { fix -> trails = withTrail(trails, listOf(fix)) } }
    // Close in on a tapped vehicle, then keep it in view as it moves.
    LaunchedEffect(target, focusTaps, google) {
        if (!google || focusTaps == 0) return@LaunchedEffect
        val f = markers.firstOrNull { it.id == target } ?: return@LaunchedEffect
        following = f.id
        runCatching {
            gCamera.animate(
                com.google.android.gms.maps.CameraUpdateFactory.newLatLngZoom(
                    com.google.android.gms.maps.model.LatLng(f.lat, f.lng), maxOf(gCamera.position.zoom, 16f),
                ),
                600,
            )
        }
    }
    // Google: keep the followed vehicle centred; stop following when the map is dragged.
    LaunchedEffect(gCamera.isMoving, google) {
        if (google && gCamera.isMoving &&
            gCamera.cameraMoveStartedReason == com.google.maps.android.compose.CameraMoveStartedReason.GESTURE
        ) { following = null; userMoved = true }
    }
    LaunchedEffect(markers, google) {
        if (!google) return@LaunchedEffect
        val f = markers.firstOrNull { it.id == following } ?: return@LaunchedEffect
        runCatching { gCamera.animate(com.google.android.gms.maps.CameraUpdateFactory.newLatLng(com.google.android.gms.maps.model.LatLng(f.lat, f.lng)), 500) }
    }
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
    LaunchedEffect(style, trails, target) {
        val s = style ?: return@LaunchedEffect
        // A burst of fixes is drawn once: a newer one restarts this wait.
        delay(250)
        val (selected, others) = withContext(Dispatchers.Default) {
            var picked: List<Fix> = emptyList()
            val rest = ArrayList<Pair<String, List<LatLng>>>()
            cleanedTrailCache.keys.retainAll(trails.keys)
            trails.forEach { (id, fixes) ->
                val cached = cleanedTrailCache[id]
                val route = if (cached?.first === fixes) cached.second else cleanRoute(fixes).also {
                    cleanedTrailCache[id] = fixes to it
                }
                // A parked vehicle has no line: it must really have moved.
                if (!hasMoved(route)) return@forEach
                if (id == target) picked = route else rest += trailColor(id) to route.map { LatLng(it.latitude, it.longitude) }
            }
            picked to rest
        }
        // The tapped vehicle keeps the highlighted line with direction arrows; the others a thin coloured one.
        MapLayers.setRoute(s, selected, emptyList())
        MapLayers.setOtherRoutes(s, others)
    }

    fun gFit(animate: Boolean) {
        if (!gLoaded || markers.isEmpty()) return
        val b = com.google.android.gms.maps.model.LatLngBounds.builder()
        markers.forEach { b.include(com.google.android.gms.maps.model.LatLng(it.lat, it.lng)) }
        val update = if (markers.size == 1) {
            com.google.android.gms.maps.CameraUpdateFactory.newLatLngZoom(com.google.android.gms.maps.model.LatLng(markers[0].lat, markers[0].lng), 15f)
        } else {
            com.google.android.gms.maps.CameraUpdateFactory.newLatLngBounds(b.build(), padding)
        }
        gScope.launch { runCatching { if (animate) gCamera.animate(update, 600) else gCamera.move(update) } }
    }

    fun showAll() {
        following = null
        userMoved = false
        if (google) { gFit(animate = true); return }
        map?.let { MapLayers.fit(it, markers.map { m -> LatLng(m.lat, m.lng) }, padding, animate = true) }
    }

    fun focus(id: String) {
        if (google) {
            val f = markers.firstOrNull { it.id == id } ?: return
            following = id
            val zoom = maxOf(gCamera.position.zoom, 16f)
            gScope.launch {
                runCatching {
                    gCamera.animate(com.google.android.gms.maps.CameraUpdateFactory.newLatLngZoom(com.google.android.gms.maps.model.LatLng(f.lat, f.lng), zoom), 600)
                }
            }
            return
        }
        val m = map ?: return
        val f = markers.firstOrNull { it.id == id } ?: return
        following = id
        followedAt[0] = LatLng(f.lat, f.lng)
        m.animateCamera(CameraUpdateFactory.newLatLngZoom(LatLng(f.lat, f.lng), maxOf(m.cameraPosition.zoom, 16.0)), 600)
    }

    Box(Modifier.fillMaxSize()) {
        // Waiting for the vehicles' positions: the first load, or a refresh of an empty map.
        val waiting = markers.isEmpty() && (loadedAt == null || fleetLoading)
        if (google) {
            val trailOf = { id: String? -> trails[id].orEmpty().map { com.google.android.gms.maps.model.LatLng(it.latitude, it.longitude) } }
            com.gpstracking.nativeapp.ui.map.GoogleLiveMap(
                modifier = Modifier.fillMaxSize(),
                camera = gCamera,
                style = mapStyle,
                allowed = mapAllowed,
                onPickStyle = { app.map.set(it) },
                markers = markers,
                selectedTrail = trailOf(target),
                otherTrails = trails.keys.filter { it != target }.map { trailColor(it) to trailOf(it) },
                onTapVehicle = { id -> selectedId = id; focusTaps++ },
                onLoaded = { gLoaded = true; gFit(animate = false) },
            )
        } else MapLibreView(Modifier.fillMaxSize(), loading = waiting) { readyMap, readyStyle ->
            // The vehicles first, and each step on its own: nothing that goes
            // wrong with the trail's layers may cost the map its vehicles.
            runCatching { MapLayers.addImages(context, readyStyle) }
            runCatching { MapLayers.addVehicles(readyStyle) }
            // Added first so the tapped vehicle's route (added next, also under the vehicles) draws over them.
            runCatching { MapLayers.addOtherRoutes(readyStyle, below = MapLayers.VEHICLES) }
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

/** The most positions kept per vehicle: tens of minutes of driving, still light to redraw. */
private const val MAX_TRAIL_POINTS = 400

/** A vehicle has "moved" once its line spans at least this far from where it started. */
private const val MOVED_METRES = 30.0

/** Line colours, one per vehicle by a stable hash of its id, so a vehicle keeps its colour. */
private val TRAIL_COLORS = listOf("#2563EB", "#DC2626", "#059669", "#D97706", "#7C3AED", "#DB2777", "#0891B2", "#65A30D")

private fun trailColor(deviceId: String): String = TRAIL_COLORS[(deviceId.hashCode() and Int.MAX_VALUE) % TRAIL_COLORS.size]

/** True when some point of the route is at least [MOVED_METRES] from its first. */
private fun hasMoved(route: List<Fix>): Boolean {
    if (route.size < 2) return false
    val first = route.first()
    return route.any { com.gpstracking.core.haversineMetres(first, it) >= MOVED_METRES }
}

/**
 * [trails] with `fixes` added to their vehicles' trails: new ones appended in arrival order (a late one
 * sorted in), ones already held dropped, each trail capped. Returns the same map when nothing was new.
 */
private fun withTrail(trails: Map<String, List<Fix>>, fixes: Collection<Fix>): Map<String, List<Fix>> {
    var out: MutableMap<String, List<Fix>>? = null
    for (fix in fixes) {
        val held = (out ?: trails)[fix.deviceId]
        if (held != null && held.any { it.id == fix.id }) continue
        val last = held?.lastOrNull()
        val next = when {
            held == null -> listOf(fix)
            last == null || !fix.time().isBefore(last.time()) -> held + fix
            else -> (held + fix).byFixTime()
        }
        if (out == null) out = trails.toMutableMap()
        out[fix.deviceId] = next.takeLast(MAX_TRAIL_POINTS)
    }
    return out ?: trails
}
