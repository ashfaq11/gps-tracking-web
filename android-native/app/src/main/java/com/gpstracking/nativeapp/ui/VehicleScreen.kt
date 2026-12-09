package com.gpstracking.nativeapp.ui

import androidx.compose.ui.res.painterResource
import androidx.compose.foundation.Image
import androidx.compose.ui.layout.onSizeChanged
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.DateRange
import androidx.compose.material.icons.filled.KeyboardArrowLeft
import androidx.compose.material.icons.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Place
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.layout.Spacer
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Slider
import androidx.compose.material3.SmallFloatingActionButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.withFrameMillis
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.material.icons.filled.ArrowDropDown
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.core.ApiException
import com.gpstracking.core.DeviceDriving
import com.gpstracking.core.DeviceReport
import com.gpstracking.core.Fix
import com.gpstracking.core.GLIDE_JUMP_M
import com.gpstracking.core.GLIDE_MAX_MS
import com.gpstracking.core.GLIDE_MIN_MS
import com.gpstracking.core.REPLAY_SPEEDS
import com.gpstracking.core.Replay
import com.gpstracking.core.Stop
import com.gpstracking.core.byFixTime
import com.gpstracking.core.cleanRoute
import com.gpstracking.core.dayWindow
import com.gpstracking.core.findStops
import com.gpstracking.core.HALT_CLUSTER_ZOOM
import com.gpstracking.core.formatClock
import com.gpstracking.core.formatDate
import com.gpstracking.core.formatDateTime
import com.gpstracking.core.formatDistanceKm
import com.gpstracking.core.formatDurationMin
import com.gpstracking.core.haltClusterRadius
import com.gpstracking.core.formatSpeed
import com.gpstracking.core.haltedMinutesAt
import com.gpstracking.core.haversineMetres
import com.gpstracking.core.time
import com.gpstracking.core.todayIst
import com.gpstracking.core.drawingRoute
import com.gpstracking.core.DeviceStatus
import com.gpstracking.core.statusOf
import com.gpstracking.core.topSpeedIndex
import com.gpstracking.core.trackDistanceKm
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.ui.map.MapLayers
import com.gpstracking.nativeapp.ui.map.MapLibreView
import com.gpstracking.nativeapp.ui.map.MapLayersButton
import com.gpstracking.nativeapp.ui.map.GoogleLayers
import com.gpstracking.nativeapp.ui.map.GoogleMapView
import com.gpstracking.nativeapp.ui.map.useGoogleMap
import com.google.android.gms.maps.GoogleMap
import com.google.android.gms.maps.model.LatLng as GLatLng
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import org.maplibre.android.camera.CameraUpdateFactory
import org.maplibre.android.geometry.LatLng
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.maps.Style
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import kotlin.math.floor
import kotlin.math.roundToInt

/** How far back the date picker goes, as on the web. */
private const val MAX_DAYS_BACK = 90L

/**
 * One vehicle, one day: the route, its halts, and a replay of it. The same
 * rules as the web app's vehicle page -- see core/Replay.kt and Route.kt.
 */
@Composable
fun VehicleScreen(app: App, deviceId: String, initialDay: LocalDate?, autoplay: Boolean = false, showDetails: Boolean = false, onDetailsClosed: () -> Unit = {}, onBack: () -> Unit = {}, onDetailsOpen: () -> Unit = {}) {
    if (showDetails) VehicleDetailsSheet(app, deviceId, onDetailsClosed)
    var showReport by remember { mutableStateOf(false) }
    var selectedStop by remember { mutableStateOf<Int?>(null) }
    // The halts a merged badge stands for (indexes into `stops`), while its list is open.
    var clusterStops by remember { mutableStateOf<List<Int>>(emptyList()) }
    // Zoomed out the merge circle is wider (haltClusterRadius).
    var lowZoom by remember { mutableStateOf(true) }
    val context = LocalContext.current
    val padding = with(LocalDensity.current) { 56.dp.roundToPx() }
    val today = remember { todayIst() }
    var day by rememberSaveable { mutableStateOf((initialDay ?: today).toString()) }
    val date = LocalDate.parse(day)
    if (showReport) VehicleReportSheet(app, deviceId, date) { showReport = false }

    var fixes by remember { mutableStateOf<List<Fix>?>(null) }
    // Mirrors `playing` (declared with the replay below) for the loader.
    var replayPlaying by remember { mutableStateOf(false) }
    var route by remember { mutableStateOf<List<Fix>>(emptyList()) }
    var stops by remember { mutableStateOf<List<Stop>>(emptyList()) }
    var error by remember { mutableStateOf<String?>(null) }
    var map by remember { mutableStateOf<MapLibreMap?>(null) }
    var style by remember { mutableStateOf<Style?>(null) }
    // Google's own map, when a Google basemap is picked and can be drawn: the same route, halts,
    // top speed, replay and taps as on MapLibre.
    val google = useGoogleMap()
    var gMap by remember { mutableStateOf<GoogleMap?>(null) }
    // Moving between Google's map and MapLibre is a new map: forget the old one.
    LaunchedEffect(google) {
        if (google) {
            map = null
            style = null
        } else {
            gMap = null
        }
    }

    // A new day replaces the load in flight (LaunchedEffect cancels it), so
    // an earlier day's answer can never land on top of the one picked.
    // This vehicle in real time; the others come at most every 30 s.
    LaunchedEffect(deviceId) { app.fleet.setFocus(deviceId) }
    androidx.compose.runtime.DisposableEffect(deviceId) { onDispose { app.fleet.setFocus(null) } }
    LaunchedEffect(deviceId, day) {
        fixes = null
        selectedStop = null
        clusterStops = emptyList()
        route = emptyList()
        stops = emptyList()
        error = null
        try {
            // The fixes, the cleaned route and the stops, off the main thread (a busy
            // tracker sends thousands of fixes a day) -- and already computed when
            // the day was prefetched or opened before.
            val view = app.fleet.dayView(deviceId, date)
            route = view.route
            stops = view.stops
            fixes = view.fixes
            // Today: keep following the vehicle. Each new fix from the live
            // socket joins the day, so the marker stays where the vehicle is
            // now instead of where it was when the page opened. Held back
            // while a replay plays, so the replay is not restarted under you.
            if (date == today) {
                var pending = emptyList<Fix>()
                // Real positions only: a raw stale repeat of the halt spot pulled the line back there.
                app.fleet.livePositions.collect { fix ->
                    if (fix.deviceId != deviceId) return@collect
                    pending = pending + fix
                    if (replayPlaying) return@collect
                    val current = fixes.orEmpty()
                    val merged = (current + pending).distinctBy { it.id }
                    pending = emptyList()
                    val (c2, s2) = withContext(Dispatchers.Default) {
                        val ordered = merged.byFixTime()
                        val w = dayWindow(date)
                        cleanRoute(ordered) to findStops(ordered, since = w.since, until = w.until)
                    }
                    route = c2
                    stops = s2
                    fixes = merged.byFixTime()
                }
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: ApiException) {
            error = e.message
        } catch (e: Exception) {
            error = offlineMessage()
        }
    }

    val all = fixes.orEmpty()
    var speed by rememberSaveable { mutableIntStateOf(60) }
    var replayTab by rememberSaveable { mutableStateOf("summary") }
    var replayExpanded by rememberSaveable { mutableStateOf(false) }
    var replayDrag by remember { mutableFloatStateOf(0f) }
    val replay = remember(route, speed) { Replay(route, speed) }
    // Today, following the vehicle as it reports: the fix the marker was on (and how far past it)
    // when the newest fixes joined the day, so it drives on from there along the road instead of
    // jumping to the end. Null while a replay plays or the viewer has scrubbed back.
    val liveFrom = remember(deviceId, day) { arrayOfNulls<Pair<Long, Double>>(1) }
    var at by remember(route) {
        val start = liveFrom[0]?.let { (id, past) ->
            route.indexOfFirst { it.id == id }.takeIf { it in 0 until route.size - 1 }?.let { it + past }
        }
        mutableDoubleStateOf(start?.coerceAtMost(replay.end) ?: replay.end)
    }
    var playing by remember(route) { mutableStateOf(false) }
    // Opened with "Replay today": play from the start once the day has loaded.
    var autoplayed by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(route) {
        if (autoplay && !autoplayed && route.size >= 2) {
            autoplayed = true
            at = 0.0
            playing = true
        }
    }
    LaunchedEffect(playing) { replayPlaying = playing }
    // The glide on to the newest fix: at an even pace over about the time the tracker took to
    // report it (core/MarkerGlide.kt's limits), through every fix in between. Play or a drag of
    // the slider takes over at once.
    var gliding by remember(route) { mutableStateOf(false) }
    LaunchedEffect(route) {
        val start = at
        val end = replay.end
        if (playing || start >= end) return@LaunchedEffect
        val from = route[floor(start).toInt()]
        val last = route.last()
        val here = replay.point(start)
        if (here == null || haversineMetres(here.lat, here.lng, last.latitude, last.longitude) > GLIDE_JUMP_M) {
            at = end
            return@LaunchedEffect
        }
        val duration = Duration.between(from.time(), last.time()).toMillis().coerceIn(GLIDE_MIN_MS, GLIDE_MAX_MS)
        gliding = true
        try {
            val t0 = withFrameMillis { it }
            var set = start
            while (true) {
                val t = withFrameMillis { it }
                if (playing || at != set) break
                val f = ((t - t0).toDouble() / duration).coerceIn(0.0, 1.0)
                set = start + (end - start) * f
                at = set
                if (f >= 1.0) break
            }
        } finally {
            gliding = false
        }
    }
    LaunchedEffect(route) {
        snapshotFlow { Triple(at, playing, gliding) }.collect { (a, p, g) ->
            val index = floor(a).toInt()
            liveFrom[0] = if (!p && (g || a >= replay.end - 1e-6)) route.getOrNull(index)?.let { it.id to (a - index) } else null
        }
    }

    // Playback runs on display frames and advances by elapsed time, so the
    // marker slides along the line between fixes at any speed.
    LaunchedEffect(playing, replay) {
        if (!playing) return@LaunchedEffect
        if (at >= replay.end) at = 0.0
        map?.let { m ->
            replay.point(at)?.let { p ->
                // Centre only: the viewer's own zoom is kept.
                m.moveCamera(CameraUpdateFactory.newLatLng(LatLng(p.lat, p.lng)))
            }
        }
        gMap?.let { g -> replay.point(at)?.let { p -> GoogleLayers.goTo(g, p.lat, p.lng, minZoom = null, animate = false) } }
        var last = withFrameNanos { it }
        while (playing) {
            val now = withFrameNanos { it }
            at = replay.advance(at, (now - last) / 1_000_000.0)
            last = now
            if (at >= replay.end) playing = false
        }
    }

    // An admin's diagnostic: every fix as a dot, grey where the route filter dropped it.
    val isAdmin = app.session.user.collectAsStateWithLifecycle().value?.isAdmin == true
    var showAll by rememberSaveable { mutableStateOf(false) }
    val allShown = showAll && isAdmin
    LaunchedEffect(style, gMap, all, route, allShown) {
        val kept = drawingRoute(route).mapTo(HashSet()) { it.id }
        style?.let { MapLayers.setAllPoints(it, if (allShown) all else emptyList(), kept) }
        gMap?.let { GoogleLayers.setAllPoints(it, if (allShown) all else emptyList(), kept) }
    }
    // The halt the vehicle is standing in right now (index into `stops`, -1 for none): its map badge would sit
    // under the car and peek out from behind it, so it is left off the map while the car is there. The car's
    // own small P badge stands for it (set below, once the replay's position is known).
    var hiddenHalt by remember(route, stops) { mutableIntStateOf(-1) }
    LaunchedEffect(style, gMap, route, stops, lowZoom, hiddenHalt) {
        if (style == null && gMap == null) return@LaunchedEffect
        val shown = if (hiddenHalt in stops.indices) stops.filterIndexed { i, _ -> i != hiddenHalt } else stops
        // The line skips weak-satellite fixes, impossible jumps and the drift around a
        // halt (drawingRoute); replay, distance and stops keep the full cleaned route.
        val radius = haltClusterRadius(if (lowZoom) 0.0 else HALT_CLUSTER_ZOOM)
        style?.let { MapLayers.setRoute(it, drawingRoute(route), shown, radius) }
        // Google's badges keep their indexes into the full day, so a tap opens the right halt
        // even while the one under the car is left off.
        gMap?.let { GoogleLayers.setRoute(it, drawingRoute(route), stops, radius, hidden = hiddenHalt) }
    }
    // Fitting the route is separate from redrawing the halts: merging or splitting the halt badges
    // as the viewer crosses a zoom level must never move the camera (it used to re-fit and zoom out).
    LaunchedEffect(style, gMap, route, stops) {
        // Opened from the Vehicles or the History tab, the camera goes to the vehicle itself at street
        // level: where it is now today, where it ended up on a past day. (The route stays drawn, and the
        // focus button / maximize give the wider view.)
        val last = route.lastOrNull() ?: return@LaunchedEffect
        val m = map
        if (style != null && m != null) MapLayers.fit(m, listOf(LatLng(last.latitude, last.longitude)), padding)
        gMap?.let { GoogleLayers.fit(it, listOf(LatLng(last.latitude, last.longitude)), padding) }
    }

    // The day's top speed: marked on the route, and its stat jumps the
    // replay there. Over the cleaned route, as the server's report is.
    val topIndex = remember(route) { topSpeedIndex(route) }
    // Once per day loaded, not on every replay frame.
    val distanceKm = remember(route) { trackDistanceKm(route) }
    val haltCount = remember(stops) { stops.count { it.isHalt } }
    // A day spent parked has no top speed to mark.
    val topFix = topIndex?.let { route[it] }?.takeIf { (it.speedKmh ?: 0) > 0 }

    val overspeedLimit by app.alerts.speedLimitKmh.collectAsStateWithLifecycle()
    // Timeline titles, translated here (the list is built outside composition).
    val evDrive = tr("native.replay.ev.drive", "Driving segment")
    val evOver = tr("native.replay.ev.overspeed", "Overspeed event")
    val evParkStart = tr("native.replay.ev.parkStart", "Parking halt started")
    val evParkEnd = tr("native.replay.ev.parkEnd", "Parking halt ended")
    val evBegan = tr("native.replay.ev.began", " · began ")
    val replayEvents = remember(route, stops, overspeedLimit, evDrive) {
        buildList {
            var movingStart = -1
            var highStart = -1
            var highPeak = -1
            route.forEachIndexed { index, fix ->
                val moving = (fix.speedKmh ?: 0) > 0
                if (moving && movingStart < 0) movingStart = index
                if (!moving && movingStart >= 0) {
                    val first = route[movingStart]
                    val last = route[index - 1]
                    add(ReplayTimelineEvent(first.time(), evDrive, formatClock(first.time()) + " – " + formatClock(last.time()), movingStart, "DRIVE", Color(0xFF2563EB)))
                    movingStart = -1
                }
                val over = (fix.speedKmh ?: 0) > overspeedLimit
                if (over) {
                    if (highStart < 0) { highStart = index; highPeak = index }
                    else if ((fix.speedKmh ?: 0) > (route[highPeak].speedKmh ?: 0)) highPeak = index
                } else if (highStart >= 0) {
                    val peak = route[highPeak]
                    add(ReplayTimelineEvent(peak.time(), evOver, formatSpeed(peak.speedKmh) + evBegan + formatClock(route[highStart].time()), highPeak, "SPEED", TOP_SPEED_RED))
                    highStart = -1
                    highPeak = -1
                }
            }
            if (movingStart >= 0) {
                val first = route[movingStart]
                val last = route.last()
                add(ReplayTimelineEvent(first.time(), evDrive, formatClock(first.time()) + " – " + formatClock(last.time()), movingStart, "DRIVE", Color(0xFF2563EB)))
            }
            if (highStart >= 0) {
                val peak = route[highPeak]
                add(ReplayTimelineEvent(peak.time(), evOver, formatSpeed(peak.speedKmh) + evBegan + formatClock(route[highStart].time()), highPeak, "SPEED", TOP_SPEED_RED))
            }
            stops.filter { it.isHalt }.forEach { stop ->
                val startIndex = route.indexOfFirst { !it.time().isBefore(stop.from) }.let { if (it < 0) 0 else it }
                val endIndex = route.indexOfLast { !it.time().isAfter(stop.shownEnd) }.coerceAtLeast(startIndex)
                add(ReplayTimelineEvent(stop.from, evParkStart, formatDurationMin(stop.minutes), startIndex, "PARK", Color(0xFF2563EB)))
                add(ReplayTimelineEvent(stop.shownEnd, evParkEnd, formatDurationMin(stop.minutes), endIndex, "RESUME", Color(0xFF0D9488)))
            }
        }.distinctBy { Triple(it.time, it.tag, it.fixIndex) }.sortedBy { it.time }
    }
    val topLabel = topFix?.let { tr("native.topSpeed.mark", "Top {speed}", "speed" to formatSpeed(it.speedKmh)) }.orEmpty()
    LaunchedEffect(style, gMap, topFix, topLabel) {
        style?.let { MapLayers.setTopSpeed(it, topFix, topLabel) }
        gMap?.let { GoogleLayers.setTopSpeed(it, topFix, topLabel) }
    }

    fun showTopSpeed() {
        val i = topIndex ?: return
        playing = false
        at = i.toDouble()
        val f = route[i]
        map?.let { m ->
            m.animateCamera(CameraUpdateFactory.newLatLngZoom(LatLng(f.latitude, f.longitude), maxOf(m.cameraPosition.zoom, 15.0)), 600)
        }
        gMap?.let { GoogleLayers.goTo(it, f.latitude, f.longitude, minZoom = 15f, animate = true) }
    }

    val vehicleType = app.fleet.devices.collectAsStateWithLifecycle().value.firstOrNull { it.deviceId == deviceId }?.icon ?: "car"
    // Today, on a vehicle that is reporting now: the marker blinks even when it is standing still.
    val liveNow = date == today && app.fleet.devices.collectAsStateWithLifecycle().value
        .firstOrNull { it.deviceId == deviceId }?.let { statusOf(it.lastSeen) == DeviceStatus.LIVE } == true
    // The replay marker is drawn over the map (ReplayMarker): where it sits
    // on screen and which way it faces, updated here as the replay advances
    // or the camera moves. Read only in layout and drawing, so a playing
    // frame never recomposes the page.
    var headPos by remember { mutableStateOf<Offset?>(null) }
    var headTurn by remember { mutableFloatStateOf(0f) }
    var cameraMoves by remember { mutableIntStateOf(0) }
    // A pinch or drag in progress: the replay stops following until the map settles, so moving the
    // camera every frame does not cancel the viewer's zoom.
    var userCamera by remember { mutableStateOf(false) }
    val speedLabel by remember(replay, liveNow) {
        derivedStateOf {
            // The speed rides on the vehicle while it moves: through a replay (or
            // scrubbing back from the end) the fix being played, and on its latest
            // position only while it reports now. Standing still shows nothing.
            val fix = if (playing || at < replay.end - 1e-6) {
                replay.point(at)?.let { route.getOrNull(it.fixIndex) }
            } else {
                route.lastOrNull()?.takeIf { liveNow }
            }
            fix?.speedKmh?.takeIf { it > 0 }?.let { formatSpeed(it) }.orEmpty()
        }
    }
    // The vehicle reads 0 km/h here: it is at a halt, whose P pin lies under the car.
    val parkedHere by remember(replay) {
        derivedStateOf { replay.point(at)?.let { route.getOrNull(it.fixIndex) }?.let { (it.speedKmh ?: 0) == 0 } == true }
    }
    // Which halt that is: the one whose time span holds the fix the vehicle is on.
    val headHalt by remember(replay, stops) {
        derivedStateOf {
            if (!parkedHere) {
                -1
            } else {
                val t = replay.point(at)?.let { route.getOrNull(it.fixIndex) }?.time()
                if (t == null) -1 else stops.indexOfFirst { it.isHalt && !t.isBefore(it.from) && !t.isAfter(it.to) }
            }
        }
    }
    LaunchedEffect(headHalt) { hiddenHalt = headHalt }
    LaunchedEffect(map, replay) {
        val m = map ?: return@LaunchedEffect
        var facing: Float? = null
        snapshotFlow { Triple(at, playing, cameraMoves) }.collect { (a, p, _) ->
            val point = replay.point(a)
            if (point == null) {
                headPos = null
                return@collect
            }
            val here = LatLng(point.lat, point.lng)
            // Playing: the map follows the vehicle every frame, as it always
            // did, and the vehicle stays centred. Same frame, so they never
            // drift apart.
            if (p && !userCamera) m.moveCamera(CameraUpdateFactory.newLatLng(here))
            val xy = m.projection.toScreenLocation(here)
            headPos = Offset(xy.x, xy.y)
            // Turn towards each new segment's heading over a few frames
            // instead of snapping, so GPS wobble does not shake the vehicle.
            val target = ((point.bearing ?: facing?.toDouble() ?: 0.0) - m.cameraPosition.bearing).toFloat()
            val f = facing
            // Driving on live (gliding) turns as gently as a replay does.
            facing = if (f == null || !(p || gliding)) target else f + shortestTurn(f, target) * 0.2f
            headTurn = facing ?: 0f
        }
    }
    // The same on Google's map.
    LaunchedEffect(gMap, replay) {
        val g = gMap ?: return@LaunchedEffect
        var facing: Float? = null
        snapshotFlow { Triple(at, playing, cameraMoves) }.collect { (a, p, _) ->
            val point = replay.point(a)
            if (point == null) {
                headPos = null
                return@collect
            }
            if (p && !userCamera) GoogleLayers.goTo(g, point.lat, point.lng, minZoom = null, animate = false)
            val xy = runCatching { g.projection.toScreenLocation(GLatLng(point.lat, point.lng)) }.getOrNull() ?: return@collect
            headPos = Offset(xy.x.toFloat(), xy.y.toFloat())
            val target = ((point.bearing ?: facing?.toDouble() ?: 0.0) - g.cameraPosition.bearing).toFloat()
            val f = facing
            // Driving on live (gliding) turns as gently as a replay does.
            facing = if (f == null || !(p || gliding)) target else f + shortestTurn(f, target) * 0.2f
            headTurn = facing ?: 0f
        }
    }

    // Maximized: the map alone, edge to edge -- the app's top bar, the day
    // picker and the figures out of the way, the map's own buttons and the
    // replay over it. Back restores.
    var maximized by rememberSaveable { mutableStateOf(false) }
    DisposableEffect(maximized) {
        app.immersive.value = maximized
        onDispose { app.immersive.value = false }
    }
    BackHandler(enabled = maximized) { maximized = false }

    // The server's figures for the day (the Reports page's rules), beside
    // the ones the route gives at once.
    var tripFigures by remember { mutableStateOf<DeviceReport?>(null) }
    var drivingFigures by remember { mutableStateOf<DeviceDriving?>(null) }
    // The driving figures only for an account an admin switched the report on for.
    val canDriving = app.session.user.collectAsStateWithLifecycle().value?.canUseDriving == true
    LaunchedEffect(deviceId, day, canDriving) {
        tripFigures = null
        drivingFigures = null
        val window = dayWindow(date)
        coroutineScope {
            val t = async { quietly { app.api.tripReport(window.since, window.until) } }
            val d = async { if (canDriving) quietly { app.api.drivingReport(window.since, window.until, app.alerts.speedLimitKmh.value) } else null }
            tripFigures = t.await()?.devices?.firstOrNull { it.deviceId == deviceId }
            drivingFigures = d.await()?.devices?.firstOrNull { it.deviceId == deviceId }
        }
    }
    val movingMinutes = tripFigures?.runningMinutes ?: remember(route) {
        route.zipWithNext().sumOf { (from, to) ->
            if ((from.speedKmh ?: 0) > 0) Duration.between(from.time(), to.time()).toMillis().coerceAtLeast(0) / 60_000.0 else 0.0
        }
    }
    val idleMinutes = remember(stops) { stops.filter { it.isHalt }.sumOf { it.minutes } }
    val averageSpeed = if (movingMinutes > 0) distanceKm / (movingMinutes / 60.0) else 0.0
    val movingFixes = remember(route) { route.filter { (it.speedKmh ?: 0) > 0 } }
    val haltedMinutes = remember(stops) { stops.filter { it.isHalt }.sumOf { it.minutes } }

    // Map-first replay workspace: keep the map full-height and float controls over it.
    // The map's own compass and logo stay clear of the top row, the button column and the replay card.
    val density = LocalDensity.current
    val topInsetPx = with(density) { TOP_ROW_SPACE.roundToPx() }
    val rightInsetPx = with(density) { 56.dp.roundToPx() }
    var panelPx by remember { mutableIntStateOf(with(density) { 160.dp.roundToPx() }) }
    LaunchedEffect(gMap, panelPx) { gMap?.setPadding(0, topInsetPx, rightInsetPx, panelPx) }
    LaunchedEffect(map, panelPx) {
        map?.uiSettings?.setLogoMargins(16, 16, 16, panelPx + 16)
        map?.uiSettings?.setAttributionMargins(200, 16, 16, panelPx + 16)
    }
    Column(Modifier.fillMaxSize()) {
        Box(Modifier.fillMaxWidth().weight(1f).clipToBounds()) {
            if (google) {
                GoogleMapView(
                    Modifier.fillMaxSize(),
                    stylePicker = false,
                    loading = fixes == null && error == null,
                    // A tap on a halt badge opens its card (a merged one lists its halts); elsewhere closes it.
                    onMarkerClick = { tag ->
                        val halt = tag as? GoogleLayers.HaltTag
                        if (halt != null && halt.members.size > 1) {
                            selectedStop = null
                            clusterStops = halt.members
                        } else {
                            clusterStops = emptyList()
                            selectedStop = halt?.stop
                        }
                    },
                    onMapClick = {
                        clusterStops = emptyList()
                        selectedStop = null
                    },
                    // The replay marker follows the map as it pans and zooms.
                    // (While playing it is the replay that moves the camera.)
                    onCameraMoveStarted = { byGesture -> if (byGesture) userCamera = true },
                    onCameraMove = { if (!playing || userCamera) cameraMoves++ },
                    onCameraIdle = {
                        userCamera = false
                        cameraMoves++
                        gMap?.let { lowZoom = it.cameraPosition.zoom < HALT_CLUSTER_ZOOM }
                    },
                ) { ready ->
                    lowZoom = ready.cameraPosition.zoom < HALT_CLUSTER_ZOOM
                    ready.setPadding(0, topInsetPx, rightInsetPx, panelPx)
                    gMap = ready
                }
            } else MapLibreView(Modifier.fillMaxSize(), stylePicker = false, loading = fixes == null && error == null) { readyMap, readyStyle ->
                MapLayers.addImages(context, readyStyle)
                MapLayers.addDay(readyStyle)
                // Tap a halt dot for its details (registered once per map).
                if (map !== readyMap) {
                    // The replay marker follows the map as it pans and zooms.
                    // (While playing it is the replay that moves the camera.)
                    readyMap.addOnCameraMoveStartedListener { reason ->
                        if (reason == org.maplibre.android.maps.MapLibreMap.OnCameraMoveStartedListener.REASON_API_GESTURE) userCamera = true
                    }
                    readyMap.addOnCameraMoveListener { if (!playing || userCamera) cameraMoves++ }
                    readyMap.addOnCameraIdleListener {
                        userCamera = false
                        cameraMoves++
                        lowZoom = readyMap.cameraPosition.zoom < HALT_CLUSTER_ZOOM
                    }
                    readyMap.addOnMapClickListener { point ->
                        val screen = readyMap.projection.toScreenLocation(point)
                        val hit = runCatching { readyMap.queryRenderedFeatures(screen, MapLayers.STOPS, MapLayers.STOPS_LONG) }.getOrNull()?.firstOrNull()
                        val members = hit?.getStringProperty("members")?.split(",")?.mapNotNull { it.toIntOrNull() }.orEmpty()
                        if (members.size > 1) {
                            // A merged badge: list its halts; a row opens that halt's card.
                            selectedStop = null
                            clusterStops = members
                        } else {
                            clusterStops = emptyList()
                            selectedStop = hit?.getNumberProperty("stop")?.toInt()
                        }
                        hit != null
                    }
                }
                readyMap.uiSettings.setCompassMargins(16, topInsetPx, rightInsetPx, 16)
                readyMap.uiSettings.setLogoMargins(16, 16, 16, panelPx + 16)
                readyMap.uiSettings.setAttributionMargins(200, 16, 16, panelPx + 16)
                map = readyMap
                style = readyStyle
            }
            if (route.isNotEmpty()) ReplayMarker(vehicleType, { headPos }, { headTurn }, { speedLabel }, live = liveNow, parked = { parkedHere })


            // The map's buttons: focus on the vehicle (where the replay is, or where it is now), and maximize.
            val allPointsLabel = tr("native.map.allPoints", "Show all points")
            // The map's buttons, one even column under the top row.
            Column(Modifier.align(Alignment.TopEnd).padding(top = TOP_ROW_SPACE, end = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                if (route.isNotEmpty()) {
                    GlassButton(
                        onClick = {
                            val p = replay.point(at) ?: return@GlassButton
                            map?.let { m -> m.animateCamera(CameraUpdateFactory.newLatLngZoom(LatLng(p.lat, p.lng), maxOf(m.cameraPosition.zoom, 16.0)), 600) }
                            gMap?.let { GoogleLayers.goTo(it, p.lat, p.lng, minZoom = 16f, animate = true) }
                        },
                    ) { Icon(FocusIcon, contentDescription = tr("native.map.focus", "Focus on vehicle"), modifier = Modifier.size(20.dp)) }
                }
                MapLayersButton()
                // Zoom in / out, one rounded group as in the design.
                Surface(Modifier.width(mapButtonSize()), shape = RoundedCornerShape(50), color = MaterialTheme.colorScheme.surface.copy(alpha = 0.55f), contentColor = MaterialTheme.colorScheme.primary, border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.25f))) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        IconButton(modifier = Modifier.size(mapButtonSize()), onClick = {
                            // While playing the camera moves every frame and would cut an animation short: step at once.
                            if (playing) map?.moveCamera(CameraUpdateFactory.zoomIn()) else map?.animateCamera(CameraUpdateFactory.zoomIn(), 250)
                            if (playing) gMap?.moveCamera(com.google.android.gms.maps.CameraUpdateFactory.zoomIn()) else gMap?.animateCamera(com.google.android.gms.maps.CameraUpdateFactory.zoomIn())
                        }) { Icon(Icons.Default.Add, contentDescription = tr("native.map.zoomIn", "Zoom in"), modifier = Modifier.size(20.dp)) }
                        HorizontalDivider(Modifier.width(24.dp))
                        IconButton(modifier = Modifier.size(mapButtonSize()), onClick = {
                            if (playing) map?.moveCamera(CameraUpdateFactory.zoomOut()) else map?.animateCamera(CameraUpdateFactory.zoomOut(), 250)
                            if (playing) gMap?.moveCamera(com.google.android.gms.maps.CameraUpdateFactory.zoomOut()) else gMap?.animateCamera(com.google.android.gms.maps.CameraUpdateFactory.zoomOut())
                        }) { Text("−", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold) }
                    }
                }
                if (isAdmin && all.isNotEmpty()) {
                    GlassButton(
                        onClick = { showAll = !showAll },
                        selected = showAll,
                        modifier = Modifier.semantics { contentDescription = allPointsLabel },
                    ) { Text("•••", fontWeight = FontWeight.Bold) }
                }
                GlassButton(onClick = { maximized = !maximized }) {
                    Icon(
                        if (maximized) CollapseIcon else ExpandIcon,
                        contentDescription = if (maximized) tr("native.map.restore", "Restore the page") else tr("native.map.maximize", "Maximize the map"),
                        modifier = Modifier.size(20.dp),
                    )
                }
            }
            // The top row: back on the left, the day in the middle, the vehicle's details on the right.
            Row(
                Modifier.align(Alignment.TopCenter).fillMaxWidth().padding(horizontal = 8.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                GlassButton(onClick = onBack) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = tr("native.a11y.back", "Back"), modifier = Modifier.size(20.dp))
                }
                Box(Modifier.weight(1f).padding(horizontal = 6.dp), contentAlignment = Alignment.Center) {
                    DayPill(date, today, { day = it.toString() })
                }
                GlassButton(onClick = onDetailsOpen) {
                    Icon(Icons.Default.Info, contentDescription = tr("native.a11y.vehicleDetails", "Vehicle details"), modifier = Modifier.size(20.dp))
                }
            }
            if (clusterStops.isNotEmpty() && selectedStop == null) {
                HaltListCard(
                    clusterStops.mapNotNull { i -> stops.getOrNull(i)?.let { i to it } },
                    Modifier.align(Alignment.TopCenter).padding(top = TOP_ROW_SPACE, end = 48.dp),
                    onPick = { selectedStop = it },
                ) { clusterStops = emptyList() }
            }
            stops.getOrNull(selectedStop ?: -1)?.let { stop ->
                HaltCard(app.fleet.labelFor(deviceId), stop, Modifier.align(Alignment.TopCenter).padding(top = TOP_ROW_SPACE, end = 48.dp)) { selectedStop = null }
            }
            when {
                error != null -> Text(error!!, color = MaterialTheme.colorScheme.error, modifier = Modifier.align(Alignment.Center).padding(16.dp))
                fixes == null -> Unit // the map shows the loading mark
                all.isEmpty() -> Card(Modifier.align(Alignment.Center)) {
                    Text(tr("native.day.empty", "No positions on {date}.", "date" to formatDate(date)), modifier = Modifier.padding(16.dp))
                }
            }

            if (route.size >= 2) {
                // Read through derived states that change a few times a second
                // (a new fix, a visible slider step), not on every frame.
                val shownIndex by remember(replay) { derivedStateOf { replay.point(at)?.fixIndex } }
                val sliderValue by remember(replay) {
                    derivedStateOf { if (replay.end <= 0) 0f else (Math.round(at / replay.end * 500) / 500.0 * replay.end).toFloat() }
                }
                val shownFix = shownIndex?.let { route.getOrNull(it) }
                val shareTrip: () -> Unit = {
                                val name = app.fleet.labelFor(deviceId)
                                val lines = mutableListOf<String>()
                                lines += name + " · Trip replay"
                                lines += "Date: " + formatDate(date)
                                lines += "Distance: " + formatDistanceKm(distanceKm)
                                lines += "Moving: " + formatDurationMin(movingMinutes)
                                lines += "Idle: " + formatDurationMin(idleMinutes.toDouble())
                                lines += "Halts: " + haltCount
                                lines += "Maximum speed: " + formatSpeed(topFix?.speedKmh)
                                lines += "Average speed: " + String.format(java.util.Locale.getDefault(), "%.1f km/h", averageSpeed)
                                replayEvents.forEach { lines += formatClock(it.time) + " · " + it.title + " · " + it.detail }
                                shownFix?.let { lines += "Current position: " + mapsLink(it.latitude, it.longitude) }
                                shareText(context, name + " · Trip replay", lines.joinToString("\n"))
                            }
                val index = shownIndex
                val halted = remember(route, index) { index?.let { haltedMinutesAt(route, it, dayWindow(date).since) } }
                // The replay, floating over the bottom of the map: play, title, speed, share and
                // collapse with the slider; the moment shown (to the second) always; the tabs when expanded.
                Card(
                    Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(horizontal = 8.dp, vertical = 10.dp)
                        .onSizeChanged { panelPx = it.height + with(density) { 10.dp.roundToPx() } },
                    shape = RoundedCornerShape(28.dp),
                    elevation = CardDefaults.cardElevation(defaultElevation = 0.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface.copy(alpha = 0.72f)),
                    border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.25f)),
                ) {
                    Column(
                        Modifier.animateContentSize().padding(start = 14.dp, end = 14.dp, top = 2.dp, bottom = 12.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        // The handle: a tall strip to tap or drag (up opens, down closes).
                        Box(
                            Modifier.fillMaxWidth().height(22.dp)
                                .clickable { replayExpanded = !replayExpanded }
                                .pointerInput(Unit) {
                                    detectVerticalDragGestures(
                                        onVerticalDrag = { change, amount -> change.consume(); replayDrag += amount },
                                        onDragEnd = {
                                            if (replayDrag < -36f) replayExpanded = true
                                            if (replayDrag > 36f) replayExpanded = false
                                            replayDrag = 0f
                                        },
                                        onDragCancel = { replayDrag = 0f },
                                    )
                                },
                            contentAlignment = Alignment.Center,
                        ) {
                            Box(Modifier.width(44.dp).height(4.dp).clip(RoundedCornerShape(50)).background(MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.35f)))
                        }
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            FilledIconButton(onClick = { playing = !playing }, modifier = Modifier.size(mapButtonSize() + 6.dp)) {
                                if (playing) Text("❚❚", fontWeight = FontWeight.Bold, style = MaterialTheme.typography.labelLarge)
                                else Icon(Icons.Default.PlayArrow, contentDescription = tr("native.a11y.play", "Play"), modifier = Modifier.size(24.dp))
                            }
                            Column(Modifier.weight(1f)) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    // The vehicle: its small picture and name (or number).
                                    Image(
                                        painterResource(MapLayers.vehicleArt(vehicleType)),
                                        contentDescription = null,
                                        modifier = Modifier.size(20.dp),
                                    )
                                    Spacer(Modifier.width(6.dp))
                                    Text(
                                        app.fleet.labelFor(deviceId),
                                        style = MaterialTheme.typography.labelLarge,
                                        fontWeight = FontWeight.SemiBold,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.weight(1f),
                                    )
                                    SpeedMenu(speed) { speed = it }
                                    IconButton(onClick = shareTrip, modifier = Modifier.size(mapButtonSize())) { Icon(Icons.Default.Share, modifier = Modifier.size(20.dp), contentDescription = tr("native.replay.share", "Share trip report")) }
                                    IconButton(onClick = { replayExpanded = !replayExpanded }, modifier = Modifier.size(mapButtonSize())) {
                                        Icon(
                                            if (replayExpanded) Icons.Default.KeyboardArrowDown else Icons.Default.KeyboardArrowUp,
                                            contentDescription = if (replayExpanded) tr("native.replay.collapse", "Collapse trip replay") else tr("native.replay.expand", "Expand trip replay"),
                                        )
                                    }
                                }
                                Slider(
                                    value = sliderValue,
                                    onValueChange = { at = it.toDouble(); playing = false },
                                    valueRange = 0f..replay.end.toFloat().coerceAtLeast(0.001f),
                                )
                            }
                        }
                        // The moment on screen: date and time to the second, speed, how long the replay takes.
                        Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Default.DateRange, contentDescription = null, modifier = Modifier.size(18.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                            Spacer(Modifier.width(6.dp))
                            Text(
                                shownFix?.let { formatDateTime(it.time()) } ?: formatDate(date),
                                style = MaterialTheme.typography.bodySmall,
                                maxLines = 1,
                                modifier = Modifier.weight(1f),
                            )
                            Text(
                                listOfNotNull(
                                    formatSpeed(shownFix?.speedKmh),
                                    halted?.takeIf { it >= 1 }?.let { tr("native.replay.halted", "halted {duration}", "duration" to formatDurationMin(it)) },
                                ).joinToString(" · "),
                                style = MaterialTheme.typography.bodySmall,
                                maxLines = 1,
                            )
                            Spacer(Modifier.width(12.dp))
                            Text(
                                tr("native.replay.takes", "replay ≈ {time}", "time" to formatSeconds(replay.durationSeconds)),
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1,
                            )
                        }
                        if (replayExpanded) {
                            // The views, as pills: the chosen one filled.
                            Surface(shape = RoundedCornerShape(50), color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.35f)) {
                                Row(Modifier.fillMaxWidth().padding(4.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                    listOf(
                                        Triple("summary", tr("native.replay.summary", "Summary"), Icons.Default.Info),
                                        Triple("timeline", tr("native.replay.timeline", "Timeline"), Icons.AutoMirrored.Filled.List),
                                        Triple("halts", tr("native.replay.halts", "Halts ({count})", "count" to haltCount.toString()), Icons.Default.Place),
                                    ).forEach { (key, label, icon) ->
                                        val on = replayTab == key
                                        Row(
                                            Modifier.weight(1f).clip(RoundedCornerShape(50))
                                                .background(if (on) MaterialTheme.colorScheme.primary else Color.Transparent)
                                                .clickable { replayTab = key }
                                                .padding(vertical = 8.dp),
                                            horizontalArrangement = Arrangement.Center,
                                            verticalAlignment = Alignment.CenterVertically,
                                        ) {
                                            val tint = if (on) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurfaceVariant
                                            Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(16.dp))
                                            Spacer(Modifier.width(4.dp))
                                            Text(label, color = tint, style = MaterialTheme.typography.labelMedium, fontWeight = if (on) FontWeight.Bold else FontWeight.Normal, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        }
                                    }
                                }
                            }
                        when (replayTab) {
                            "timeline" -> {
                                Column(
                                    Modifier.fillMaxWidth().heightIn(max = 220.dp).verticalScroll(rememberScrollState()),
                                    verticalArrangement = Arrangement.spacedBy(5.dp),
                                ) {
                                    replayEvents.forEach { event ->
                                        ReplayEventRow(event.title, event.detail, formatClock(event.time), event.tag, event.tint) {
                                            at = event.fixIndex.toDouble()
                                            playing = false
                                            if (event.tag == "PARK" || event.tag == "RESUME") {
                                                selectedStop = stops.indexOfFirst { it.isHalt && (it.from == event.time || it.shownEnd == event.time) }
                                            }
                                            route.getOrNull(event.fixIndex)?.let { fix ->
                                                map?.animateCamera(CameraUpdateFactory.newLatLngZoom(LatLng(fix.latitude, fix.longitude), 15.5), 450)
                                                gMap?.let { GoogleLayers.goTo(it, fix.latitude, fix.longitude, minZoom = 15.5f, animate = true) }
                                            }
                                        }
                                    }
                                    if (replayEvents.isEmpty()) Text(tr("native.replay.noEvents", "No journey events recorded."), style = MaterialTheme.typography.labelSmall)
                                }
                            }
                            "halts" -> {
                                LazyRow(
                                    Modifier.fillMaxWidth().height(54.dp),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                ) {
                                    items(stops.filter { it.isHalt }) { stop ->
                                        Surface(
                                            onClick = {
                                                val index = route.indexOfFirst { !it.time().isBefore(stop.from) }.let { if (it < 0) 0 else it }
                                                at = index.toDouble()
                                                playing = false
                                                selectedStop = stops.indexOf(stop)
                                                route.getOrNull(index)?.let { fix ->
                                                    map?.animateCamera(CameraUpdateFactory.newLatLngZoom(LatLng(fix.latitude, fix.longitude), 15.5), 450)
                                                    gMap?.let { GoogleLayers.goTo(it, fix.latitude, fix.longitude, minZoom = 15.5f, animate = true) }
                                                }
                                            },
                                            shape = RoundedCornerShape(12.dp),
                                            color = MaterialTheme.colorScheme.surfaceVariant,
                                        ) {
                                            Column(Modifier.padding(horizontal = 10.dp, vertical = 6.dp)) {
                                                Text(formatClock(stop.from), style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold)
                                                Text(formatDurationMin(stop.minutes), style = MaterialTheme.typography.labelSmall)
                                            }
                                        }
                                    }
                                    if (stops.none { it.isHalt }) item { Text(tr("native.replay.noHalts", "No halts recorded"), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                                }
                            }
                            else -> {
                                Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly) {
                                        ReplayMetric(tr("report.kpi.distance", "Distance"), formatDistanceKm(distanceKm))
                                        ReplayMetric(tr("native.replay.moving", "Moving"), formatDurationMin(movingMinutes))
                                        ReplayMetric(tr("native.replay.idle", "Idle"), formatDurationMin(idleMinutes.toDouble()))
                                    }
                                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly) {
                                        ReplayMetric(tr("native.replay.maxSpeed", "Max speed"), formatSpeed(topFix?.speedKmh))
                                        ReplayMetric(tr("native.replay.avgSpeed", "Avg speed"), String.format(java.util.Locale.getDefault(), "%.1f km/h", averageSpeed))
                                        ReplayMetric(tr("report.kpi.halts", "Halts"), haltCount.toString())
                                    }
                                }
                            }
                        }
                        }
                    }
                }
            }
        }
    }
}

private data class ReplayTimelineEvent(
    val time: Instant,
    val title: String,
    val detail: String,
    val fixIndex: Int,
    val tag: String,
    val tint: Color,
)

@Composable
private fun ReplayEventRow(
    title: String,
    detail: String,
    time: String,
    tag: String,
    tint: Color,
    onClick: () -> Unit,
) {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp))
            .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.55f))
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(tag, color = tint, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.labelSmall)
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold)
            Text(detail, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Text(time, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Medium)
    }
}

/** Compact metric used by the native replay tabs. */
@Composable
private fun ReplayMetric(label: String, value: String) {
    Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.padding(vertical = 5.dp)) {
        Text(value, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold)
        Text(label, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** One figure of the day, in the strip above the map. */
private data class Figure(
    val label: String,
    val value: String,
    val hint: String? = null,
    val color: Color = Color.Unspecified,
    val onClick: () -> Unit,
)

/** The day's figures side by side, to swipe, with the full report at the end. */
@Composable
private fun SummaryStrip(figures: List<Figure>, onReport: () -> Unit) {
    LazyRow(
        Modifier.fillMaxWidth().padding(bottom = 8.dp),
        contentPadding = PaddingValues(horizontal = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        items(figures) { f -> Stat(f.label, f.value, Modifier.width(112.dp), hint = f.hint, valueColor = f.color, onClick = f.onClick) }
        item {
            FilledTonalIconButton(onClick = onReport) {
                Icon(Icons.AutoMirrored.Filled.List, contentDescription = tr("native.report.short", "Report"))
            }
        }
    }
}

/** The replay's speed, one button opening the choices -- instead of a row of chips taking a line of the map. */
@Composable
private fun SpeedMenu(speed: Int, onPick: (Int) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        // A pill with the value and a chevron, so it reads as a dropdown and not as plain text.
        Row(
            Modifier
                .clip(RoundedCornerShape(50))
                .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.5f))
                .clickable { open = true }
                .padding(start = 10.dp, end = 4.dp, top = 4.dp, bottom = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("${speed}×", fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.labelLarge)
            Icon(Icons.Default.ArrowDropDown, contentDescription = null, modifier = Modifier.size(20.dp))
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            REPLAY_SPEEDS.forEach { s ->
                DropdownMenuItem(
                    text = { Text("${s}×", fontWeight = if (s == speed) FontWeight.Bold else FontWeight.Normal) },
                    onClick = { onPick(s); open = false },
                )
            }
        }
    }
}

/** The day on screen, as a see-through pill over the map; tap the date to pick another day. */
@Composable
private fun DayPill(date: LocalDate, today: LocalDate, onPick: (LocalDate) -> Unit, modifier: Modifier = Modifier) {
    val earliest = today.minusDays(MAX_DAYS_BACK)
    var open by remember { mutableStateOf(false) }
    Surface(
        modifier,
        shape = RoundedCornerShape(50),
        color = MaterialTheme.colorScheme.surface.copy(alpha = 0.55f),
        border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.25f)),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = { onPick(date.minusDays(1)) }, enabled = date > earliest, modifier = Modifier.size(36.dp)) {
                Icon(Icons.Default.KeyboardArrowLeft, contentDescription = tr("native.a11y.prevDay", "Previous day"))
            }
            Row(
                Modifier.clip(RoundedCornerShape(50)).clickable { open = true }.padding(horizontal = 4.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(Icons.Default.DateRange, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(6.dp))
                Text(
                    if (date == today) "${tr("report.period.today", "Today")} · ${formatDate(date)}" else formatDate(date),
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.primary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            IconButton(onClick = { onPick(date.plusDays(1)) }, enabled = date < today, modifier = Modifier.size(36.dp)) {
                Icon(Icons.Default.KeyboardArrowRight, contentDescription = tr("native.a11y.nextDay", "Next day"))
            }
        }
    }
    if (open) DayPickerDialog(date, earliest, today, onPick) { open = false }
}

/** A request whose answer is a bonus: null when it fails (cancellation still propagates). */
private suspend fun <T> quietly(block: suspend () -> T): T? = try {
    block()
} catch (e: CancellationException) {
    throw e
} catch (_: Exception) {
    null
}

@Composable
private fun DayPicker(date: LocalDate, today: LocalDate, onPick: (LocalDate) -> Unit) {
    var open by remember { mutableStateOf(false) }
    val earliest = today.minusDays(MAX_DAYS_BACK)
    Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        IconButton(onClick = { onPick(date.minusDays(1)) }, enabled = date > earliest) {
            Icon(Icons.Default.KeyboardArrowLeft, contentDescription = tr("native.a11y.prevDay", "Previous day"))
        }
        OutlinedButton(onClick = { open = true }, modifier = Modifier.weight(1f)) {
            Icon(Icons.Default.DateRange, contentDescription = null, modifier = Modifier.size(18.dp))
            Text(if (date == today) "  ${tr("report.period.today", "Today")} · ${formatDate(date)}" else "  ${formatDate(date)}")
        }
        IconButton(onClick = { onPick(date.plusDays(1)) }, enabled = date < today) {
            Icon(Icons.Default.KeyboardArrowRight, contentDescription = tr("native.a11y.nextDay", "Next day"))
        }
    }
    if (open) DayPickerDialog(date, earliest, today, onPick) { open = false }
}

/** The halts one merged badge stands for, oldest first; a row opens that halt's card. */
@Composable
internal fun HaltListCard(halts: List<Pair<Int, Stop>>, modifier: Modifier = Modifier, onPick: (Int) -> Unit, onClose: () -> Unit) {
    val total = halts.sumOf { it.second.minutes }
    val title = tr("native.halt.cluster", "{count} halts here · {duration} in all", "count" to halts.size.toString(), "duration" to formatDurationMin(total))
    Card(
        modifier.fillMaxWidth().padding(8.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface.copy(alpha = 0.94f)),
    ) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                TextButton(onClick = onClose) { Text("✕") }
            }
            halts.forEach { (index, stop) ->
                Row(
                    Modifier.fillMaxWidth().clickable { onPick(index) }.padding(vertical = 6.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Text("${formatClock(stop.from)} – ${formatClock(stop.shownEnd)}", style = MaterialTheme.typography.bodyMedium)
                    Text(formatDurationMin(stop.minutes), style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
                }
            }
        }
    }
}

/** One halt's details -- when, how long, where -- with a way to share them. */
@Composable
internal fun HaltCard(vehicle: String, stop: Stop, modifier: Modifier = Modifier, onClose: () -> Unit) {
    val context = LocalContext.current
    val app = context.applicationContext as com.gpstracking.nativeapp.App
    val from = stop.from
    val to = stop.shownEnd
    val place = stop.midpoint
    val coords = String.format(java.util.Locale.ENGLISH, "%.5f, %.5f", place.latitude, place.longitude)
    val link = mapsLink(place.latitude, place.longitude)
    val halted = tr("native.halt.title", "Halted {duration}", "duration" to formatDurationMin(stop.minutes))
    val period = "${formatDateTime(from)} – ${formatClock(to)}"
    Card(
        modifier.fillMaxWidth().padding(8.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface.copy(alpha = 0.94f)),
    ) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(halted, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                TextButton(onClick = onClose) { Text("✕") }
            }
            Text(period, style = MaterialTheme.typography.bodyMedium)
            placeName(app, place.latitude, place.longitude)?.let { address ->
                Text(address, style = MaterialTheme.typography.bodyMedium, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
            Text(coords, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Button(onClick = {
                shareText(context, "$vehicle · $halted", "$vehicle\n$halted\n$period\n$coords\n$link")
            }) {
                Icon(Icons.Default.Share, contentDescription = null, modifier = Modifier.size(18.dp))
                Text("  " + tr("native.halt.share", "Share"))
            }
        }
    }
}

/** The top-speed mark's red (MapLayers), so the figure and the dot read as one. */
private val TOP_SPEED_RED = Color(0xFFDC2626)

@Composable
private fun Stat(
    label: String,
    value: String,
    modifier: Modifier = Modifier,
    hint: String? = null,
    valueColor: Color = Color.Unspecified,
    onClick: () -> Unit,
) {
    Card(onClick = onClick, modifier = modifier) {
        Column(Modifier.padding(horizontal = 10.dp, vertical = 10.dp)) {
            Text(
                label.uppercase(),
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(value, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, color = valueColor, maxLines = 1)
            if (hint != null) {
                Text(hint, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
            }
        }
    }
}

private fun formatSeconds(seconds: Long): String = if (seconds < 60) "${seconds}s" else "${Math.round(seconds / 60.0)} min"

/** The signed turn from `from` to `to` in degrees, the short way round (-180..180]. */
private fun shortestTurn(from: Float, to: Float): Float {
    val d = ((to - from) % 360f + 540f) % 360f - 180f
    return if (d == -180f) 180f else d
}

/** Room the top row (back, day, details) takes over the map: 8 dp + 40 dp buttons + 8 dp + a gap. */
private val TOP_ROW_SPACE = 60.dp
