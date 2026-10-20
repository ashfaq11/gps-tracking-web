package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowDropDown
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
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
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.core.Fix
import com.gpstracking.core.Stop
import com.gpstracking.core.cleanRoute
import com.gpstracking.core.findStops
import com.gpstracking.core.formatClock
import com.gpstracking.core.formatDateTime
import com.gpstracking.core.formatDurationMin
import com.gpstracking.core.time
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
import java.time.LocalDate

/**
 * One vehicle's halts (stops of 10+ minutes) on one day: on a map, with the
 * day's route for context, and listed below it. Tapping a halt -- on the map
 * or in the list -- shows when and how long, with a way to share where.
 * Found from the day's positions by the vehicle page's own rule.
 */
@Composable
fun HaltsReportView(app: App, day: LocalDate, modifier: Modifier = Modifier) {
    val devices by app.fleet.devices.collectAsStateWithLifecycle()
    var picked by rememberSaveable { mutableStateOf<String?>(null) }
    val deviceId = picked?.takeIf { id -> devices.any { it.deviceId == id } } ?: devices.firstOrNull()?.deviceId

    var route by remember { mutableStateOf<List<Fix>>(emptyList()) }
    var stops by remember { mutableStateOf<List<Stop>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var selected by remember { mutableStateOf<Int?>(null) }
    var map by remember { mutableStateOf<MapLibreMap?>(null) }
    var style by remember { mutableStateOf<Style?>(null) }
    val padding = with(LocalDensity.current) { 40.dp.roundToPx() }
    val listState = rememberLazyListState()
    val context = LocalContext.current

    LaunchedEffect(deviceId, day) {
        route = emptyList()
        stops = null
        error = null
        selected = null
        val id = deviceId ?: return@LaunchedEffect
        try {
            val loaded = app.fleet.day(id, day)
            val (cleaned, found) = withContext(Dispatchers.Default) { cleanRoute(loaded) to findStops(loaded) }
            route = cleaned
            stops = found
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            error = messageFor(e)
        }
    }

    // Indices into `stops` (the map's dots carry the same index), halts only.
    val halts = stops.orEmpty().withIndex().filter { it.value.isHalt }

    LaunchedEffect(style, route, stops) {
        val s = style ?: return@LaunchedEffect
        MapLayers.setRoute(s, route, stops.orEmpty())
        val points = halts.map { LatLng(it.value.midpoint.latitude, it.value.midpoint.longitude) }
            .ifEmpty { route.map { LatLng(it.latitude, it.longitude) } }
        map?.let { m -> MapLayers.fit(m, points, padding) }
    }

    fun focus(index: Int) {
        selected = index
        val stop = stops?.getOrNull(index) ?: return
        map?.animateCamera(CameraUpdateFactory.newLatLngZoom(LatLng(stop.midpoint.latitude, stop.midpoint.longitude), 16.0), 500)
    }

    LaunchedEffect(selected) {
        val i = halts.indexOfFirst { it.index == selected }
        if (i >= 0) listState.animateScrollToItem(i)
    }

    val vehicle = deviceId?.let(app.fleet::labelFor).orEmpty()
    Column(modifier.fillMaxSize()) {
        if (deviceId != null) {
            VehicleDropdown(
                selected = vehicle,
                choices = devices.map { it.deviceId to app.fleet.labelFor(it.deviceId) },
                onPick = { picked = it },
                modifier = Modifier.padding(horizontal = 16.dp),
            )
        }
        // Map and list share the height, so a small phone still shows halts.
        Box(Modifier.fillMaxWidth().weight(0.55f).padding(horizontal = 12.dp, vertical = 8.dp)) {
            MapLibreView(Modifier.fillMaxSize()) { readyMap, readyStyle ->
                MapLayers.addImages(context, readyStyle)
                MapLayers.addDay(readyStyle)
                if (map !== readyMap) {
                    readyMap.addOnMapClickListener { point ->
                        val screen = readyMap.projection.toScreenLocation(point)
                        val hit = runCatching { readyMap.queryRenderedFeatures(screen, MapLayers.STOPS) }.getOrNull()?.firstOrNull()
                        hit?.getNumberProperty("stop")?.toInt()?.let { selected = it }
                        hit != null
                    }
                }
                map = readyMap
                style = readyStyle
            }
            stops?.getOrNull(selected ?: -1)?.let { stop ->
                HaltCard(vehicle, stop, Modifier.align(Alignment.BottomCenter)) { selected = null }
            }
        }
        when {
            deviceId == null -> Muted(tr("native.vehicles.empty", "No vehicles yet."), Modifier.padding(16.dp))
            error != null -> ErrorText(error)
            stops == null -> Loading()
            halts.isEmpty() -> Muted(tr("native.halts.empty", "No halts of 10 min or more on this day."), Modifier.padding(16.dp))
            else -> LazyColumn(
                Modifier.fillMaxWidth().weight(0.45f),
                state = listState,
                contentPadding = PaddingValues(start = 12.dp, end = 12.dp, bottom = 16.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                item {
                    Text(
                        tr("native.halts.count", "{count} halt(s) · {duration} halted", "count" to halts.size, "duration" to formatDurationMin(halts.sumOf { it.value.minutes })),
                        style = MaterialTheme.typography.titleSmall,
                        modifier = Modifier.padding(horizontal = 4.dp, vertical = 4.dp),
                    )
                }
                itemsIndexed(halts, key = { _, h -> h.index }) { n, (index, stop) ->
                    HaltRow(vehicle, n + 1, stop, selected == index) { focus(index) }
                }
            }
        }
    }
}

@Composable
private fun HaltRow(vehicle: String, number: Int, stop: Stop, isSelected: Boolean, onClick: () -> Unit) {
    val context = LocalContext.current
    val from = stop.fixes.first().time()
    val to = from.plusSeconds((stop.minutes * 60).toLong())
    Card(
        Modifier.fillMaxWidth().clickable(onClick = onClick),
        colors = if (isSelected) CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.secondaryContainer) else CardDefaults.cardColors(),
    ) {
        Row(Modifier.padding(start = 14.dp, top = 6.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("$number. " + tr("native.halt.title", "Halted {duration}", "duration" to formatDurationMin(stop.minutes)), fontWeight = FontWeight.SemiBold)
                Muted("${formatClock(from)} – ${formatClock(to)}")
            }
            IconButton(onClick = { shareText(context, haltSubject(vehicle, stop), haltText(vehicle, stop)) }) {
                Icon(Icons.Default.Share, contentDescription = tr("native.halt.shareOne", "Share halt"))
            }
        }
    }
}

/** A halt's share subject and text: the vehicle, how long, when, and a map link. */
fun haltSubject(vehicle: String, stop: Stop): String = "$vehicle · Halted ${formatDurationMin(stop.minutes)}"

fun haltText(vehicle: String, stop: Stop): String {
    val from = stop.fixes.first().time()
    val to = from.plusSeconds((stop.minutes * 60).toLong())
    val place = stop.midpoint
    val coords = String.format(java.util.Locale.ENGLISH, "%.5f, %.5f", place.latitude, place.longitude)
    val link = "https://maps.google.com/?q=${place.latitude},${place.longitude}"
    return "$vehicle\nHalted ${formatDurationMin(stop.minutes)}\n${formatDateTime(from)} – ${formatClock(to)}\n$coords\n$link"
}

/** Which vehicle a report is for: its name, opening a list of the others. */
@Composable
private fun VehicleDropdown(selected: String, choices: List<Pair<String, String>>, onPick: (String) -> Unit, modifier: Modifier = Modifier) {
    var open by remember { mutableStateOf(false) }
    Box(modifier) {
        OutlinedButton(onClick = { open = true }, enabled = choices.size > 1) {
            Text(selected, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = 240.dp))
            if (choices.size > 1) Icon(Icons.Default.ArrowDropDown, contentDescription = tr("native.vehicle.pick", "Choose vehicle"))
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            choices.forEach { (id, name) ->
                DropdownMenuItem(text = { Text(name) }, onClick = { onPick(id); open = false })
            }
        }
    }
}
