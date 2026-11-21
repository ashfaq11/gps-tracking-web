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
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.gpstracking.core.ApiException
import com.gpstracking.core.TopPlace
import com.gpstracking.core.formatDateTime
import com.gpstracking.core.formatDurationMin
import com.gpstracking.nativeapp.App
import kotlinx.coroutines.CancellationException

private val PERIODS = listOf(7, 14, 30)

/**
 * Where a vehicle stands most, in its details sheet: the spots it stopped for 10+ minutes over the
 * last 7, 14 or 30 days, longest total first. A row opens the spot in the map app. Shows nothing on
 * an older server (404).
 */
@Composable
fun TopPlacesSection(app: App, deviceId: String) {
    val context = LocalContext.current
    var days by remember(deviceId) { mutableStateOf(14) }
    var places by remember(deviceId) { mutableStateOf<List<TopPlace>?>(null) }
    var available by remember(deviceId) { mutableStateOf(true) }
    // The row whose "Name this place" dialog is open.
    var naming by remember(deviceId) { mutableStateOf<TopPlace?>(null) }
    val user by app.session.user.collectAsStateWithLifecycle()
    LaunchedEffect(deviceId, days) {
        places = null
        try {
            places = app.api.topPlaces(deviceId, days)
        } catch (e: CancellationException) {
            throw e
        } catch (e: ApiException) {
            if (e.status == 404) available = false
            places = emptyList()
        } catch (e: Exception) {
            places = emptyList()
        }
    }
    if (!available) return

    HorizontalDivider()
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(tr("places.title", "Top places"), fontWeight = FontWeight.SemiBold)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            PERIODS.forEach { d ->
                FilterChip(
                    selected = days == d,
                    onClick = { days = d },
                    label = { Text("$d " + tr("places.days", "days")) },
                )
            }
        }
        val rows = places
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
                    if (user?.isReadOnly != true) {
                        TextButton(onClick = { naming = place }) { Text(tr("saved.nameThis", "Name this place")) }
                    }
                }
            }
        }
    }
    naming?.let { p -> NamePlaceDialog(app, p.latitude, p.longitude) { naming = null } }
}
