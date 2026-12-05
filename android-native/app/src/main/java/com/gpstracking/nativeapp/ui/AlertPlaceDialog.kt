package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.Icon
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
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.gpstracking.core.Geofence
import com.gpstracking.core.ServerAlert
import com.gpstracking.core.fixNear
import com.gpstracking.core.formatDateTime
import com.gpstracking.core.headingAround
import com.gpstracking.core.parseTime
import com.gpstracking.core.toEvent
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.alerts.Notifier
import com.gpstracking.nativeapp.ui.map.MapLayers
import com.gpstracking.nativeapp.ui.map.VehiclePulse
import com.gpstracking.nativeapp.ui.map.MapLibreView
import com.gpstracking.nativeapp.ui.map.GoogleLayers
import com.gpstracking.nativeapp.ui.map.GoogleMapView
import com.gpstracking.nativeapp.ui.map.useGoogleMap
import com.google.android.gms.maps.GoogleMap
import kotlinx.coroutines.CancellationException
import org.maplibre.android.camera.CameraUpdateFactory
import org.maplibre.android.geometry.LatLng
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.maps.Style

/** Whether an alert says where it happened -- only those can open on a map. */
fun ServerAlert.hasPlace(): Boolean = latitude != null && longitude != null

/**
 * One notification on a small map, as a geofence crossing opens: where the
 * vehicle was, what happened and when, with the geofence's outline for a
 * crossing. Share sends the same words with a map link; "Open vehicle" goes
 * to the vehicle's page.
 */
@Composable
fun AlertPlaceDialog(app: App, alert: ServerAlert, onOpenVehicle: (String) -> Unit, onDismiss: () -> Unit) {
    val context = LocalContext.current
    val vehicle = app.fleet.labelFor(alert.deviceId)
    val (title, text) = alert.toEvent()?.let { Notifier.describe(context, it, vehicle) } ?: (alert.kind to "")
    val whenText = parseTime(alert.occurredAt)?.let { formatDateTime(it) }.orEmpty()
    var fence by remember { mutableStateOf<Geofence?>(null) }
    var map by remember { mutableStateOf<MapLibreMap?>(null) }
    var style by remember { mutableStateOf<Style?>(null) }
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
    var bearing by remember { mutableStateOf<Double?>(null) }
    var found by remember { mutableStateOf<LatLng?>(null) }
    var looked by remember { mutableStateOf(false) }
    VehiclePulse(style)
    // Where it happened: the alert's own position, or failing that (an ignition switch) the nearest fix in time.
    val own = alert.latitude?.let { la -> alert.longitude?.let { lo -> LatLng(la, lo) } }
    val place = own ?: found

    // An alert carries no heading, and an ignition switch no position: read the positions around it.
    LaunchedEffect(alert.id) {
        val at = parseTime(alert.occurredAt)
        if (at == null) {
            looked = true
            return@LaunchedEffect
        }
        try {
            val fixes = app.api.history(alert.deviceId, at.minusSeconds(600), at.plusSeconds(60))
            bearing = headingAround(fixes, at)
            if (own == null) found = fixNear(fixes, at)?.let { LatLng(it.latitude, it.longitude) }
        } catch (c: CancellationException) {
            throw c
        } catch (_: Exception) {
            // the vehicle still shows where it is known, pointing north
        }
        looked = true
    }
    LaunchedEffect(alert.geofenceId) {
        val id = alert.geofenceId ?: return@LaunchedEffect
        fence = try {
            app.api.geofences().firstOrNull { it.id == id }
        } catch (c: CancellationException) {
            throw c
        } catch (_: Exception) {
            null // the spot still shows, without the outline
        }
    }
    LaunchedEffect(style, gMap, fence, bearing, place) {
        val here = place ?: return@LaunchedEffect
        val ring = fence?.let { f ->
            if (f.kind == "circle") {
                f.center?.let { c -> MapLayers.circleRing(LatLng(c.lat, c.lng), f.radiusM ?: 0.0) }.orEmpty()
            } else {
                f.vertices.orEmpty().map { LatLng(it.lat, it.lng) }
            }
        }.orEmpty()
        gMap?.let { g ->
            GoogleLayers.setFence(g, ring, emptyList())
            GoogleLayers.setVehicleHere(g, vehicle, app.fleet.iconFor(alert.deviceId), here.latitude, here.longitude, parked = alert.kind == "stopped", bearing = bearing)
            if (ring.isEmpty()) GoogleLayers.goTo(g, here.latitude, here.longitude, minZoom = 16f, animate = false) else GoogleLayers.fit(g, ring + here, 60)
        }
        val s = style ?: return@LaunchedEffect
        MapLayers.setFence(s, ring, emptyList())
        MapLayers.setVehicleHere(s, vehicle, app.fleet.iconFor(alert.deviceId), here.latitude, here.longitude, parked = alert.kind == "stopped", bearing = bearing)
        val m = map ?: return@LaunchedEffect
        if (ring.isEmpty()) {
            m.moveCamera(CameraUpdateFactory.newLatLngZoom(here, 16.0))
        } else {
            MapLayers.fit(m, ring + here, 60)
        }
    }

    val coords = place?.let { String.format(java.util.Locale.ENGLISH, "%.5f, %.5f", it.latitude, it.longitude) }.orEmpty()
    val shareBody = listOf(title, text, whenText, coords, place?.let { mapsLink(it.latitude, it.longitude) }.orEmpty())
        .filter { it.isNotBlank() }
        .joinToString("\n")

    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Card(Modifier.fillMaxWidth().padding(16.dp)) {
            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                if (place == null && looked) {
                    Muted(tr("native.alert.noPlace", "No position was recorded around this time."))
                } else {
                    Box(Modifier.fillMaxWidth().height(260.dp)) {
                        if (google) {
                            GoogleMapView(Modifier.fillMaxWidth().height(260.dp)) { ready -> gMap = ready }
                        } else MapLibreView(Modifier.fillMaxWidth().height(260.dp)) { readyMap, readyStyle ->
                            MapLayers.addImages(context, readyStyle)
                            MapLayers.addFence(readyStyle)
                            MapLayers.addVehicles(readyStyle)
                            map = readyMap
                            style = readyStyle
                        }
                    }
                }
                if (text.isNotBlank()) Muted(text)
                Muted(whenText)
                if (coords.isNotBlank()) Muted(coords)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Button(onClick = { shareText(context, title, shareBody) }) {
                        Icon(Icons.Default.Share, contentDescription = null, modifier = Modifier.size(18.dp))
                        Text("  " + tr("native.halt.share", "Share"))
                    }
                    OutlinedButton(onClick = { onDismiss(); onOpenVehicle(alert.deviceId) }) {
                        Text(tr("native.alert.openVehicle", "Open vehicle"))
                    }
                    TextButton(onClick = onDismiss) { Text(tr("native.close", "Close")) }
                }
            }
        }
    }
}
