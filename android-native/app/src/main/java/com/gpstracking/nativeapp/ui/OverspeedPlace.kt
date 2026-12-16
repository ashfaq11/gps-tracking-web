package com.gpstracking.nativeapp.ui

import android.content.Context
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
import com.gpstracking.core.DrivingEvent
import com.gpstracking.core.Fix
import com.gpstracking.core.byFixTime
import com.gpstracking.core.formatClock
import com.gpstracking.core.formatDateTime
import com.gpstracking.core.formatDurationMin
import com.gpstracking.core.formatSpeed
import com.gpstracking.core.parseTime
import com.gpstracking.core.time
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.core.ApiClient
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.ui.vm.OverspeedViewModel
import com.gpstracking.nativeapp.ui.map.MapLayers
import com.gpstracking.nativeapp.ui.map.MapLibreView
import com.gpstracking.nativeapp.ui.map.GoogleLayers
import com.gpstracking.nativeapp.ui.map.GoogleMapView
import com.gpstracking.nativeapp.ui.map.useGoogleMap
import com.google.android.gms.maps.GoogleMap
import kotlinx.coroutines.CancellationException
import org.maplibre.android.geometry.LatLng
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.maps.Style

/**
 * Where an overspeed happened. The driving report gives only when it began
 * and how long it lasted, so the positions of that stretch are fetched (a
 * minute or two of fixes) and the fastest reading marks the spot -- the
 * same "from the positions" rule the halts follow.
 */
class OverspeedPlace(val stretch: List<Fix>, val fastest: Fix)

suspend fun loadOverspeedPlace(app: App, deviceId: String, event: DrivingEvent): OverspeedPlace? =
    loadOverspeedPlace(app.api, deviceId, event)

suspend fun loadOverspeedPlace(api: ApiClient, deviceId: String, event: DrivingEvent): OverspeedPlace? {
    val start = parseTime(event.at) ?: return null
    val since = start.minusSeconds(30)
    val until = start.plusSeconds((event.minutes * 60).toLong() + 30)
    val stretch = api.history(deviceId, since, until).byFixTime()
    val fastest = stretch.maxByOrNull { it.speedKmh ?: 0 } ?: return null
    return OverspeedPlace(stretch, fastest)
}

/** An overspeed's share text: the vehicle, how fast and for how long, when, and a map link. */
fun overspeedText(vehicle: String, event: DrivingEvent, fastest: Fix): String {
    val coords = String.format(java.util.Locale.ENGLISH, "%.5f, %.5f", fastest.latitude, fastest.longitude)
    val link = mapsLink(fastest.latitude, fastest.longitude)
    return "$vehicle\nOverspeed: ${formatSpeed(fastest.speedKmh ?: event.maxSpeedKmh)} for ${formatDurationMin(event.minutes)}\n" +
        "${formatDateTime(fastest.time())}\n$coords\n$link"
}

/** Fetches the place, then opens the share sheet; `onError` gets a message if it cannot. */
suspend fun shareOverspeed(context: Context, app: App, deviceId: String, event: DrivingEvent, onError: (String) -> Unit) {
    try {
        val place = loadOverspeedPlace(app, deviceId, event) ?: return onError(UiText.t("native.err.noPositions", "No positions for this stretch."))
        val vehicle = app.fleet.labelFor(deviceId)
        shareText(context, "$vehicle · Overspeed", overspeedText(vehicle, event, place.fastest))
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        onError(messageFor(e))
    }
}

/**
 * One overspeed on a map: that stretch of road, the fastest reading marked,
 * with when, how fast, where -- and Share, as a halt has.
 */
@Composable
fun OverspeedDialog(app: App, deviceId: String, event: DrivingEvent, limitKmh: Int, onDismiss: () -> Unit) {
    val context = LocalContext.current
    val vm: OverspeedViewModel = hiltViewModel(key = "overspeed-$deviceId-${event.at}")
    val ui by vm.state.collectAsStateWithLifecycle()
    val place = ui.place
    val error = ui.error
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
    val vehicle = app.fleet.labelFor(deviceId)
    val noPositions = tr("native.overspeed.none", "No positions for this stretch.")

    LaunchedEffect(event) { vm.load(deviceId, event, noPositions) }
    val topLabel = place?.fastest?.let { formatSpeed(it.speedKmh) }.orEmpty()
    LaunchedEffect(style, gMap, place) {
        val p = place ?: return@LaunchedEffect
        gMap?.let { g ->
            GoogleLayers.setRoute(g, p.stretch, emptyList())
            GoogleLayers.setTopSpeed(g, p.fastest, topLabel)
            GoogleLayers.fit(g, p.stretch.map { LatLng(it.latitude, it.longitude) }.ifEmpty { listOf(LatLng(p.fastest.latitude, p.fastest.longitude)) }, 60)
        }
        val s = style ?: return@LaunchedEffect
        MapLayers.setRoute(s, p.stretch, emptyList())
        MapLayers.setTopSpeed(s, p.fastest, topLabel)
        map?.let { m -> MapLayers.fit(m, p.stretch.map { LatLng(it.latitude, it.longitude) }.ifEmpty { listOf(LatLng(p.fastest.latitude, p.fastest.longitude)) }, 60) }
    }

    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Card(Modifier.fillMaxWidth().padding(16.dp)) {
            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    tr("native.overspeed.title", "{vehicle} · over {limit} km/h", "vehicle" to vehicle, "limit" to limitKmh),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                )
                Box(Modifier.fillMaxWidth().height(260.dp)) {
                    if (google) {
                        GoogleMapView(Modifier.fillMaxWidth().height(260.dp), loading = place == null && error == null) { ready -> gMap = ready }
                    } else MapLibreView(Modifier.fillMaxWidth().height(260.dp), loading = place == null && error == null) { readyMap, readyStyle ->
                        MapLayers.addImages(context, readyStyle)
                        MapLayers.addDay(readyStyle)
                        map = readyMap
                        style = readyStyle
                    }
                }
                ErrorText(error)
                place?.let { p ->
                    val from = parseTime(event.at)
                    Text(
                        tr("driving.event.overspeed", "Over the limit for {duration}, up to {speed}", "duration" to formatDurationMin(event.minutes), "speed" to formatSpeed(p.fastest.speedKmh ?: event.maxSpeedKmh)),
                        style = MaterialTheme.typography.bodyMedium,
                    )
                    Muted(listOfNotNull(from?.let { formatDateTime(it) }, from?.let { formatClock(it.plusSeconds((event.minutes * 60).toLong())) }).joinToString(" – "))
                    Muted(String.format(java.util.Locale.ENGLISH, "%.5f, %.5f", p.fastest.latitude, p.fastest.longitude))
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Button(enabled = place != null, onClick = {
                        val p = place ?: return@Button
                        shareText(context, "$vehicle · Overspeed", overspeedText(vehicle, event, p.fastest))
                    }) {
                        Icon(Icons.Default.Share, contentDescription = null, modifier = Modifier.size(18.dp))
                        Text("  " + tr("native.halt.share", "Share"))
                    }
                    TextButton(onClick = onDismiss) { Text(tr("native.close", "Close")) }
                }
            }
        }
    }
}
