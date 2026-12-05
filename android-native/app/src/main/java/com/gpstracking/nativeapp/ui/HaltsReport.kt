package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowDropDown
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.gpstracking.core.Fix
import com.gpstracking.core.Stop
import com.gpstracking.core.dayWindow
import com.gpstracking.core.headingAround
import com.gpstracking.core.findStops
import com.gpstracking.core.formatClock
import com.gpstracking.core.formatDateTime
import com.gpstracking.core.formatDurationMin
import com.gpstracking.core.time
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.ui.map.MapLayers
import com.gpstracking.nativeapp.ui.map.MapLibreView
import com.gpstracking.nativeapp.ui.map.GoogleLayers
import com.gpstracking.nativeapp.ui.map.GoogleMapView
import com.gpstracking.nativeapp.ui.map.useGoogleMap
import com.gpstracking.nativeapp.ui.map.VehiclePulse
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.maplibre.android.camera.CameraUpdateFactory
import org.maplibre.android.geometry.LatLng
import org.maplibre.android.maps.Style
import java.time.LocalDate

/**
 * One vehicle's halts (every stop of a minute or more) on one day, listed as the
 * geofence report lists crossings: each one showable on a small map and
 * shareable. Found from the day's positions by the vehicle page's own rule.
 */
@Composable
fun HaltsReportView(app: App, deviceId: String?, day: LocalDate, modifier: Modifier = Modifier) {
    var stops by remember { mutableStateOf<List<Stop>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var opened by remember { mutableStateOf<Stop?>(null) }
    var dayFixes by remember { mutableStateOf<List<Fix>>(emptyList()) }

    LaunchedEffect(deviceId, day) {
        stops = null
        error = null
        opened = null
        val id = deviceId ?: return@LaunchedEffect
        try {
            val loaded = app.fleet.day(id, day)
            dayFixes = loaded
            stops = withContext(Dispatchers.Default) {
                val w = dayWindow(day)
                findStops(loaded, since = w.since, until = w.until)
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            error = messageFor(e)
        }
    }

    val halts = stops.orEmpty().filter { it.isHalt }
    val vehicle = deviceId?.let(app.fleet::labelFor).orEmpty()
    Column(modifier.fillMaxSize()) {
        when {
            deviceId == null -> Muted(tr("native.vehicles.empty", "No vehicles yet."), Modifier.padding(16.dp))
            error != null -> ErrorText(error)
            stops == null -> SkeletonRows(3)
            halts.isEmpty() -> Muted(tr("native.halts.empty", "No halts on this day."), Modifier.padding(16.dp))
            else -> LazyColumn(
                Modifier.fillMaxSize(),
                contentPadding = PaddingValues(start = 12.dp, end = 12.dp, top = 4.dp, bottom = 16.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                item {
                    Text(
                        tr("native.halts.count", "{count} halt(s) · {duration} halted", "count" to halts.size, "duration" to formatDurationMin(halts.sumOf { it.minutes })),
                        style = MaterialTheme.typography.titleSmall,
                        modifier = Modifier.padding(horizontal = 4.dp, vertical = 4.dp),
                    )
                }
                itemsIndexed(halts) { n, stop ->
                    HaltRow(vehicle, n + 1, stop) { opened = stop }
                }
            }
        }
    }
    opened?.let { stop ->
        // The way it was heading as it stopped: the moving fixes just before the stop.
        val bearing = headingAround(dayFixes.filter { it.time() <= stop.from }.takeLast(20), stop.from)
            ?: stop.midpoint.courseDeg?.toDouble()
        HaltDialog(vehicle, app.fleet.iconFor(deviceId.orEmpty()), bearing, stop) { opened = null }
    }
}

@Composable
private fun HaltRow(vehicle: String, number: Int, stop: Stop, onOpen: () -> Unit) {
    val context = LocalContext.current
    val from = stop.from
    val to = stop.shownEnd
    Card(Modifier.fillMaxWidth().clickable(onClick = onOpen)) {
        Row(Modifier.padding(start = 14.dp, top = 6.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("$number. " + tr("native.halt.title", "Halted {duration}", "duration" to formatDurationMin(stop.minutes)), fontWeight = FontWeight.SemiBold)
                Muted("${formatClock(from)} – ${formatClock(to)}")
            }
            IconButton(onClick = onOpen) {
                Icon(Icons.Default.LocationOn, contentDescription = tr("native.overspeed.map", "Show on map"))
            }
            IconButton(onClick = { shareText(context, haltSubject(vehicle, stop), haltText(vehicle, stop)) }) {
                Icon(Icons.Default.Share, contentDescription = tr("native.halt.shareOne", "Share halt"))
            }
        }
    }
}

/** One halt on a small map: where the vehicle stood, when and how long -- as a geofence crossing opens. */
@Composable
private fun HaltDialog(vehicle: String, vehicleType: String, bearing: Double?, stop: Stop, onDismiss: () -> Unit) {
    val context = LocalContext.current
    var style by remember { mutableStateOf<Style?>(null) }
    VehiclePulse(style)
    val place = stop.midpoint
    val from = stop.from
    val to = stop.shownEnd
    val title = tr("native.halt.title", "Halted {duration}", "duration" to formatDurationMin(stop.minutes))

    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Card(Modifier.fillMaxWidth().padding(16.dp)) {
            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("$vehicle · $title", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                Box(Modifier.fillMaxWidth().height(260.dp)) {
                    if (useGoogleMap()) {
                        GoogleMapView(Modifier.fillMaxWidth().height(260.dp)) { g ->
                            GoogleLayers.setVehicleHere(g, formatDurationMin(stop.minutes), vehicleType, place.latitude, place.longitude, parked = true, bearing = bearing)
                            GoogleLayers.goTo(g, place.latitude, place.longitude, minZoom = 16f, animate = false)
                        }
                    } else MapLibreView(Modifier.fillMaxWidth().height(260.dp)) { readyMap, readyStyle ->
                        MapLayers.addImages(context, readyStyle)
                        MapLayers.addVehicles(readyStyle)
                        MapLayers.setVehicleHere(readyStyle, formatDurationMin(stop.minutes), vehicleType, place.latitude, place.longitude, parked = true, bearing = bearing)
                        style = readyStyle
                        readyMap.moveCamera(CameraUpdateFactory.newLatLngZoom(LatLng(place.latitude, place.longitude), 16.0))
                    }
                }
                Muted("${formatDateTime(from)} – ${formatClock(to)}")
                Muted(String.format(java.util.Locale.ENGLISH, "%.5f, %.5f", place.latitude, place.longitude))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Button(onClick = { shareText(context, haltSubject(vehicle, stop), haltText(vehicle, stop)) }) {
                        Icon(Icons.Default.Share, contentDescription = null, modifier = Modifier.size(18.dp))
                        Text("  " + tr("native.halt.share", "Share"))
                    }
                    TextButton(onClick = { onDismiss() }) { Text(tr("native.close", "Close")) }
                }
            }
        }
    }
}

/** A halt's share subject and text: the vehicle, how long, when, and a map link. */
fun haltSubject(vehicle: String, stop: Stop): String = "$vehicle · Halted ${formatDurationMin(stop.minutes)}"

fun haltText(vehicle: String, stop: Stop): String {
    val from = stop.from
    val to = stop.shownEnd
    val place = stop.midpoint
    val coords = String.format(java.util.Locale.ENGLISH, "%.5f, %.5f", place.latitude, place.longitude)
    val link = mapsLink(place.latitude, place.longitude)
    return "$vehicle\nHalted ${formatDurationMin(stop.minutes)}\n${formatDateTime(from)} – ${formatClock(to)}\n$coords\n$link"
}

/**
 * Which vehicle a report is for: the chosen one's name, opening a list of
 * the choices (a null id is "All vehicles").
 */
@Composable
fun VehicleDropdown(selected: String, choices: List<Pair<String?, String>>, onPick: (String?) -> Unit, modifier: Modifier = Modifier) {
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
