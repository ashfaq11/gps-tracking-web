package com.gpstracking.nativeapp.ui

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.gpstracking.core.formatDateTime
import com.gpstracking.core.formatDurationMin
import androidx.hilt.navigation.compose.hiltViewModel
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.ui.vm.TopPlacesViewModel

private val PERIODS = listOf(7, 14, 30)

/**
 * Where a vehicle stands most, in its details sheet: the spots it stopped for 10+ minutes over the
 * last 7, 14 or 30 days, longest total first. A row opens the spot in the map app. Shows nothing on
 * an older server (404).
 */
@Composable
fun TopPlacesSection(app: App, deviceId: String) {
    val context = LocalContext.current
    val vm: TopPlacesViewModel = hiltViewModel()
    val state by vm.state.collectAsStateWithLifecycle()
    LaunchedEffect(deviceId) { vm.open(deviceId) }
    val days = state.days
    if (!state.available) return

    HorizontalDivider()
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(tr("places.title", "Top places"), fontWeight = FontWeight.SemiBold)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            PERIODS.forEach { d ->
                FilterChip(
                    selected = days == d,
                    onClick = { vm.setDays(deviceId, d) },
                    label = { Text("$d " + tr("places.days", "days")) },
                )
            }
        }
        val rows = state.places
        when {
            rows == null -> Muted(tr("places.loading", "Loading..."))
            rows.isEmpty() -> Muted(tr("places.empty", "No halts of 10+ minutes in this period."))
            else -> rows.forEachIndexed { i, place ->
                val name = placeName(app, place.latitude, place.longitude)
                    ?: "%.5f, %.5f".format(place.latitude, place.longitude)
                val last = com.gpstracking.core.parseTime(place.lastVisit)?.let { formatDateTime(it) } ?: place.lastVisit
                Column(
                    Modifier
                        .fillMaxWidth()
                        .clickable {
                            // The map app of the phone's choice, with the spot marked.
                            val uri = Uri.parse("geo:${place.latitude},${place.longitude}?q=${place.latitude},${place.longitude}")
                            runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, uri)) }
                        }
                        .padding(vertical = 2.dp),
                ) {
                    Text("${i + 1}. $name", fontWeight = FontWeight.Medium)
                    Muted(
                        tr(
                            "places.summary",
                            "{visits} visits · total {total} · longest {longest} · last {last}",
                            "visits" to place.visits.toString(),
                            "total" to formatDurationMin(place.totalMinutes),
                            "longest" to formatDurationMin(place.longestMinutes),
                            "last" to last,
                        ),
                    )
                }
            }
        }
    }
}
