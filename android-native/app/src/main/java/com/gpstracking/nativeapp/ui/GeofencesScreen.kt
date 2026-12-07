package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Slider
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.core.GeoPoint
import com.gpstracking.core.Geofence
import com.gpstracking.core.GeofenceEvent
import com.gpstracking.core.GeofenceIn
import com.gpstracking.core.todayIst
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.ui.map.MapLayers
import com.gpstracking.nativeapp.ui.map.MapLibreView
import com.gpstracking.nativeapp.ui.map.GoogleLayers
import com.gpstracking.nativeapp.ui.map.GoogleMapView
import com.gpstracking.nativeapp.ui.map.useGoogleMap
import com.google.android.gms.maps.GoogleMap
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.maplibre.android.geometry.LatLng
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.maps.Style
import java.time.LocalDate

/** Radius steps, as on the web: 50 m up to 50 km. */
private val RADIUS_STEPS = listOf(50, 100, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 5000, 10000, 20000, 30000, 40000, 50000)

/** The most crossings one look at the alerts reads (the API's own cap). */
private const val CROSSINGS = 500

/**
 * The account's geofences -- add, edit, delete -- and their alerts: every
 * crossing in a chosen period or on a picked day (the Reports chips),
 * date by date, each showable on the map and shareable.
 */
@Composable
fun GeofencesScreen(app: App, onEdit: (Long?) -> Unit) {
    var fences by remember { mutableStateOf<List<Geofence>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var armedDelete by remember { mutableStateOf<Long?>(null) }
    // A read-only account sees the fences and their alerts, but draws nothing.
    val readOnly = app.session.user.value?.isReadOnly == true
    val scope = rememberCoroutineScope()

    suspend fun load() {
        try {
            fences = app.api.geofences()
            error = null
        } catch (e: Exception) {
            error = messageFor(e)
        }
    }
    LaunchedEffect(Unit) { load() }

    var period by rememberSaveable { mutableStateOf(Period.TODAY) }
    var day by rememberSaveable { mutableStateOf<String?>(null) }
    var picking by remember { mutableStateOf(false) }
    val span = ReportSpan(period, day?.let(LocalDate::parse))
    val today = remember { todayIst() }
    var events by remember { mutableStateOf<List<GeofenceEvent>?>(null) }
    var eventsError by remember { mutableStateOf<String?>(null) }
    var shown by remember { mutableIntStateOf(20) }
    var opened by remember { mutableStateOf<GeofenceEvent?>(null) }

    LaunchedEffect(span.key) {
        events = null
        eventsError = null
        shown = 20
        val (since, until) = span.window()
        try {
            events = app.api.geofenceEvents(since, until, CROSSINGS)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            eventsError = messageFor(e)
        }
    }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        SectionCard(tr("nav.geofences", "Geofences")) {
            Muted(tr("geofence.hint", "Draw an area on the map and get an alert when a vehicle leaves it."))
            if (!readOnly) Button(onClick = { onEdit(null) }) { Text("+ " + tr("geofence.new", "New geofence")) }
            ErrorText(error)
            val list = fences
            when {
                list == null && error == null -> SkeletonRows(3)
                list.isNullOrEmpty() -> Muted(tr("geofence.empty", "No geofences yet."))
                else -> list.forEach { fence ->
                    HorizontalDivider()
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(fence.name, fontWeight = FontWeight.SemiBold)
                            Muted(describe(fence))
                            Muted(fence.deviceIds.joinToString(", ") { app.fleet.labelFor(it) })
                        }
                        if (!readOnly) TextButton(onClick = { onEdit(fence.id) }) { Text(tr("geofence.edit", "Edit")) }
                        if (!readOnly) TextButton(onClick = {
                            if (armedDelete == fence.id) {
                                scope.launch {
                                    runCatching { app.api.deleteGeofence(fence.id) }.onFailure { error = messageFor(it) }
                                    armedDelete = null
                                    load()
                                }
                            } else {
                                armedDelete = fence.id
                            }
                        }) {
                            Text(
                                if (armedDelete == fence.id) tr("geofence.confirmDelete", "Tap again to delete") else tr("geofence.delete", "Delete"),
                                color = MaterialTheme.colorScheme.error,
                            )
                        }
                    }
                }
            }
        }

        SectionCard(tr("geofence.report", "Geofence alerts")) {
            SpanChips(Period.entries, span, onPeriod = { period = it; day = null }, onPickDate = { picking = true })
            ErrorText(eventsError)
            val list = events
            when {
                list == null -> if (eventsError == null) Loading()
                list.isEmpty() -> Muted(tr("native.geofence.noneInPeriod", "No vehicle crossed a geofence in this period."))
                else -> {
                    Muted(tr("native.geofence.inPeriod", "{count} crossing(s) · {period}", "count" to list.size, "period" to span.label()))
                    CrossingList(app, list.take(shown)) { opened = it }
                    if (list.size > shown) TextButton(onClick = { shown += 20 }) { Text(tr("geofence.showMore", "Show more")) }
                    if (list.size >= CROSSINGS) {
                        Muted(tr("native.geofence.latestOnly", "Showing the latest {count}. Pick a day to see the rest.", "count" to CROSSINGS))
                    }
                }
            }
        }
    }
    opened?.let { e -> CrossingDialog(app, e) { opened = null } }
    if (picking) {
        DayPickerDialog(span.day ?: today, today.minusDays(90), today, onPick = { day = it.toString() }) { picking = false }
    }
}

@Composable
private fun describe(fence: Geofence): String {
    val shape = if (fence.kind == "circle") {
        val r = fence.radiusM ?: 0.0
        "${tr("geofence.shape.circle", "Circle")} · ${if (r >= 1000) "${r / 1000} km" else "${r.toInt()} m"}"
    } else {
        tr("geofence.corners", "{count} corners", "count" to (fence.vertices?.size ?: 0))
    }
    val alerts = when {
        fence.alertOnExit && fence.alertOnEnter -> tr("geofence.when.both", "Alerts on leaving and entering")
        fence.alertOnEnter -> tr("geofence.when.enter", "Alerts on entering")
        fence.alertOnExit -> tr("geofence.when.exit", "Alerts on leaving")
        else -> tr("geofence.when.none", "No alerts")
    }
    return "$shape · $alerts"
}

/** Draw or edit one geofence on the map. */
@Composable
fun GeofenceEditScreen(app: App, fenceId: Long?, onDone: () -> Unit) {
    val context = LocalContext.current
    val padding = with(LocalDensity.current) { 48.dp.roundToPx() }
    val devices by app.fleet.devices.collectAsStateWithLifecycle()
    val latest by app.fleet.latest.collectAsStateWithLifecycle()
    var name by remember { mutableStateOf("") }
    var kind by remember { mutableStateOf("circle") }
    var center by remember { mutableStateOf<LatLng?>(null) }
    var radiusIndex by remember { mutableIntStateOf(4) }
    val corners = remember { mutableStateListOf<LatLng>() }
    val chosen = remember { mutableStateListOf<String>() }
    var onExit by remember { mutableStateOf(true) }
    var onEnter by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }
    var map by remember { mutableStateOf<MapLibreMap?>(null) }
    var style by remember { mutableStateOf<Style?>(null) }
    var loaded by remember { mutableStateOf(fenceId == null) }
    val scope = rememberCoroutineScope()

    LaunchedEffect(fenceId) {
        if (fenceId == null) return@LaunchedEffect
        runCatching { app.api.geofences().firstOrNull { it.id == fenceId } }.getOrNull()?.let { f ->
            name = f.name
            kind = f.kind
            center = f.center?.let { LatLng(it.lat, it.lng) }
            f.radiusM?.let { r -> radiusIndex = RADIUS_STEPS.indexOfFirst { it >= r }.takeIf { it >= 0 } ?: RADIUS_STEPS.lastIndex }
            corners.clear()
            f.vertices?.forEach { corners += LatLng(it.lat, it.lng) }
            chosen.clear()
            chosen += f.deviceIds
            onExit = f.alertOnExit
            onEnter = f.alertOnEnter
        }
        loaded = true
    }

    val radius = RADIUS_STEPS[radiusIndex].toDouble()
    val ring = if (kind == "circle") center?.let { MapLayers.circleRing(it, radius) }.orEmpty() else corners.toList()
    val marks = if (kind == "circle") listOfNotNull(center) else corners.toList()

    val google = useGoogleMap()
    var gMap by remember { mutableStateOf<GoogleMap?>(null) }
    LaunchedEffect(google) {
        if (google) {
            map = null
            style = null
        } else {
            gMap = null
        }
    }
    LaunchedEffect(style, gMap, ring, marks) {
        style?.let { MapLayers.setFence(it, ring, marks) }
        gMap?.let { GoogleLayers.setFence(it, ring, marks) }
    }
    LaunchedEffect(map, gMap, loaded) {
        if (!loaded) return@LaunchedEffect
        val focus = ring.ifEmpty { latest.values.map { LatLng(it.latitude, it.longitude) } }
        map?.let { MapLayers.fit(it, focus, padding) }
        gMap?.let { GoogleLayers.fit(it, focus, padding) }
    }

    // A new radius (or centre): frame the whole circle, so a large one does not run off the map.
    LaunchedEffect(radiusIndex, center) {
        if (kind != "circle" || center == null || ring.isEmpty()) return@LaunchedEffect
        kotlinx.coroutines.delay(250) // while the slider is dragged, fit once it rests
        map?.let { MapLayers.fit(it, ring, padding) }
        gMap?.let { GoogleLayers.fit(it, ring, padding) }
    }

    val problems = listOfNotNull(
        tr("geofence.problem.name", "Give it a name.").takeIf { name.isBlank() },
        tr("geofence.problem.center", "Tap the map to place the centre.").takeIf { kind == "circle" && center == null },
        tr("geofence.problem.corners", "Add at least 3 corners.").takeIf { kind == "polygon" && corners.size < 3 },
        tr("geofence.problem.vehicles", "Pick at least one vehicle.").takeIf { chosen.isEmpty() },
    )

    Column(Modifier.fillMaxSize()) {
        Box(Modifier.fillMaxWidth().height(320.dp)) {
            if (google) {
                GoogleMapView(
                    Modifier.fillMaxSize(),
                    onMapClick = { point -> if (kind == "circle") center = point else corners += point },
                ) { ready -> gMap = ready }
            } else MapLibreView(Modifier.fillMaxSize()) { readyMap, readyStyle ->
                MapLayers.addFence(readyStyle)
                // Once per map: a basemap switch reloads the style, not the map, and a second
                // listener would place every tap twice.
                if (map !== readyMap) {
                    readyMap.addOnMapClickListener { point ->
                        if (kind == "circle") center = point else corners += point
                        true
                    }
                }
                map = readyMap
                style = readyStyle
            }
        }
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Field(tr("geofence.name", "Name"), name) { name = it }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(selected = kind == "circle", onClick = { kind = "circle" }, label = { Text(tr("geofence.shape.circle", "Circle")) })
                FilterChip(selected = kind == "polygon", onClick = { kind = "polygon" }, label = { Text(tr("geofence.shape.polygon", "Area")) })
            }
            if (kind == "circle") {
                Muted(tr("geofence.drawCircle", "Tap the map to place the centre."))
                Text("${tr("geofence.radius", "Radius")}: ${if (radius >= 1000) "${radius / 1000} km" else "${radius.toInt()} m"}")
                Slider(
                    value = radiusIndex.toFloat(),
                    onValueChange = { radiusIndex = it.toInt() },
                    valueRange = 0f..RADIUS_STEPS.lastIndex.toFloat(),
                    steps = RADIUS_STEPS.size - 2,
                )
            } else {
                Muted(tr("native.geofence.tapCorners", "Tap the map to add corners."))
                ButtonRow {
                    OutlinedButton(onClick = { if (corners.isNotEmpty()) corners.removeAt(corners.lastIndex) }) { Text(tr("geofence.undo", "Undo")) }
                    OutlinedButton(onClick = { corners.clear() }) { Text(tr("geofence.clear", "Clear")) }
                }
            }
            Text(tr("geofence.vehicles", "Vehicles"), fontWeight = FontWeight.SemiBold)
            devices.forEach { d ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(checked = d.deviceId in chosen, onCheckedChange = { on -> if (on) chosen += d.deviceId else chosen -= d.deviceId })
                    Text(d.label)
                }
            }
            Text(tr("geofence.alerts", "Alerts"), fontWeight = FontWeight.SemiBold)
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(tr("geofence.alertExit", "When a vehicle leaves"), Modifier.weight(1f))
                Switch(checked = onExit, onCheckedChange = { onExit = it })
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(tr("geofence.alertEnter", "When a vehicle enters"), Modifier.weight(1f))
                Switch(checked = onEnter, onCheckedChange = { onEnter = it })
            }
            problems.firstOrNull()?.let { Muted(it) }
            ErrorText(error)
            ButtonRow {
                Button(
                    enabled = problems.isEmpty() && !saving,
                    onClick = {
                        saving = true
                        val body = GeofenceIn(
                            name = name.trim(),
                            kind = kind,
                            vertices = if (kind == "polygon") corners.map { GeoPoint(it.latitude, it.longitude) } else null,
                            center = if (kind == "circle") center?.let { GeoPoint(it.latitude, it.longitude) } else null,
                            radiusM = if (kind == "circle") radius else null,
                            deviceIds = chosen.toList(),
                            alertOnExit = onExit,
                            alertOnEnter = onEnter,
                        )
                        scope.launch {
                            try {
                                if (fenceId == null) app.api.createGeofence(body) else app.api.updateGeofence(fenceId, body)
                                onDone()
                            } catch (e: Exception) {
                                error = messageFor(e)
                            } finally {
                                saving = false
                            }
                        }
                    },
                ) { Text(tr("geofence.save", "Save")) }
                TextButton(onClick = onDone) { Text(tr("geofence.cancel", "Cancel")) }
            }
        }
    }
}
