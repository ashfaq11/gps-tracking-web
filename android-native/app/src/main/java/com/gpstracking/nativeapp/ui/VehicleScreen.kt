package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.filled.DateRange
import androidx.compose.material.icons.filled.KeyboardArrowLeft
import androidx.compose.material.icons.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Slider
import androidx.compose.material3.SmallFloatingActionButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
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
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.core.ApiException
import com.gpstracking.core.Fix
import com.gpstracking.core.REPLAY_SPEEDS
import com.gpstracking.core.Replay
import com.gpstracking.core.Stop
import com.gpstracking.core.byFixTime
import com.gpstracking.core.cleanRoute
import com.gpstracking.core.dayWindow
import com.gpstracking.core.findStops
import com.gpstracking.core.formatClock
import com.gpstracking.core.formatDate
import com.gpstracking.core.formatDateTime
import com.gpstracking.core.formatDistanceKm
import com.gpstracking.core.formatDurationMin
import com.gpstracking.core.formatSpeed
import com.gpstracking.core.haltedMinutesAt
import com.gpstracking.core.time
import com.gpstracking.core.todayIst
import com.gpstracking.core.topSpeedIndex
import com.gpstracking.core.trackDistanceKm
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.ui.map.MapLayers
import com.gpstracking.nativeapp.ui.map.MapLibreView
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.maplibre.android.camera.CameraUpdateFactory
import org.maplibre.android.geometry.LatLng
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.maps.Style
import java.time.Instant
import java.time.LocalDate

/** How far back the date picker goes, as on the web. */
private const val MAX_DAYS_BACK = 90L

/**
 * One vehicle, one day: the route, its halts, and a replay of it. The same
 * rules as the web app's vehicle page -- see core/Replay.kt and Route.kt.
 */
@Composable
fun VehicleScreen(app: App, deviceId: String, initialDay: LocalDate?, showDetails: Boolean = false, onDetailsClosed: () -> Unit = {}) {
    if (showDetails) VehicleDetailsSheet(app, deviceId, onDetailsClosed)
    var showReport by remember { mutableStateOf(false) }
    var selectedStop by remember { mutableStateOf<Int?>(null) }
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

    // A new day replaces the load in flight (LaunchedEffect cancels it), so
    // an earlier day's answer can never land on top of the one picked.
    LaunchedEffect(deviceId, day) {
        fixes = null
        selectedStop = null
        route = emptyList()
        stops = emptyList()
        error = null
        try {
            val loaded = app.fleet.day(deviceId, date)
            // A busy tracker sends thousands of fixes a day: clean the route
            // and find the stops off the main thread, so the screen never
            // freezes (or trips Android's "isn't responding") while loading.
            val (cleaned, found) = withContext(Dispatchers.Default) {
                val w = dayWindow(date)
                cleanRoute(loaded) to findStops(loaded, since = w.since, until = w.until)
            }
            route = cleaned
            stops = found
            fixes = loaded
            // Today: keep following the vehicle. Each new fix from the live
            // socket joins the day, so the marker stays where the vehicle is
            // now instead of where it was when the page opened. Held back
            // while a replay plays, so the replay is not restarted under you.
            if (date == today) {
                var pending = emptyList<Fix>()
                app.fleet.liveFixes.collect { fix ->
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
            error = "Cannot reach the server. Check your internet connection."
        }
    }

    val all = fixes.orEmpty()
    var speed by rememberSaveable { mutableIntStateOf(60) }
    val replay = remember(route, speed) { Replay(route, speed) }
    var at by remember(route) { mutableDoubleStateOf(replay.end) }
    var playing by remember(route) { mutableStateOf(false) }
    LaunchedEffect(playing) { replayPlaying = playing }

    // Playback runs on display frames and advances by elapsed time, so the
    // marker slides along the line between fixes at any speed.
    LaunchedEffect(playing, replay) {
        if (!playing) return@LaunchedEffect
        if (at >= replay.end) at = 0.0
        map?.let { m ->
            replay.point(at)?.let { p ->
                m.moveCamera(CameraUpdateFactory.newLatLngZoom(LatLng(p.lat, p.lng), maxOf(m.cameraPosition.zoom, 15.0)))
            }
        }
        var last = withFrameNanos { it }
        while (playing) {
            val now = withFrameNanos { it }
            at = replay.advance(at, (now - last) / 1_000_000.0)
            last = now
            if (at >= replay.end) playing = false
        }
    }

    LaunchedEffect(style, route, stops) {
        val s = style ?: return@LaunchedEffect
        MapLayers.setRoute(s, route, stops)
        map?.let { m -> MapLayers.fit(m, route.map { LatLng(it.latitude, it.longitude) }, padding) }
    }

    // The day's top speed: marked on the route, and its stat jumps the
    // replay there. Over the cleaned route, as the server's report is.
    val topIndex = remember(route) { topSpeedIndex(route) }
    // Once per day loaded, not on every replay frame.
    val distanceKm = remember(route) { trackDistanceKm(route) }
    val haltCount = remember(stops) { stops.count { it.isHalt } }
    // A day spent parked has no top speed to mark.
    val topFix = topIndex?.let { route[it] }?.takeIf { (it.speedKmh ?: 0) > 0 }
    val topLabel = topFix?.let { tr("native.topSpeed.mark", "Top {speed}", "speed" to formatSpeed(it.speedKmh)) }.orEmpty()
    LaunchedEffect(style, topFix, topLabel) {
        val s = style ?: return@LaunchedEffect
        MapLayers.setTopSpeed(s, topFix, topLabel)
    }

    fun showTopSpeed() {
        val i = topIndex ?: return
        playing = false
        at = i.toDouble()
        val f = route[i]
        map?.let { m ->
            m.animateCamera(CameraUpdateFactory.newLatLngZoom(LatLng(f.latitude, f.longitude), maxOf(m.cameraPosition.zoom, 15.0)), 600)
        }
    }

    val vehicleType = app.fleet.devices.collectAsStateWithLifecycle().value.firstOrNull { it.deviceId == deviceId }?.icon ?: "car"
    // The replay marker is drawn over the map (ReplayMarker): where it sits
    // on screen and which way it faces, updated here as the replay advances
    // or the camera moves. Read only in layout and drawing, so a playing
    // frame never recomposes the page.
    var headPos by remember { mutableStateOf<Offset?>(null) }
    var headTurn by remember { mutableFloatStateOf(0f) }
    var cameraMoves by remember { mutableIntStateOf(0) }
    val speedLabel by remember(replay) {
        derivedStateOf {
            // The speed rides on the vehicle while a replay plays (or is
            // scrubbed back from the end); at rest on the latest position it
            // stays clean.
            if (playing || at < replay.end - 1e-6) {
                replay.point(at)?.let { route.getOrNull(it.fixIndex) }?.let { formatSpeed(it.speedKmh ?: 0) }.orEmpty()
            } else {
                ""
            }
        }
    }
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
            if (p) m.moveCamera(CameraUpdateFactory.newLatLng(here))
            val xy = m.projection.toScreenLocation(here)
            headPos = Offset(xy.x, xy.y)
            // Turn towards each new segment's heading over a few frames
            // instead of snapping, so GPS wobble does not shake the vehicle.
            val target = ((point.bearing ?: facing?.toDouble() ?: 0.0) - m.cameraPosition.bearing).toFloat()
            val f = facing
            facing = if (f == null || !p) target else f + shortestTurn(f, target) * 0.2f
            headTurn = facing ?: 0f
        }
    }

    // Not scrollable: a scrolling page would take the map's drag gestures.
    Column(Modifier.fillMaxSize()) {
        DayPicker(date, today, onPick = { day = it.toString() })

        Box(Modifier.fillMaxWidth().weight(1f).padding(horizontal = 12.dp).clipToBounds()) {
            MapLibreView(Modifier.fillMaxSize(), loading = fixes == null && error == null) { readyMap, readyStyle ->
                MapLayers.addImages(context, readyStyle)
                MapLayers.addDay(readyStyle)
                // Tap a halt dot for its details (registered once per map).
                if (map !== readyMap) {
                    // The replay marker follows the map as it pans and zooms.
                    // (While playing it is the replay that moves the camera.)
                    readyMap.addOnCameraMoveListener { if (!playing) cameraMoves++ }
                    readyMap.addOnCameraIdleListener { if (!playing) cameraMoves++ }
                    readyMap.addOnMapClickListener { point ->
                        val screen = readyMap.projection.toScreenLocation(point)
                        val hit = runCatching { readyMap.queryRenderedFeatures(screen, MapLayers.STOPS) }.getOrNull()?.firstOrNull()
                        selectedStop = hit?.getNumberProperty("stop")?.toInt()
                        hit != null
                    }
                }
                map = readyMap
                style = readyStyle
            }
            if (route.isNotEmpty()) ReplayMarker(vehicleType, { headPos }, { headTurn }, { speedLabel })
            // Focus: back to the vehicle -- where the replay is, or where it is now.
            if (route.isNotEmpty()) {
                SmallFloatingActionButton(
                    onClick = {
                        val p = replay.point(at) ?: return@SmallFloatingActionButton
                        map?.let { m -> m.animateCamera(CameraUpdateFactory.newLatLngZoom(LatLng(p.lat, p.lng), maxOf(m.cameraPosition.zoom, 16.0)), 600) }
                    },
                    modifier = Modifier.align(Alignment.TopEnd).padding(8.dp),
                ) { Icon(FocusIcon, contentDescription = tr("native.map.focus", "Focus on vehicle")) }
            }
            stops.getOrNull(selectedStop ?: -1)?.let { stop ->
                HaltCard(app.fleet.labelFor(deviceId), stop, Modifier.align(Alignment.BottomCenter)) { selectedStop = null }
            }
            when {
                error != null -> Text(error!!, color = MaterialTheme.colorScheme.error, modifier = Modifier.align(Alignment.Center).padding(16.dp))
                fixes == null -> CircularProgressIndicator(Modifier.align(Alignment.Center))
                all.isEmpty() -> Card(Modifier.align(Alignment.Center)) {
                    Text(tr("native.day.empty", "No positions on {date}.", "date" to formatDate(date)), modifier = Modifier.padding(16.dp))
                }
            }
        }

        if (route.size >= 2) {
            Card(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp)) {
                // Read through derived states that change a few times a second
                // (a new fix, a visible slider step), not on every frame.
                val shownIndex by remember(replay) { derivedStateOf { replay.point(at)?.fixIndex } }
                val sliderValue by remember(replay) {
                    derivedStateOf { if (replay.end <= 0) 0f else (Math.round(at / replay.end * 500) / 500.0 * replay.end).toFloat() }
                }
                val shownFix = shownIndex?.let { route.getOrNull(it) }
                Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        FilledIconButton(onClick = { playing = !playing }) {
                            if (playing) Text("❚❚", fontWeight = FontWeight.Bold) else Icon(Icons.Default.PlayArrow, contentDescription = "Play")
                        }
                        Slider(
                            value = sliderValue,
                            onValueChange = { at = it.toDouble(); playing = false },
                            valueRange = 0f..replay.end.toFloat().coerceAtLeast(0.001f),
                            modifier = Modifier.weight(1f).padding(start = 8.dp),
                        )
                        // Share where the vehicle is (or was, at this point of the replay).
                        IconButton(onClick = {
                            val f = shownFix ?: return@IconButton
                            val name = app.fleet.labelFor(deviceId)
                            val link = mapsLink(f.latitude, f.longitude)
                            shareText(
                                context,
                                name,
                                "$name\n${formatDateTime(f.time())} · ${formatSpeed(f.speedKmh ?: 0)}\n$link",
                            )
                        }) { Icon(Icons.Default.Share, contentDescription = tr("native.share.location", "Share location")) }
                    }
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        items(REPLAY_SPEEDS) { s ->
                            FilterChip(selected = speed == s, onClick = { speed = s }, label = { Text("${s}×") })
                        }
                    }
                    val index = shownIndex
                    if (index != null && shownFix != null) {
                        val fix = shownFix
                        val halted = remember(route, index) { haltedMinutesAt(route, index, dayWindow(date).since) }
                        Text(
                            listOfNotNull(
                                formatDateTime(fix.time()),
                                formatSpeed(fix.speedKmh),
                                halted?.takeIf { it >= 1 }?.let { tr("native.replay.halted", "halted {duration}", "duration" to formatDurationMin(it)) },
                            ).joinToString(" · "),
                            style = MaterialTheme.typography.bodyMedium,
                        )
                    }
                    Text(tr("native.replay.duration", "Replay takes about {time} at {speed}×", "time" to formatSeconds(replay.durationSeconds), "speed" to speed), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }

        if (all.isNotEmpty()) {
            // Top speed jumps to where it happened; the other figures and the
            // list button open the day's full report, shareable.
            Row(
                Modifier.fillMaxWidth().height(IntrinsicSize.Min).padding(start = 12.dp, end = 12.dp, bottom = 12.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Stat(tr("report.kpi.distance", "Distance"), formatDistanceKm(distanceKm), Modifier.weight(1f).fillMaxHeight()) { showReport = true }
                if (topFix != null) {
                    Stat(
                        tr("report.kpi.topSpeed", "Top speed"),
                        formatSpeed(topFix.speedKmh),
                        Modifier.weight(1f).fillMaxHeight(),
                        hint = tr("native.topSpeed.at", "at {time}", "time" to formatClock(topFix.time())),
                        valueColor = TOP_SPEED_RED,
                    ) { showTopSpeed() }
                }
                Stat(tr("report.kpi.halts", "Halts"), haltCount.toString(), Modifier.weight(1f).fillMaxHeight()) { showReport = true }
                FilledTonalIconButton(onClick = { showReport = true }) {
                    Icon(Icons.AutoMirrored.Filled.List, contentDescription = tr("native.report.short", "Report"))
                }
            }
        }
    }
}

@Composable
private fun DayPicker(date: LocalDate, today: LocalDate, onPick: (LocalDate) -> Unit) {
    var open by remember { mutableStateOf(false) }
    val earliest = today.minusDays(MAX_DAYS_BACK)
    Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        IconButton(onClick = { onPick(date.minusDays(1)) }, enabled = date > earliest) {
            Icon(Icons.Default.KeyboardArrowLeft, contentDescription = "Previous day")
        }
        OutlinedButton(onClick = { open = true }, modifier = Modifier.weight(1f)) {
            Icon(Icons.Default.DateRange, contentDescription = null, modifier = Modifier.size(18.dp))
            Text(if (date == today) "  ${tr("report.period.today", "Today")} · ${formatDate(date)}" else "  ${formatDate(date)}")
        }
        IconButton(onClick = { onPick(date.plusDays(1)) }, enabled = date < today) {
            Icon(Icons.Default.KeyboardArrowRight, contentDescription = "Next day")
        }
    }
    if (open) DayPickerDialog(date, earliest, today, onPick) { open = false }
}

/** One halt's details -- when, how long, where -- with a way to share them. */
@Composable
internal fun HaltCard(vehicle: String, stop: Stop, modifier: Modifier = Modifier, onClose: () -> Unit) {
    val context = LocalContext.current
    val from = stop.fixes.first().time()
    val to = from.plusSeconds((stop.minutes * 60).toLong())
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
