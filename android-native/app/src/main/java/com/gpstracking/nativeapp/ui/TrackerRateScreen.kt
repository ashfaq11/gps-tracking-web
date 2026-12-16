package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.core.parseTime
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.ui.vm.TrackerRateViewModel

private const val MIN_MOVING = 5
private const val MAX_MOVING = 18_000

private enum class Rate(val seconds: Int?) { FAST(10), NORMAL(30), SLOW(300), CUSTOM(null) }

/** 10 -> "10 s", 300 -> "5 min", 3600 -> "1 h", 5400 -> "1 h 30 min". */
private fun formatInterval(seconds: Int): String {
    val total = seconds.coerceAtLeast(0)
    val h = total / 3600
    val m = (total % 3600) / 60
    val s = total % 60
    val parts = ArrayList<String>()
    if (h > 0) parts.add("$h h")
    if (m > 0) parts.add("$m min")
    if (s > 0 || parts.isEmpty()) parts.add("$s s")
    return parts.joinToString(" ")
}

/**
 * Tracker report rate (admin): how often each tracker sends its position while the engine is on, for the
 * whole fleet. Tick vehicles, pick Fast / Normal / Slow (or your own seconds), apply. The server queues the
 * same TIMER command as the vehicle page, one per tracker; each reaches its tracker when it is online, and
 * the list shows what the tracker confirmed, what is still waiting, or why a request failed.
 * `GET /tracker-intervals`, changed with `POST /tracker-intervals`.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun TrackerRateScreen(app: App) {
    val vm: TrackerRateViewModel = hiltViewModel()
    val ui by vm.state.collectAsStateWithLifecycle()
    val rows = ui.rows
    val error = ui.error
    val queued = ui.queued
    val selected = ui.selected
    val working = ui.working
    var query by remember { mutableStateOf("") }
    var rate by remember { mutableStateOf(Rate.FAST) }
    var custom by remember { mutableStateOf("60") }
    var confirming by remember { mutableStateOf(false) }

    val moving: Int? = when (rate) {
        Rate.CUSTOM -> custom.trim().toIntOrNull()?.takeIf { it in MIN_MOVING..MAX_MOVING }
        else -> rate.seconds
    }
    val needle = query.trim().lowercase()
    val shown = rows.orEmpty()
        .filter { needle.isEmpty() || it.deviceId.lowercase().contains(needle) || (it.name ?: "").lowercase().contains(needle) }
        .sortedBy { (it.name?.takeIf { n -> n.isNotBlank() } ?: it.deviceId).lowercase() }
    val allShownSelected = shown.isNotEmpty() && shown.all { it.deviceId in selected }

    if (confirming && moving != null) {
        val every = formatInterval(moving)
        AlertDialog(
            onDismissRequest = { confirming = false },
            title = { Text(tr("trackerrate.apply", "Apply to {count} selected", "count" to selected.size)) },
            text = {
                Text(
                    tr("trackerrate.confirm", "Set {count} trackers to report every {every} while driving? The parked rate is kept.", "count" to selected.size, "every" to every) +
                        if (moving <= 10) "\n\n" + tr("trackerrate.fastWarning", "Faster reporting uses more SIM data and stores more positions.") else "",
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    confirming = false
                    vm.apply(moving)
                }) { Text(tr("trackerrate.apply", "Apply to {count} selected", "count" to selected.size)) }
            },
            dismissButton = { TextButton(onClick = { confirming = false }) { Text(tr("common.cancel", "Cancel")) } },
        )
    }

    Column(Modifier.fillMaxSize()) {
        Muted(
            tr(
                "trackerrate.subtitle",
                "How often each tracker reports its position while the engine is on. Faster = smoother routes and more accurate distance, but more SIM data (about 5-6 times from 30 s to 10 s). Slower saves data but cuts corners. Changes reach a tracker when it is online.",
            ),
            Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
        )
        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            placeholder = { Text(tr("trackerrate.search", "Search by name or id...")) },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
        )
        // Four chips may not fit one line on a narrow phone: they wrap instead of running off the edge.
        FlowRow(Modifier.padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for (r in Rate.entries) {
                FilterChip(
                    selected = rate == r,
                    enabled = !working,
                    onClick = { rate = r },
                    label = {
                        Text(
                            when (r) {
                                Rate.FAST -> tr("trackerrate.preset.fast", "Fast ({every})", "every" to formatInterval(10))
                                Rate.NORMAL -> tr("trackerrate.preset.normal", "Normal ({every})", "every" to formatInterval(30))
                                Rate.SLOW -> tr("trackerrate.preset.slow", "Slow ({every})", "every" to formatInterval(300))
                                Rate.CUSTOM -> tr("trackerrate.preset.custom", "Custom")
                            },
                            maxLines = 1,
                        )
                    },
                )
            }
        }
        if (rate == Rate.CUSTOM) {
            val customHint = tr("trackerrate.customHint", "Enter a whole number from 5 to 18000 seconds.")
            OutlinedTextField(
                value = custom,
                onValueChange = { custom = it.filter { c -> c.isDigit() }.take(5) },
                label = { Text(tr("trackerrate.customLabel", "Seconds while driving")) },
                supportingText = { if (moving == null) Text(customHint) },
                isError = moving == null,
                singleLine = true,
                enabled = !working,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
            )
        }
        error?.let { Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp)) }
        queued?.let {
            Text(
                tr("trackerrate.result", "Queued for {count} trackers.", "count" to it),
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp),
            )
        }
        when {
            rows == null -> if (error == null) SkeletonRows(5) else Unit
            rows.isNullOrEmpty() -> Box(Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) {
                Text(tr("trackerrate.empty", "No vehicles yet."), color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            else -> {
                Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(
                        checked = allShownSelected,
                        enabled = !working,
                        onCheckedChange = { on ->
                            vm.selectAll(shown.map { it.deviceId }, on)
                        },
                    )
                    Text(tr("trackerrate.selectAll", "Select all shown"), modifier = Modifier.weight(1f))
                    Text(
                        tr("trackerrate.selected", "{count} selected", "count" to selected.size),
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(end = 8.dp),
                    )
                }
                Button(
                    enabled = !working && selected.isNotEmpty() && moving != null,
                    onClick = { confirming = true },
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
                ) { Text(tr("trackerrate.apply", "Apply to {count} selected", "count" to selected.size)) }
                if (shown.isEmpty()) {
                    Box(Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) {
                        Text(tr("devices.empty.noMatch.title", "No matching devices"), color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
                LazyColumn(Modifier.weight(1f), contentPadding = PaddingValues(vertical = 4.dp)) {
                    items(shown, key = { it.deviceId }) { row ->
                        val on = row.deviceId in selected
                        Row(
                            Modifier.fillMaxWidth()
                                .clickable(enabled = !working) { vm.toggle(row.deviceId) }
                                .padding(horizontal = 8.dp, vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Checkbox(checked = on, enabled = !working, onCheckedChange = null, modifier = Modifier.padding(8.dp))
                            Column(Modifier.weight(1f)) {
                                Text(
                                    row.name?.takeIf { it.isNotBlank() } ?: row.deviceId,
                                    style = MaterialTheme.typography.titleSmall,
                                    fontWeight = FontWeight.SemiBold,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                if (!row.name.isNullOrBlank()) {
                                    Text(
                                        row.deviceId,
                                        fontFamily = FontFamily.Monospace,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                                Text(
                                    (
                                        row.current?.let {
                                            tr("trackerrate.setting", "Every {moving} driving / {parked} parked", "moving" to formatInterval(it.movingS), "parked" to formatInterval(it.parkedS))
                                        } ?: tr("trackerrate.notSet", "Not set (tracker default)")
                                        ) + " · " +
                                        (row.lastSeen?.let { agoText(parseTime(it)) } ?: tr("trackerrate.never", "never reported")),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                                val pending = row.pending
                                val why = row.lastError
                                if (pending != null) {
                                    Text(
                                        tr("trackerrate.waiting", "Waiting: every {every}", "every" to formatInterval(pending.movingS)),
                                        style = MaterialTheme.typography.labelMedium,
                                        color = Tones.warning,
                                    )
                                } else if (why != null) {
                                    val reason = when (why) {
                                        "no_reply" -> tr("trackerrate.reason.noReply", "no reply from the tracker")
                                        "expired" -> tr("trackerrate.reason.expired", "tracker was not online in time")
                                        else -> why
                                    }
                                    Text(
                                        tr("trackerrate.failed", "Failed: {reason}", "reason" to reason),
                                        style = MaterialTheme.typography.labelMedium,
                                        color = MaterialTheme.colorScheme.error,
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
