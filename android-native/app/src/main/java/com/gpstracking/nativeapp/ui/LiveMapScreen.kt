@file:OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)

package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.layout.size
import android.graphics.PointF
import androidx.compose.foundation.background
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.draggable
import androidx.compose.animation.animateContentSize
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.KeyboardArrowUp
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
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.Search
import androidx.compose.ui.draw.shadow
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
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.activity.compose.BackHandler
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameMillis
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import com.gpstracking.core.withLiveTrail
import com.gpstracking.core.Fix
import com.gpstracking.core.MarkerGlide
import com.gpstracking.core.cleanRoute
import com.gpstracking.core.formatDistanceKm
import com.gpstracking.core.formatSpeed
import com.gpstracking.core.parseTime
import com.gpstracking.core.todayIst
import com.gpstracking.nativeapp.data.isFor
import com.gpstracking.core.statusOf
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withContext
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.ui.map.MapLayers
import com.gpstracking.nativeapp.ui.map.VehiclePulse
import com.gpstracking.nativeapp.ui.map.MapLibreView
import com.gpstracking.nativeapp.ui.map.MapLayersButton
import com.gpstracking.nativeapp.ui.map.GoogleLayers
import com.gpstracking.nativeapp.ui.map.GoogleMapView
import com.gpstracking.nativeapp.ui.map.useGoogleMap
import com.google.android.gms.maps.GoogleMap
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
    val reach = with(LocalDensity.current) { 32.dp.toPx().toDouble() }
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
    // A long press on a vehicle (its marker or its card): Share location, History, Reports, Vehicle details.
    var menuFor by remember { mutableStateOf<String?>(null) }
    menuFor?.let { id -> VehicleActionsMenu(app, id, onHistory = onOpen) { menuFor = null } }
    // The status chips over the map: only the matching vehicles are drawn and framed.
    var statusChip by remember { mutableStateOf<com.gpstracking.core.DeviceStatus?>(null) }
    // The search bar over the map (as on the web): name or device id, spaces and dashes ignored.
    var search by remember { mutableStateOf("") }
    // Full screen: the map alone (no bars, chips, buttons or cards), with only a back button.
    var fullScreen by rememberSaveable { mutableStateOf(false) }
    DisposableEffect(fullScreen) {
        app.immersive.value = fullScreen
        onDispose { app.immersive.value = false }
    }
    BackHandler(enabled = fullScreen) { fullScreen = false }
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
    // Google's own map (a Google basemap picked, the key built in, Play services on the phone) draws
    // this screen instead of MapLibre, with the same vehicles, trails, framing, following and taps.
    val google = useGoogleMap()
    var gMap by remember { mutableStateOf<GoogleMap?>(null) }
    // Moving between Google's map and MapLibre is a new map: drop the old one, frame the fleet again.
    LaunchedEffect(google) {
        if (google) {
            map = null
            style = null
            listening = null
        } else {
            gMap = null
        }
        framed = false
        followedAt[0] = null
    }

    // Fresh positions every time the map comes to the front (opened, or back from another app),
    // unless the last load is under half a minute old; until they arrive the saved ones show.
    // Positions come over the live socket. While it is down (a network change, a
    // reconnect backing off), look the way the vehicle list does, so the markers
    // never freeze: every 30 s while a vehicle moves, every 3 minutes when all are
    // parked, and only while the app is in front.
    val lifecycle = androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(lifecycle) {
        lifecycle.repeatOnLifecycle(androidx.lifecycle.Lifecycle.State.STARTED) {
            // With the socket up, still check the server now and then: a refresh that failed
            // (a network change on resume) used to leave last session's saved positions -- an
            // old halt -- and no figures on screen for as long as the socket stayed connected.
            app.fleet.keepFresh()
        }
    }
    // The server sends the tapped vehicle in real time and the rest every 30 s.
    LaunchedEffect(selectedId) { app.fleet.setFocus(selectedId) }
    androidx.compose.runtime.DisposableEffect(Unit) { onDispose { app.fleet.setFocus(null) } }
    // A tapped vehicle's card shows its last 24 hours; make sure they are recent.
    // Kept current while the card is open (today's distance grows as it drives), and tried again
    // after a failed load instead of showing dashes until the next tap.
    // Only while the app is in front: in the background the screen stays composed, and this
    // loop would otherwise keep asking the server every minute.
    LaunchedEffect(selectedId, lifecycle) {
        val id = selectedId ?: return@LaunchedEffect
        // The vehicle just tapped: its History for today, ready before the button is.
        app.fleet.prefetchTodayOf(id)
        lifecycle.repeatOnLifecycle(androidx.lifecycle.Lifecycle.State.STARTED) {
            var misses = 0
            while (true) {
                // Offline, asking only fails: wait for the network, then ask at once.
                if (!app.network.online.value) {
                    app.network.online.first { it }
                    misses = 0
                }
                app.fleet.refreshLast24h()
                val loaded = app.fleet.todayReport() != null
                misses = if (loaded) 0 else misses + 1
                // A failed load is tried again after 10 s, then 20, 40, and at most every minute.
                delay(if (loaded) 60_000L else minOf(60_000L, 10_000L shl (misses - 1).coerceAtMost(3)))
            }
        }
    }
    VehiclePulse(style, active = latest.values.any { (it.speedKmh ?: 0) > 0 })

    val needle = searchKey(search)
    val markers = devices.filter { d ->
        (statusChip == null || statusOf(d.lastSeen) == statusChip) &&
            (needle.isEmpty() || searchKey(d.label).contains(needle) || searchKey(d.deviceId).contains(needle))
    }.mapNotNull { device ->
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

    // What the camera frames: the vehicles heard from in the last day, so one parked far away for
    // weeks does not zoom the map out over half the country; all of them when none is recent.
    val framePoints = markers.filter { it.status != com.gpstracking.core.DeviceStatus.OFFLINE }.ifEmpty { markers }
        .map { LatLng(it.lat, it.lng) }

    // The vehicle whose trail is drawn and followed: the tapped one, or the only one.
    val target = selectedId ?: markers.singleOrNull()?.id

    // Vehicles glide to each new position at an even pace over about the time between their updates,
    // instead of jumping (core/MarkerGlide.kt); a followed vehicle's camera rides along frame by frame.
    val glide = remember { MarkerGlide() }
    // Until then a focus tap's own zoom-in animation runs; following frame by frame would cut it short.
    val cameraBusyUntil = remember { longArrayOf(0L) }
    fun now() = android.os.SystemClock.uptimeMillis()
    fun drawnAt(t: Long) = markers.map { m ->
        glide.pose(m.id, t)?.let { p -> m.copy(lat = p.lat, lng = p.lng, bearing = p.bearing) } ?: m
    }
    // Both maps' effects call this; a position already targeted is left alone, so twice is harmless.
    fun retarget() {
        val t = now()
        markers.forEach { glide.target(it.id, it.lat, it.lng, it.bearing, t) }
        glide.retain(markers.mapTo(HashSet()) { it.id })
    }

    LaunchedEffect(style, markers) {
        val s = style ?: return@LaunchedEffect
        retarget()
        // A style still settling is not ready for the icons: try again shortly,
        // rather than leave the map without them until the next position.
        var tries = 0
        while (!MapLayers.setVehicles(s, drawnAt(now())) && tries++ < 20) delay(250)
        val m = map
        if (!framed && m != null && framePoints.isNotEmpty()) {
            // The vehicles' current (or last saved) positions in view; a tap closes in on one. A map
            // not laid out yet cannot frame them (it would only guess a centre at street zoom and
            // show no vehicle at all): try again every 200 ms for a few seconds.
            var tries = 0
            while (!MapLayers.fit(m, framePoints, padding) && tries++ < 25) delay(200)
            framed = true
        } else if (m != null && following == null && !userMoved) {
            // Keep the vehicles in view as they move or a refresh brings new positions -- as the web's live map does.
            val shown = runCatching { m.projection.visibleRegion.latLngBounds }.getOrNull()
            if (shown != null && framePoints.any { !shown.contains(it) }) {
                MapLayers.fit(m, framePoints, padding, animate = true)
            }
        }
        // The glide, about 30 frames a second while any vehicle is on its way. A new position
        // restarts this from wherever each vehicle has got to.
        var drawnMs = 0L
        while (glide.moving(now())) {
            val t = withFrameMillis { now() }
            if (t - drawnMs < 30) continue
            drawnMs = t
            val drawn = drawnAt(t)
            // A style replaced mid-glide (basemap or dark-mode switch) gets its vehicles from its own update.
            if (!MapLayers.setVehicles(s, drawn)) break
            val f = drawn.firstOrNull { it.id == following }
            if (m != null && f != null && t >= cameraBusyUntil[0]) {
                val here = LatLng(f.lat, f.lng)
                followedAt[0] = here
                m.moveCamera(CameraUpdateFactory.newLatLng(here))
            }
        }
        MapLayers.setVehicles(s, drawnAt(now()))
        val f = markers.firstOrNull { it.id == following }
        val here = f?.let { LatLng(it.lat, it.lng) }
        if (m != null && here != null && here != followedAt[0] && now() >= cameraBusyUntil[0]) {
            followedAt[0] = here
            m.animateCamera(CameraUpdateFactory.newLatLng(here), 500)
        }
    }
    // The same on Google's map: the vehicles, the fleet framed once and kept in view, the followed one centred.
    LaunchedEffect(gMap, markers) {
        val g = gMap ?: return@LaunchedEffect
        retarget()
        GoogleLayers.setVehicles(g, drawnAt(now()))
        if (!framed && framePoints.isNotEmpty()) {
            var tries = 0
            while (!GoogleLayers.fit(g, framePoints, padding) && tries++ < 25) delay(200)
            framed = true
        } else if (following == null && !userMoved && framePoints.any { !GoogleLayers.inView(g, it.latitude, it.longitude) }) {
            GoogleLayers.fit(g, framePoints, padding, animate = true)
        }
        var drawnMs = 0L
        while (glide.moving(now())) {
            val t = withFrameMillis { now() }
            if (t - drawnMs < 16) continue
            drawnMs = t
            val drawn = drawnAt(t)
            GoogleLayers.setVehicles(g, drawn)
            val f = drawn.firstOrNull { it.id == following }
            if (f != null && t >= cameraBusyUntil[0]) {
                followedAt[0] = LatLng(f.lat, f.lng)
                GoogleLayers.goTo(g, f.lat, f.lng, minZoom = null, animate = false)
            }
        }
        GoogleLayers.setVehicles(g, drawnAt(now()))
        val f = markers.firstOrNull { it.id == following }
        val here = f?.let { LatLng(it.lat, it.lng) }
        if (f != null && here != followedAt[0] && now() >= cameraBusyUntil[0]) {
            followedAt[0] = here
            GoogleLayers.goTo(g, f.lat, f.lng, minZoom = null, animate = true, durationMs = 500)
        }
    }

    // Every vehicle's positions since this screen opened, so a line follows each one that moves --
    // not only the tapped one, and from when the map was opened rather than from the tap. Kept per
    // vehicle and capped; arrivals are appended (a late one is sorted in), duplicates dropped.
    var trails by remember { mutableStateOf<Map<String, List<Fix>>>(emptyMap()) }
    // withTrail replaces only the changed vehicle's immutable list. Reuse its cleaned
    // geometry for every other vehicle instead of cleaning the whole fleet on each fix.
    val cleanedTrailCache = remember { mutableMapOf<String, Pair<List<Fix>, List<Fix>>>() }
    // The vehicles' shown positions make their trails: every refresh and every live batch (core/LiveTrail.kt).
    // Not the socket's raw fixes: a tracker's stale repeat of its halt spot drew the line back to that old halt.
    // Last session's saved positions (shown until the first refresh) are not where watching began.
    LaunchedEffect(latest) {
        val at = app.fleet.loadedAt.value ?: return@LaunchedEffect
        if (java.time.Duration.between(at, java.time.Instant.now()) > SAVED_POSITIONS_OLD) return@LaunchedEffect
        trails = withLiveTrail(trails, latest.values, MAX_TRAIL_POINTS)
    }
    // Every real position the socket sends, late ones from a backlog included, so the line misses none.
    LaunchedEffect(Unit) { app.fleet.livePositions.collect { fix -> trails = withLiveTrail(trails, listOf(fix), MAX_TRAIL_POINTS) } }
    // Close in on a tapped vehicle, then keep it in view as it moves.
    LaunchedEffect(target, map, focusTaps) {
        if (focusTaps == 0) return@LaunchedEffect
        val m = map ?: return@LaunchedEffect
        val id = target ?: return@LaunchedEffect
        val fix = app.fleet.latest.value[id] ?: return@LaunchedEffect
        if (fix.latitude == 0.0 && fix.longitude == 0.0) return@LaunchedEffect
        // Where the vehicle is drawn (mid-glide), not its newest fix, so the camera lands on it.
        val p = glide.pose(id, now())
        val here = LatLng(p?.lat ?: fix.latitude, p?.lng ?: fix.longitude)
        following = id
        followedAt[0] = here
        cameraBusyUntil[0] = now() + 650
        m.animateCamera(CameraUpdateFactory.newLatLngZoom(here, maxOf(m.cameraPosition.zoom, 16.0)), 600)
    }
    LaunchedEffect(target, gMap, focusTaps) {
        if (focusTaps == 0) return@LaunchedEffect
        val g = gMap ?: return@LaunchedEffect
        val id = target ?: return@LaunchedEffect
        val fix = app.fleet.latest.value[id] ?: return@LaunchedEffect
        if (fix.latitude == 0.0 && fix.longitude == 0.0) return@LaunchedEffect
        val p = glide.pose(id, now())
        val lat = p?.lat ?: fix.latitude
        val lng = p?.lng ?: fix.longitude
        following = id
        followedAt[0] = LatLng(lat, lng)
        cameraBusyUntil[0] = now() + 650
        GoogleLayers.goTo(g, lat, lng, minZoom = 16f, animate = true)
    }
    LaunchedEffect(style, gMap, trails, target) {
        val s = style
        val g = gMap
        if (s == null && g == null) return@LaunchedEffect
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
        if (s != null) {
            MapLayers.setRoute(s, selected, emptyList())
            MapLayers.setOtherRoutes(s, others)
        }
        if (g != null) {
            GoogleLayers.setRoute(g, selected, emptyList())
            GoogleLayers.setOtherRoutes(g, others)
        }
    }

    fun showAll() {
        following = null
        userMoved = false
        gMap?.let { GoogleLayers.fit(it, markers.map { m -> LatLng(m.lat, m.lng) }, padding, animate = true) }
        map?.let { MapLayers.fit(it, markers.map { m -> LatLng(m.lat, m.lng) }, padding, animate = true) }
    }

    fun focus(id: String) {
        gMap?.let { g ->
            val f = drawnAt(now()).firstOrNull { it.id == id } ?: return
            following = id
            followedAt[0] = LatLng(f.lat, f.lng)
            cameraBusyUntil[0] = now() + 650
            GoogleLayers.goTo(g, f.lat, f.lng, minZoom = 16f, animate = true)
            return
        }
        val m = map ?: return
        val f = drawnAt(now()).firstOrNull { it.id == id } ?: return
        following = id
        followedAt[0] = LatLng(f.lat, f.lng)
        cameraBusyUntil[0] = now() + 650
        m.animateCamera(CameraUpdateFactory.newLatLngZoom(LatLng(f.lat, f.lng), maxOf(m.cameraPosition.zoom, 16.0)), 600)
    }

    Box(Modifier.fillMaxSize()) {
        // Waiting for the vehicles' positions: the first load, or a refresh of an empty map.
        val waiting = markers.isEmpty() && (loadedAt == null || fleetLoading)
        if (google) {
            GoogleMapView(
                Modifier.fillMaxSize(),
                stylePicker = false,
                loading = waiting,
                onMarkerClick = { tag ->
                    (tag as? GoogleLayers.VehicleTag)?.let {
                        selectedId = it.id
                        focusTaps++
                    }
                },
                // Google has no long press on a marker: the vehicle drawn nearest the pressed spot, within a finger's width.
                onMapLongClick = { point ->
                    val m = gMap
                    if (m != null) {
                        val at = m.projection.toScreenLocation(com.google.android.gms.maps.model.LatLng(point.latitude, point.longitude))
                        markers.map { v ->
                            val p = m.projection.toScreenLocation(com.google.android.gms.maps.model.LatLng(v.lat, v.lng))
                            v.id to kotlin.math.hypot((p.x - at.x).toDouble(), (p.y - at.y).toDouble())
                        }.filter { it.second <= reach }.minByOrNull { it.second }?.let { menuFor = it.first }
                    }
                },
                // Dragging the map ends following a vehicle, and stops re-framing the fleet.
                onCameraMoveStarted = { byGesture ->
                    if (byGesture) {
                        following = null
                        userMoved = true
                    }
                },
            ) { ready -> gMap = ready }
        } else MapLibreView(Modifier.fillMaxSize(), stylePicker = false, loading = waiting) { readyMap, readyStyle ->
            // The vehicles first, and each step on its own: nothing that goes
            // wrong with the trail's layers may cost the map its vehicles.
            runCatching { MapLayers.addImages(context, readyStyle) }
            runCatching { MapLayers.addVehicles(readyStyle, cluster = true) }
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
            readyMap.addOnMapLongClickListener { point ->
                val screen: PointF = readyMap.projection.toScreenLocation(point)
                val id = readyMap.queryRenderedFeatures(screen, MapLayers.VEHICLES).firstOrNull()?.getStringProperty("id")
                if (id != null) menuFor = id
                id != null
            }
            readyMap.addOnMapClickListener { point ->
                val screen: PointF = readyMap.projection.toScreenLocation(point)
                // A group bubble: zoom in on it until its vehicles separate.
                val group = readyMap.queryRenderedFeatures(screen, MapLayers.CLUSTERS).firstOrNull()
                if (group != null) {
                    val zoom = maxOf(readyMap.cameraPosition.zoom + 2.0, MapLayers.CLUSTER_MAX_ZOOM + 1.0)
                    readyMap.animateCamera(CameraUpdateFactory.newLatLngZoom(point, zoom))
                    return@addOnMapClickListener true
                }
                val hit = readyMap.queryRenderedFeatures(screen, MapLayers.VEHICLES).firstOrNull()
                hit?.getStringProperty("id")?.let { id ->
                    selectedId = id
                    focusTaps++
                }
                // A tap on empty map leaves the selection alone; the card's ✕ clears it.
                hit != null
            }
        }

        // A new status chip frames the vehicles it leaves on the map.
        fun reframe() {
            framed = false
            userMoved = false
            following = null
            selectedId = null
        }
        if (!fullScreen) {
        // Top: the status chips with their counts (as on Vehicles).
        val counts = devices.groupingBy { statusOf(it.lastSeen) }.eachCount()
        Column(Modifier.align(Alignment.TopCenter).fillMaxWidth().padding(top = 10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            MapSearchBar(search) {
                search = it
                reframe()
            }
            if (needle.isNotEmpty() && markers.isEmpty()) {
                Text(
                    tr("map.search.noResults", "No vehicles match your search."),
                    modifier = Modifier.padding(horizontal = 12.dp)
                        .background(MaterialTheme.colorScheme.surface.copy(alpha = 0.92f), RoundedCornerShape(50))
                        .padding(horizontal = 10.dp, vertical = 4.dp),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurface,
                )
            }
            androidx.compose.foundation.lazy.LazyRow(
                contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 12.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                item {
                    MapChip(tr("native.filter.all", "All {count}", "count" to devices.size), null, statusChip == null) { statusChip = null; reframe() }
                }
                items(com.gpstracking.core.DeviceStatus.entries.toList()) { st ->
                    MapChip(statusName(st) + " " + (counts[st] ?: 0), statusColor(st), statusChip == st) {
                        statusChip = if (statusChip == st) null else st
                        reframe()
                    }
                }
            }
            if (saving) {
                Text(
                    tr("native.saver.chip", "Battery saver on"),
                    modifier = Modifier.padding(horizontal = 12.dp)
                        .background(MaterialTheme.colorScheme.surface.copy(alpha = 0.92f), RoundedCornerShape(50))
                        .padding(horizontal = 10.dp, vertical = 4.dp),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurface,
                )
            }
        }
        // Below the search bar and the status chips.
        Column(Modifier.align(Alignment.TopEnd).padding(top = 136.dp, end = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            GlassButton(
                onClick = { showAll() },
            ) { Icon(Icons.Default.LocationOn, contentDescription = tr("native.a11y.showAll", "Show all vehicles"), modifier = Modifier.size(20.dp)) }
            if (target != null) {
                GlassButton(
                    onClick = { focus(target) },
                    selected = following == target,
                ) { Icon(FocusIcon, contentDescription = tr("native.map.focus", "Focus on vehicle"), modifier = Modifier.size(20.dp)) }
            }
            MapLayersButton()
            GlassButton(onClick = { fullScreen = true }) {
                Icon(ExpandIcon, contentDescription = tr("native.map.fullScreen", "Full screen"), modifier = Modifier.size(20.dp))
            }
        }
        // Today's figures only: after midnight yesterday's report is not shown as today.
        val today = last24h?.takeIf { it.isFor(todayIst()) }?.devices.orEmpty().associateBy { it.deviceId }
        val selected = devices.firstOrNull { it.deviceId == selectedId }
        if (selected == null) {
            // Nothing picked: the vehicles as cards along the bottom; swipe through, tap one to pick it.
            val shownIds = markers.mapTo(HashSet()) { it.id }
            val cards = devices.filter { it.deviceId in shownIds }.sortedByDescending { parseTime(it.lastSeen) }
            if (cards.isNotEmpty()) {
                androidx.compose.foundation.lazy.LazyRow(
                    Modifier.align(Alignment.BottomCenter).padding(bottom = 12.dp),
                    contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 12.dp),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    items(cards, key = { it.deviceId }) { d ->
                        val fix = latest[d.deviceId]
                        val place = placeName(app, fix?.latitude, fix?.longitude, fix?.gpsFixed)
                        Card(
                            Modifier.width(230.dp).clickable { selectedId = d.deviceId; focusTaps++ },
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                            elevation = CardDefaults.cardElevation(defaultElevation = 4.dp),
                        ) {
                            Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    StatusDot(statusOf(d.lastSeen))
                                    Spacer(Modifier.width(6.dp))
                                    Text(d.label, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                                    today[d.deviceId]?.let { Text(formatDistanceKm(it.distanceKm), style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.Bold) }
                                }
                                Text(
                                    listOfNotNull(
                                        if ((fix?.speedKmh ?: 0) > 0) formatSpeed(fix?.speedKmh) else agoText(parseTime(d.lastSeen)),
                                        place,
                                    ).joinToString(" · "),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 1,
                                    overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
                                )
                            }
                        }
                    }
                }
            }
        } else {
            // A vehicle picked: its sheet from the bottom -- speed, where, today, and what to do next.
            val fix = latest[selected.deviceId]
            val status = statusOf(selected.lastSeen)
            val d = today[selected.deviceId]
            // Minimised: only the name row stays, so the map is almost full screen. Tap the handle or
            // the arrow, or swipe the sheet down / up, to switch. A new vehicle opens it again.
            var collapsed by remember(selected.deviceId) { mutableStateOf(false) }
            // The server sends no halted_since for a tracker that goes quiet while parked: work it
            // out from today's fixes (the halt still going on), so a parked vehicle still shows it.
            var parkedSince by remember(selected.deviceId) { mutableStateOf<String?>(null) }
            LaunchedEffect(selected.deviceId, selected.haltedSince, selected.lastSeen) {
                if (selected.haltedSince != null || (fix?.speedKmh ?: 0) > 0) { parkedSince = null; return@LaunchedEffect }
                parkedSince = runCatching { app.fleet.dayView(selected.deviceId, todayIst()) }.getOrNull()
                    ?.stops?.lastOrNull { it.ongoing }?.from?.toString()
            }
            var dragged by remember { androidx.compose.runtime.mutableFloatStateOf(0f) }
            Card(
                Modifier.align(Alignment.BottomCenter).fillMaxWidth()
                    .animateContentSize()
                    .combinedClickable(
                        interactionSource = remember { androidx.compose.foundation.interaction.MutableInteractionSource() },
                        indication = null,
                        onLongClick = { menuFor = selected.deviceId },
                        onClick = {},
                    )
                    .draggable(
                        orientation = androidx.compose.foundation.gestures.Orientation.Vertical,
                        state = androidx.compose.foundation.gestures.rememberDraggableState { dragged += it },
                        onDragStarted = { dragged = 0f },
                        onDragStopped = {
                            if (dragged > 40f) collapsed = true else if (dragged < -40f) collapsed = false
                        },
                    ),
                shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                elevation = CardDefaults.cardElevation(defaultElevation = 8.dp),
            ) {
                Column(Modifier.padding(start = 16.dp, end = 16.dp, top = 10.dp, bottom = 14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Box(
                        Modifier.align(Alignment.CenterHorizontally).clickable { collapsed = !collapsed }.padding(horizontal = 24.dp, vertical = 4.dp),
                    ) { Box(Modifier.width(40.dp).height(4.dp).background(MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(50))) }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(selected.label, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                        Text(
                            statusName(status),
                            style = MaterialTheme.typography.labelSmall,
                            fontWeight = FontWeight.SemiBold,
                            color = statusColor(status),
                            modifier = Modifier.background(statusColor(status).copy(alpha = 0.14f), RoundedCornerShape(50)).padding(horizontal = 8.dp, vertical = 2.dp),
                        )
                        IconButton(onClick = { focus(selected.deviceId) }) {
                            Icon(FocusIcon, contentDescription = tr("native.map.focus", "Focus on vehicle"), tint = MaterialTheme.colorScheme.primary)
                        }
                        IconButton(onClick = { collapsed = !collapsed }) {
                            Icon(
                                if (collapsed) Icons.Default.KeyboardArrowUp else Icons.Default.KeyboardArrowDown,
                                contentDescription = if (collapsed) tr("native.map.expand", "Show details") else tr("native.map.collapse", "Minimise"),
                            )
                        }
                        TextButton(onClick = { selectedId = null; showAll() }) { Text("✕") }
                    }
                    if (!collapsed) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        val live = status == com.gpstracking.core.DeviceStatus.LIVE
                        Text(if (live) "${fix?.speedKmh ?: 0}" else "0", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
                        Spacer(Modifier.width(4.dp))
                        Muted("km/h")
                        Spacer(Modifier.weight(1f))
                        HaltedPill(selected.haltedSince ?: parkedSince)
                        Spacer(Modifier.width(6.dp))
                        IgnitionPill(selected.ignition)
                    }
                    Text(
                        listOfNotNull(
                            placeName(app, fix?.latitude, fix?.longitude, fix?.gpsFixed),
                            agoText(parseTime(selected.lastSeen)),
                        ).joinToString(" · "),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 2,
                        overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        SheetFigure(tr("native.driver.today", "Today"), d?.let { formatDistanceKm(it.distanceKm) } ?: "–", Modifier.weight(1f))
                        SheetFigure(tr("native.driver.top", "Top speed"), d?.maxSpeedKmh.shownSpeed()?.let { formatSpeed(it) } ?: "–", Modifier.weight(1f))
                        SheetFigure(tr("report.kpi.halts", "Halts"), d?.haltCount?.toString() ?: "–", Modifier.weight(1f))
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(onClick = { onOpen(selected.deviceId) }, modifier = Modifier.weight(1f)) { Text(tr("nav.history", "History")) }
                        androidx.compose.material3.OutlinedButton(
                            onClick = {
                                val f = fix ?: return@OutlinedButton
                                val uri = android.net.Uri.parse("https://www.google.com/maps/dir/?api=1&destination=${f.latitude},${f.longitude}")
                                runCatching {
                                    context.startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW, uri).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK))
                                }
                            },
                            enabled = fix != null,
                            modifier = Modifier.weight(1f),
                        ) { Text(tr("devices.directions", "Directions")) }
                    }
                    }
                }
            }
        }
        }
        if (fullScreen) FullScreenBack { fullScreen = false }
    }
}

/** A status chip over the map: solid surface so it reads on any basemap. */
@Composable
private fun MapChip(label: String, dot: androidx.compose.ui.graphics.Color?, selected: Boolean, onClick: () -> Unit) {
    androidx.compose.material3.FilterChip(
        selected = selected,
        onClick = onClick,
        leadingIcon = { if (dot != null) Box(Modifier.size(8.dp).background(dot, RoundedCornerShape(50))) },
        label = { Text(label) },
        colors = androidx.compose.material3.FilterChipDefaults.filterChipColors(containerColor = MaterialTheme.colorScheme.surface),
    )
}

/** Name or device id as the search compares it: case, spaces and dashes ignored (as on the web). */
private fun searchKey(text: String): String = text.lowercase().filter { it != ' ' && it != '-' }

/** The search bar over the map: a rounded field that filters the vehicles drawn and the cards. */
@Composable
private fun MapSearchBar(query: String, onChange: (String) -> Unit) {
    val focus = androidx.compose.ui.platform.LocalFocusManager.current
    val surface = MaterialTheme.colorScheme.surface
    androidx.compose.material3.TextField(
        value = query,
        onValueChange = { onChange(it.take(100)) },
        placeholder = { Text(tr("map.search", "Search vehicles or device ID"), maxLines = 1) },
        singleLine = true,
        leadingIcon = { Icon(Icons.Default.Search, contentDescription = null) },
        trailingIcon = if (query.isNotEmpty()) {
            {
                androidx.compose.material3.IconButton(onClick = { onChange(""); focus.clearFocus() }) {
                    Icon(Icons.Default.Close, contentDescription = tr("map.search.clear", "Clear vehicle search"))
                }
            }
        } else null,
        keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(imeAction = androidx.compose.ui.text.input.ImeAction.Search),
        keyboardActions = androidx.compose.foundation.text.KeyboardActions(onSearch = { focus.clearFocus() }),
        shape = RoundedCornerShape(50),
        colors = androidx.compose.material3.TextFieldDefaults.colors(
            focusedContainerColor = surface,
            unfocusedContainerColor = surface,
            focusedIndicatorColor = androidx.compose.ui.graphics.Color.Transparent,
            unfocusedIndicatorColor = androidx.compose.ui.graphics.Color.Transparent,
        ),
        modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp)
            .shadow(4.dp, RoundedCornerShape(50)),
    )
}

@Composable
private fun SheetFigure(label: String, value: String, modifier: Modifier) {
    Column(
        modifier.background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(12.dp)).padding(vertical = 8.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(value, fontWeight = FontWeight.Bold, maxLines = 1)
        Text(label, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
    }
}

/** The most positions kept per vehicle: tens of minutes of driving, still light to redraw. */
private const val MAX_TRAIL_POINTS = 400

/** Fleet positions loaded longer ago than this (a saved snapshot) do not seed the trails. */
private val SAVED_POSITIONS_OLD: java.time.Duration = java.time.Duration.ofMinutes(10)

/** With the socket up, the server's positions are still read again once they are this old. */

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
