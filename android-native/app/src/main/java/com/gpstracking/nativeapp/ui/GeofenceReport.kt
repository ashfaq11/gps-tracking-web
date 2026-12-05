package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.HorizontalDivider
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.gpstracking.core.Geofence
import com.gpstracking.core.GeofenceEvent
import com.gpstracking.core.GeofenceReport
import com.gpstracking.core.GeofenceReportRow
import com.gpstracking.core.IST
import com.gpstracking.core.formatDate
import com.gpstracking.core.formatDateTime
import com.gpstracking.core.headingAround
import com.gpstracking.core.formatDurationMin
import com.gpstracking.core.geofenceReportText
import com.gpstracking.core.parseTime
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.ui.map.MapLayers
import com.gpstracking.nativeapp.ui.map.VehiclePulse
import com.gpstracking.nativeapp.ui.map.MapLibreView
import com.gpstracking.nativeapp.ui.map.GoogleLayers
import com.gpstracking.nativeapp.ui.map.GoogleMapView
import com.gpstracking.nativeapp.ui.map.useGoogleMap
import com.google.android.gms.maps.GoogleMap
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import org.maplibre.android.geometry.LatLng
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.maps.Style

// Badges with white text: deep enough to read (5:1).
private val ENTERED = Color(0xFF15803D)
private val LEFT = Color(0xFFB45309)

/** The most crossings one report reads, and lists. */
private const val CROSSINGS = 200

/**
 * The geofence report (Reports, for an account with geofences switched on):
 * the period's totals; each geofence -- entries, exits, time inside, alerts
 * -- with its vehicles; and every crossing, newest first, each one showable
 * on the map and shareable, as halts and overspeeds are. `deviceId` narrows
 * it all to one vehicle (the Reports vehicle dropdown).
 */
@Composable
fun GeofenceReportView(app: App, span: ReportSpan, deviceId: String?) {
    val context = LocalContext.current
    val spanLabel = span.label()
    var opened by remember { mutableStateOf<GeofenceEvent?>(null) }
    val (data, error) = rememberReport<Pair<GeofenceReport, List<GeofenceEvent>>>(span, deviceId.orEmpty()) {
        val (since, until) = span.window()
        coroutineScope {
            val report = async { app.api.geofenceReport(since, until, deviceId) }
            val crossings = async { app.api.geofenceEvents(since, until, CROSSINGS, deviceId) }
            report.await() to crossings.await()
        }
    }
    ErrorText(error)
    val (report, crossings) = data ?: run {
        if (error == null) Loading()
        return
    }
    val t = report.totals
    if (report.truncated) Muted(tr("geo.report.truncated", "Too many crossings in this period to read at once: figures cover the newest."))
    SectionCard(null) {
        KpiGrid(
            listOf(
                Triple(tr("geo.kpi.crossings", "Crossings"), (t.entries + t.exits).toString(), tr("geo.kpi.crossingsHint", "{in} in · {out} out", "in" to t.entries, "out" to t.exits)),
                Triple(tr("geo.kpi.vehicles", "Vehicles"), t.vehicles.toString(), tr("geo.kpi.vehiclesHint", "across {count} geofence(s)", "count" to t.geofences)),
                Triple(tr("geo.kpi.inside", "Time inside"), formatDurationMin(t.timeInsideMinutes), tr("geo.kpi.insideHint", "in any geofence")),
                Triple(tr("geo.kpi.outside", "Time outside"), formatDurationMin(t.timeOutsideMinutes), tr("geo.kpi.outsideHint", "outside every geofence")),
                Triple(tr("geo.kpi.alerts", "Alerts sent"), t.alerts.toString(), tr("geo.kpi.alertsHint", "as each geofence is set")),
            ),
        )
    }
    if (report.geofences.isEmpty()) {
        Muted(tr("geo.report.none", "No geofences yet."))
        return
    }
    OutlinedButton(onClick = {
        shareText(context, "Geofence report — $spanLabel", geofenceReportText(spanLabel, report, crossings, app.fleet::labelFor))
    }) {
        Icon(Icons.Default.Share, contentDescription = null, modifier = Modifier.size(18.dp))
        Text("  " + tr("native.report.share", "Share report"))
    }

    report.geofences.forEach { g ->
        SectionCard(g.name) {
            if (g.entries + g.exits == 0 && g.vehicles.isEmpty()) {
                Muted(tr("geofence.reportEmpty", "No vehicle has crossed a geofence yet."))
            } else {
                GeofenceFigures(app, g)
            }
        }
    }

    SectionCard(tr("geo.page.timeline", "Crossings") + " · " + crossings.size) {
        if (crossings.isEmpty()) Muted(tr("geofence.reportEmpty", "No vehicle has crossed a geofence yet."))
        CrossingList(app, crossings) { opened = it }
        if (crossings.size >= CROSSINGS) {
            Muted(tr("native.geo.latestOnly", "Showing the latest {count}. Pick a vehicle to see the rest.", "count" to CROSSINGS))
        }
    }
    opened?.let { e -> CrossingDialog(app, e) { opened = null } }
}

/** One geofence's figures over the period, and each vehicle's. */
@Composable
private fun GeofenceFigures(app: App, g: GeofenceReportRow) {
    KpiGrid(
        listOf(
            Triple(tr("geo.col.in", "In"), g.entries.toString(), null),
            Triple(tr("geo.col.out", "Out"), g.exits.toString(), null),
            Triple(tr("geo.col.inside", "Time inside"), formatDurationMin(g.timeInsideMinutes), null),
            Triple(tr("geo.kpi.alerts", "Alerts sent"), g.alerts.toString(), null),
        ),
    )
    g.vehicles.forEach { v ->
        HorizontalDivider()
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(app.fleet.labelFor(v.deviceId), fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            Muted("${v.entries} ${tr("geo.col.in", "In").lowercase()} · ${v.exits} ${tr("geo.col.out", "Out").lowercase()} · ${formatDurationMin(v.timeInsideMinutes)}")
        }
    }
}

/**
 * Crossings, newest first -- under a heading per IST day (its date and how
 * many) once they span more than one, so a week reads date by date.
 */
@Composable
internal fun CrossingList(app: App, crossings: List<GeofenceEvent>, onOpen: (GeofenceEvent) -> Unit) {
    val byDay = crossings.groupBy { parseTime(it.occurredAt)?.atZone(IST)?.toLocalDate() }
    byDay.forEach { (day, rows) ->
        if (byDay.size > 1) {
            Text(
                "${day?.let { formatDate(it) } ?: "--"} · ${rows.size}",
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.SemiBold,
                modifier = Modifier.padding(top = 8.dp),
            )
        }
        rows.forEach { e ->
            HorizontalDivider()
            CrossingRow(app, e, onOpen = { onOpen(e) })
        }
    }
}

/** One crossing: entered or left, which vehicle, which geofence, when -- with map and share. */
@Composable
private fun CrossingRow(app: App, e: GeofenceEvent, onOpen: () -> Unit) {
    val context = LocalContext.current
    val entered = e.kind == "enter"
    val vehicle = app.fleet.labelFor(e.deviceId)
    val verb = if (entered) tr("geo.entered", "Entered") else tr("geo.left", "Left")
    Row(Modifier.fillMaxWidth().clickable(onClick = onOpen), verticalAlignment = Alignment.CenterVertically) {
        Text(
            verb,
            color = Color.White,
            style = MaterialTheme.typography.labelSmall,
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier.background(if (entered) ENTERED else LEFT, RoundedCornerShape(4.dp)).padding(horizontal = 6.dp, vertical = 2.dp),
        )
        Column(Modifier.weight(1f).padding(start = 10.dp)) {
            Text("$vehicle · ${e.geofenceName}", fontWeight = FontWeight.SemiBold)
            Muted(parseTime(e.occurredAt)?.let { formatDateTime(it) }.orEmpty() + if (e.alerted) " · 🔔" else "")
        }
        IconButton(onClick = onOpen) {
            Icon(Icons.Default.LocationOn, contentDescription = tr("native.overspeed.map", "Show on map"))
        }
        IconButton(onClick = { shareText(context, "$vehicle · $verb ${e.geofenceName}", crossingText(vehicle, verb, e)) }) {
            Icon(Icons.Default.Share, contentDescription = tr("native.geo.shareCrossing", "Share crossing"))
        }
    }
}

/** A crossing to share: the vehicle, what it did where, when, and a map link. */
private fun crossingText(vehicle: String, verb: String, e: GeofenceEvent): String {
    val coords = String.format(java.util.Locale.ENGLISH, "%.5f, %.5f", e.latitude, e.longitude)
    val time = parseTime(e.occurredAt)?.let { formatDateTime(it) }.orEmpty()
    return "$vehicle\n$verb ${e.geofenceName}\n$time\n$coords\n${mapsLink(e.latitude, e.longitude)}"
}

/** One crossing on the map: the geofence's outline and the spot the vehicle crossed it. */
@Composable
internal fun CrossingDialog(app: App, e: GeofenceEvent, onDismiss: () -> Unit) {
    val context = LocalContext.current
    var fence by remember { mutableStateOf<Geofence?>(null) }
    var map by remember { mutableStateOf<MapLibreMap?>(null) }
    var style by remember { mutableStateOf<Style?>(null) }
    VehiclePulse(style)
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
    val vehicle = app.fleet.labelFor(e.deviceId)
    val verb = if (e.kind == "enter") tr("geo.entered", "Entered") else tr("geo.left", "Left")

    var bearing by remember { mutableStateOf<Double?>(null) }

    // The way it was heading as it crossed: the positions around the crossing.
    LaunchedEffect(e.id) {
        val at = parseTime(e.occurredAt) ?: return@LaunchedEffect
        bearing = try {
            headingAround(app.api.history(e.deviceId, at.minusSeconds(600), at.plusSeconds(60)), at)
        } catch (c: CancellationException) {
            throw c
        } catch (_: Exception) {
            null // the vehicle still shows, pointing north
        }
    }
    LaunchedEffect(e.geofenceId) {
        fence = try {
            app.api.geofences().firstOrNull { it.id == e.geofenceId }
        } catch (c: CancellationException) {
            throw c
        } catch (_: Exception) {
            null // the crossing still shows, without the outline
        }
    }
    LaunchedEffect(style, gMap, fence, bearing) {
        val s = style
        val g = gMap
        if (s == null && g == null) return@LaunchedEffect
        val here = LatLng(e.latitude, e.longitude)
        val ring = fence?.let { f ->
            if (f.kind == "circle") {
                f.center?.let { c -> MapLayers.circleRing(LatLng(c.lat, c.lng), f.radiusM ?: 0.0) }.orEmpty()
            } else {
                f.vertices.orEmpty().map { LatLng(it.lat, it.lng) }
            }
        }.orEmpty()
        if (s != null) {
            MapLayers.setFence(s, ring, emptyList())
            MapLayers.setVehicleHere(s, verb, app.fleet.iconFor(e.deviceId), e.latitude, e.longitude, parked = false, bearing = bearing)
            map?.let { m -> MapLayers.fit(m, ring + here, 60) }
        }
        if (g != null) {
            GoogleLayers.setFence(g, ring, emptyList())
            GoogleLayers.setVehicleHere(g, verb, app.fleet.iconFor(e.deviceId), e.latitude, e.longitude, parked = false, bearing = bearing)
            GoogleLayers.fit(g, ring + here, 60)
        }
    }

    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Card(Modifier.fillMaxWidth().padding(16.dp)) {
            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("$vehicle · $verb ${e.geofenceName}", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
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
                Muted(parseTime(e.occurredAt)?.let { formatDateTime(it) }.orEmpty())
                Muted(String.format(java.util.Locale.ENGLISH, "%.5f, %.5f", e.latitude, e.longitude))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Button(onClick = { shareText(context, "$vehicle · $verb ${e.geofenceName}", crossingText(vehicle, verb, e)) }) {
                        Icon(Icons.Default.Share, contentDescription = null, modifier = Modifier.size(18.dp))
                        Text("  " + tr("native.halt.share", "Share"))
                    }
                    TextButton(onClick = onDismiss) { Text(tr("native.close", "Close")) }
                }
            }
        }
    }
}
