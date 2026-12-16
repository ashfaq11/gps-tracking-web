package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.core.formatDate
import com.gpstracking.core.formatDistanceKm
import com.gpstracking.core.formatDurationMin
import com.gpstracking.core.formatSpeed
import com.gpstracking.core.vehicleReportText
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.ui.vm.VehicleReportViewModel
import java.time.LocalDate

/**
 * One vehicle's report for the day on screen: the server's trip figures
 * (the same rules as the Reports page) and its driving score, shareable as
 * text.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun VehicleReportSheet(app: App, deviceId: String, day: LocalDate, onDismiss: () -> Unit) {
    val context = LocalContext.current
    val vm: VehicleReportViewModel = hiltViewModel()
    val ui by vm.state.collectAsStateWithLifecycle()
    val trip = ui.trip
    val driving = ui.driving
    val engine = ui.engine
    val loaded = ui.loaded
    val error = ui.error
    val label = vm.labelFor(deviceId)
    val dayLabel = formatDate(day)
    // Driving and engine hours only where an admin switched them on for this account.
    val account = vm.user.collectAsStateWithLifecycle().value
    val canDriving = account?.canUseDriving == true
    val canEngineHours = account?.canUseEngineHours == true

    LaunchedEffect(deviceId, day, canDriving, canEngineHours) { vm.load(deviceId, day, canDriving, canEngineHours) }
    DisposableEffect(Unit) { onDispose { vm.reset() } }

    ModalBottomSheet(onDismissRequest = onDismiss) {
        Column(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(bottom = 16.dp).navigationBarsPadding(),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text("$label · $dayLabel", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            ErrorText(error)
            if (!loaded) {
                if (error == null) Loading()
                return@Column
            }
            val t = trip
            val d = driving
            val e = engine
            if (t == null && d == null && e == null) {
                Muted(tr("report.empty", "No trips in this period."))
                return@Column
            }
            if (t != null) {
                KpiGrid(
                    listOfNotNull(
                        Triple(tr("report.kpi.distance", "Distance"), formatDistanceKm(t.distanceKm), null),
                        t.maxSpeedKmh.shownSpeed()?.let { Triple(tr("report.kpi.topSpeed", "Top speed"), formatSpeed(it), null) },
                        Triple(tr("report.kpi.running", "Running time"), formatDurationMin(t.runningMinutes), null),
                        Triple(tr("report.kpi.halts", "Halts"), "${t.haltCount} · ${formatDurationMin(t.haltMinutes)}", null),
                        Triple(tr("report.kpi.noData", "No data"), formatDurationMin(t.noDataMinutes), null),
                        Triple(tr("report.kpi.shortStops", "Short stops"), formatDurationMin(t.shortStopMinutes), null),
                    ),
                )
            }
            if (d != null) {
                KpiGrid(
                    listOf(
                        Triple(tr("native.report.score", "Driving score"), d.score?.toString() ?: "--", null),
                        Triple(tr("driving.overspeed", "Overspeed"), formatDurationMin(d.overspeedMinutes), null),
                        Triple(tr("driving.suddenStops", "Sudden stops"), d.suddenStops.toString(), null),
                        Triple(tr("driving.suddenStarts", "Sudden starts"), d.suddenStarts.toString(), null),
                    ),
                )
            }
            if (e != null) {
                KpiGrid(
                    listOf(
                        Triple(tr("enghrs.title", "Engine hours"), formatDurationMin(e.engineHours * 60), tr("enghrs.hint", "Ignition on, even when the vehicle did not move.")),
                        Triple(tr("enghrs.sessions", "Sessions"), e.sessions.toString(), null),
                    ),
                )
            }
            // Read here, in composition: a click handler is not a @Composable context.
            val pdfHeader = tr("native.report.pdfHeader", "Report")
            ButtonRow {
                Button(onClick = { shareText(context, "$label — $dayLabel", vehicleReportText(label, dayLabel, t, d, e)) }) {
                    Icon(Icons.Default.Share, contentDescription = null, modifier = Modifier.size(18.dp))
                    Text("  " + tr("native.report.share", "Share report"))
                }
                // The same report as a PDF named after the vehicle and the day: "Shop van_2026-11-20.pdf".
                OutlinedButton(onClick = {
                    val lines = vehicleReportText(label, dayLabel, t, d, e).lines()
                    val safe = label.replace(Regex("[\\\\/:*?\"<>|]"), "").trim().ifEmpty { "Vehicle" }
                    shareFile(
                        context, "${safe}_$day.pdf", "application/pdf",
                        buildPdf(label, dayLabel, listOf(pdfHeader), lines.drop(1).map { listOf(it) }),
                    )
                }) { Text(tr("native.report.sharePdf", "PDF")) }
            }
        }
    }
}
