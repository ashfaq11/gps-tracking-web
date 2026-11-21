package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.gpstracking.core.ApiException
import com.gpstracking.core.AttentionIssue
import com.gpstracking.core.TrackerAttention
import com.gpstracking.nativeapp.App
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/**
 * Trackers needing attention (admin): every tracker with something to fix -- an ignition wire that looks
 * unconnected, a nearly empty battery, a SIM plan ending -- one line per problem. Tapping one opens the vehicle.
 */
@Composable
fun AttentionScreen(app: App, onOpen: (String) -> Unit) {
    var rows by remember { mutableStateOf<List<TrackerAttention>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    suspend fun load() {
        error = null
        try {
            rows = app.api.trackersAttention()
        } catch (e: CancellationException) {
            throw e
        } catch (e: ApiException) {
            // An older server without the route: an empty list rather than an error.
            if (e.status == 404) rows = emptyList() else error = messageFor(e)
        } catch (e: Exception) {
            error = messageFor(e)
        }
    }
    LaunchedEffect(Unit) { load() }

    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp, top = 8.dp), horizontalArrangement = Arrangement.SpaceBetween) {
            Muted(
                tr("attention.hint", "Trackers with something to fix, so an installer or you can sort them out."),
                Modifier.weight(1f),
            )
            TextButton(onClick = { scope.launch { load() } }) { Text(tr("geofence.refresh", "Refresh")) }
        }
        error?.let { Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(16.dp)) }
        val list = rows
        if (list == null) {
            if (error != null) RetryPanel { scope.launch { load() } } else SkeletonRows(5)
            return@Column
        }
        if (list.isEmpty()) {
            Muted(tr("attention.empty", "All trackers look fine."), Modifier.padding(horizontal = 16.dp, vertical = 12.dp))
            return@Column
        }
        Text(
            tr("attention.summary", "{count} tracker(s) to look at", "count" to list.size),
            style = MaterialTheme.typography.titleSmall,
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
        )
        LazyColumn(
            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 4.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            items(list, key = { it.deviceId }) { row ->
                Card(Modifier.fillMaxWidth().clickable { onOpen(row.deviceId) }) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(row.name?.takeIf { it.isNotBlank() } ?: app.fleet.labelFor(row.deviceId), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                        row.issues.forEach { issue ->
                            Text(
                                issueText(issue),
                                style = MaterialTheme.typography.bodyMedium,
                                color = Color(0xFFB45309),
                                fontWeight = FontWeight.Medium,
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun issueText(issue: AttentionIssue): String {
    val date = apiDay(issue.detail)
    return when (issue.kind) {
        "ignition_unknown" -> tr("ignition.hint.unknown", "This tracker has never reported its ignition.")
        "ignition_stuck_off" -> tr("ignition.hint.stuck_off", "Ignition always reads off although the vehicle drives: the ignition wire may not be connected.")
        "ignition_stuck_on" -> tr("ignition.hint.stuck_on", "Ignition has read on for days: the wire may be on a permanent feed.")
        "battery_low" -> tr("attention.battery", "Battery almost empty")
        "sim_expiring" -> tr("attention.sim.ends", "SIM plan ends {date}", "date" to date)
        "sim_expired" -> tr("attention.sim.ended", "SIM plan ended {date}", "date" to date)
        else -> issue.kind
    }
}
