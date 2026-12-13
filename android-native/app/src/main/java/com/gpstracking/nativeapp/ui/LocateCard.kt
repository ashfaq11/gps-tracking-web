package com.gpstracking.nativeapp.ui

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.google.android.gms.maps.GoogleMap
import com.gpstracking.core.LocateResult
import com.gpstracking.core.LocatedPosition
import com.gpstracking.core.formatDateTime
import com.gpstracking.core.parseTime
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.ui.map.GoogleLayers
import com.gpstracking.nativeapp.ui.map.GoogleMapView
import com.gpstracking.nativeapp.ui.map.MapLayers
import com.gpstracking.nativeapp.ui.map.MapLibreView
import com.gpstracking.nativeapp.ui.map.useGoogleMap
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.maplibre.android.camera.CameraUpdateFactory
import org.maplibre.android.geometry.LatLng
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.maps.Style
import java.util.Locale

/** When an answer is from: the tracker's own time, else when it arrived. */
private fun LocateResult.answeredAt(): String? = position?.fixedAt ?: command?.completedAt ?: command?.requestedAt

/**
 * "Where is my vehicle?": sends the tracker WHERE#. Its answer is a position, which the server saves as a
 * new fix (so the map and history show it), and which opens here on a small map with Open in Google Maps.
 * Every account may ask its own vehicles; the server limits how often. Near the top of the vehicle's page.
 */
@Composable
fun LocateCard(app: App, deviceId: String) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var result by remember(deviceId) { mutableStateOf<LocateResult?>(null) }
    var error by remember(deviceId) { mutableStateOf<String?>(null) }
    var sending by remember { mutableStateOf(false) }
    var showMap by remember(deviceId) { mutableStateOf(false) }
    // Bumped after a send, so the poll below starts again.
    var asked by remember(deviceId) { mutableIntStateOf(0) }
    LaunchedEffect(deviceId, asked) {
        // While on its way, look for the answer every 3 s, as long as the API waits (5 minutes).
        val until = System.currentTimeMillis() + 5 * 60_000
        var wasWaiting = result?.waiting == true
        do {
            runCatching { app.api.locateResult(deviceId) }
                .onSuccess { r ->
                    result = r
                    error = null
                    // The answer has just come in: show it on the map, and refresh the fleet so the vehicle moves there.
                    if (wasWaiting && !r.waiting && r.position != null) {
                        showMap = true
                        runCatching { app.fleet.refresh() }
                    }
                    wasWaiting = r.waiting
                }
                .onFailure { if (asked > 0) error = messageFor(it) }
            if (result?.waiting != true) break
            delay(3_000)
        } while (System.currentTimeMillis() < until)
    }

    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            val now = result
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                Button(enabled = !sending && now?.waiting != true, onClick = {
                    sending = true
                    error = null
                    scope.launch {
                        runCatching { app.api.locate(deviceId) }
                            .onSuccess { result = LocateResult(command = it); asked++ }
                            .onFailure { error = messageFor(it) }
                        sending = false
                    }
                }) {
                    Icon(Icons.Default.LocationOn, contentDescription = null, modifier = Modifier.size(18.dp))
                    Text("  " + tr("locate.title", "Where is my vehicle?"))
                }
                if (now != null && !now.waiting && now.position != null) {
                    OutlinedButton(onClick = { showMap = true }) { Text(tr("locate.showMap", "Show on map")) }
                }
            }
            ErrorText(error)
            val command = now?.command
            if (now != null && command != null) {
                val position = now.position
                when {
                    now.waiting -> Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
                        Muted("${tr("locate.asking", "Asking the tracker where it is")} · ${tr("engine.status.${command.status}", command.status)}")
                    }
                    position != null -> {
                        val at = parseTime(now.answeredAt())?.let { agoText(it) }.orEmpty()
                        Muted("${tr("locate.found", "Tracker answered")} · $at")
                        if (!position.gpsFixed) {
                            Text(tr("locate.noFix", "No GPS fix: this is its last known position"), color = MaterialTheme.colorScheme.error)
                        }
                    }
                    command.status == "confirmed" || command.status == "failed" -> {
                        val key = if (command.error == "no_position") "locate.noPosition" else "engine.error.${command.error ?: "tracker_reported_failure"}"
                        ErrorText(tr(key, "The tracker answered without a position"))
                        command.reply?.let { Muted(it) }
                    }
                    else -> Muted(tr("engine.status.${command.status}", command.status))
                }
            }
        }
    }

    val shown = result
    if (showMap && shown?.position != null) {
        LocatedPlaceDialog(app, deviceId, shown.position!!, shown.answeredAt(), onOpenGoogle = { p ->
            val uri = Uri.parse(mapsLink(p.latitude, p.longitude))
            runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, uri)) }
        }) { showMap = false }
    }
}

/** The tracker's answer on a small map: the vehicle where it said it is, when, and Open in Google Maps. */
@Composable
private fun LocatedPlaceDialog(
    app: App,
    deviceId: String,
    position: LocatedPosition,
    answeredAt: String?,
    onOpenGoogle: (LocatedPosition) -> Unit,
    onDismiss: () -> Unit,
) {
    val context = LocalContext.current
    val vehicle = app.fleet.labelFor(deviceId)
    val here = LatLng(position.latitude, position.longitude)
    val bearing = position.courseDeg?.toDouble()
    val parked = (position.speedKmh ?: 0) == 0
    var map by remember { mutableStateOf<MapLibreMap?>(null) }
    var style by remember { mutableStateOf<Style?>(null) }
    val google = useGoogleMap()
    var gMap by remember { mutableStateOf<GoogleMap?>(null) }
    LaunchedEffect(style, gMap, position) {
        gMap?.let { g ->
            GoogleLayers.setVehicleHere(g, vehicle, app.fleet.iconFor(deviceId), here.latitude, here.longitude, parked = parked, bearing = bearing)
            GoogleLayers.goTo(g, here.latitude, here.longitude, minZoom = 16f, animate = false)
        }
        val s = style ?: return@LaunchedEffect
        MapLayers.setVehicleHere(s, vehicle, app.fleet.iconFor(deviceId), here.latitude, here.longitude, parked = parked, bearing = bearing)
        map?.moveCamera(CameraUpdateFactory.newLatLngZoom(here, 16.0))
    }
    val whenText = parseTime(answeredAt)?.let { formatDateTime(it) }.orEmpty()
    val coords = String.format(Locale.ENGLISH, "%.5f, %.5f", position.latitude, position.longitude)

    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Card(Modifier.fillMaxWidth().padding(16.dp)) {
            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(tr("locate.mapTitle", "{name} is here", "name" to vehicle), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                Box(Modifier.fillMaxWidth().height(260.dp)) {
                    if (google) {
                        GoogleMapView(Modifier.fillMaxWidth().height(260.dp)) { ready -> gMap = ready }
                    } else MapLibreView(Modifier.fillMaxWidth().height(260.dp)) { readyMap, readyStyle ->
                        MapLayers.addImages(context, readyStyle)
                        MapLayers.addVehicles(readyStyle)
                        map = readyMap
                        style = readyStyle
                    }
                }
                Muted("${tr("locate.found", "Tracker answered")} · $whenText")
                if (!position.gpsFixed) {
                    Text(tr("locate.noFix", "No GPS fix: this is its last known position"), color = MaterialTheme.colorScheme.error)
                }
                placeName(app, position.latitude, position.longitude, position.gpsFixed)?.let { Muted(it) }
                Muted(coords)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Button(onClick = { onOpenGoogle(position) }) { Text(tr("locate.openGoogle", "Open in Google Maps")) }
                    TextButton(onClick = onDismiss) { Text(tr("native.close", "Close")) }
                }
            }
        }
    }
}
