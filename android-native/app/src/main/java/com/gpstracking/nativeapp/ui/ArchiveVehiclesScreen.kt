package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.gpstracking.core.Device
import com.gpstracking.core.parseTime
import com.gpstracking.nativeapp.App
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/**
 * Archive vehicles (admin): tick the vehicles that were sold, returned or retired and hide them from
 * the Vehicles list and the live map -- many at once -- or bring archived ones back. Nothing is
 * deleted: history, reports and the subscription stay as they are. Each change is
 * `PUT /devices/{id}/archived`, one after another.
 */
@Composable
fun ArchiveVehiclesScreen(app: App) {
    // false = the active vehicles (to archive), true = the archived ones (to restore).
    var showArchived by remember { mutableStateOf(false) }
    var active by remember { mutableStateOf<List<Device>?>(null) }
    var archived by remember { mutableStateOf<List<Device>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var query by remember { mutableStateOf("") }
    var selected by remember { mutableStateOf<Set<String>>(emptySet()) }
    var working by remember { mutableStateOf(false) }
    var progress by remember { mutableStateOf<Pair<Int, Int>?>(null) }
    // (done, failed, first error message) of the last run.
    var result by remember { mutableStateOf<Triple<Int, Int, String?>?>(null) }
    var confirming by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    suspend fun load() {
        error = null
        try {
            active = app.api.devices()
            archived = app.api.archivedDevices()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            error = messageFor(e)
        }
    }
    LaunchedEffect(Unit) { load() }

    val archiving = !showArchived
    val list = if (showArchived) archived else active
    val needle = query.trim().lowercase()
    val shown = list.orEmpty()
        .filter { needle.isEmpty() || it.deviceId.lowercase().contains(needle) || it.label.lowercase().contains(needle) }
        .sortedBy { it.label.lowercase() }
    val allShownSelected = shown.isNotEmpty() && shown.all { it.deviceId in selected }

    if (confirming) {
        val count = selected.size
        AlertDialog(
            onDismissRequest = { confirming = false },
            title = { Text(if (archiving) tr("archivemgr.archive", "Archive selected") else tr("archivemgr.restore", "Restore selected")) },
            text = {
                Text(
                    if (archiving) {
                        tr("archivemgr.confirmArchive", "Hide {count} vehicles from the lists and the map? You can restore them.", "count" to count)
                    } else {
                        tr("archivemgr.confirmRestore", "Restore {count} vehicles?", "count" to count)
                    },
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    confirming = false
                    val ids = selected.toList()
                    val archive = archiving
                    scope.launch {
                        working = true
                        result = null
                        var done = 0
                        var failed = 0
                        var firstError: String? = null
                        for ((i, id) in ids.withIndex()) {
                            progress = (i + 1) to ids.size
                            try {
                                app.api.setDeviceArchived(id, archive)
                                done++
                            } catch (e: CancellationException) {
                                throw e
                            } catch (e: Exception) {
                                failed++
                                if (firstError == null) firstError = messageFor(e)
                            }
                        }
                        progress = null
                        working = false
                        selected = emptySet()
                        result = Triple(done, failed, firstError)
                        load()
                        app.fleet.refresh()
                    }
                }) { Text(if (archiving) tr("archivemgr.archive", "Archive selected") else tr("archivemgr.restore", "Restore selected")) }
            },
            dismissButton = { TextButton(onClick = { confirming = false }) { Text(tr("common.cancel", "Cancel")) } },
        )
    }

    Column(Modifier.fillMaxSize()) {
        Muted(
            tr(
                "archivemgr.subtitle",
                "Archived vehicles are hidden from the Vehicles list and the live map. Their history, reports and subscription stay as they are.",
            ),
            Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
        )
        Row(Modifier.padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(
                selected = !showArchived,
                enabled = !working,
                onClick = { showArchived = false; selected = emptySet(); result = null },
                label = { Text(tr("archivemgr.tab.active", "Active") + (active?.let { " (${it.size})" } ?: "")) },
            )
            FilterChip(
                selected = showArchived,
                enabled = !working,
                onClick = { showArchived = true; selected = emptySet(); result = null },
                label = { Text(tr("archivemgr.tab.archived", "Archived") + (archived?.let { " (${it.size})" } ?: "")) },
            )
        }
        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            placeholder = { Text(tr("archivemgr.search", "Search by name or id...")) },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
        )
        error?.let { Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(horizontal = 16.dp)) }
        result?.let { (done, failed, firstError) ->
            Text(
                if (failed > 0) {
                    tr("archivemgr.result.failed", "{done} done, {failed} failed. {error}", "done" to done, "failed" to failed, "error" to (firstError ?: ""))
                } else {
                    tr("archivemgr.result.ok", "{done} done.", "done" to done)
                },
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp),
                color = if (failed > 0) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface,
            )
        }
        when {
            list == null -> if (error == null) SkeletonRows(5, shape = SkeletonShape.VEHICLE) else Unit
            shown.isEmpty() -> Box(Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) {
                Text(
                    when {
                        needle.isNotEmpty() -> tr("devices.empty.noMatch.title", "No matching devices")
                        showArchived -> tr("archivemgr.empty.archived", "No archived vehicles.")
                        else -> tr("archivemgr.empty.active", "No vehicles.")
                    },
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            else -> {
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Checkbox(
                        checked = allShownSelected,
                        enabled = !working,
                        onCheckedChange = { on ->
                            val ids = shown.map { it.deviceId }
                            selected = if (on) selected + ids else selected - ids.toSet()
                        },
                    )
                    Text(tr("archivemgr.selectAll", "Select all shown"), modifier = Modifier.weight(1f))
                    Text(
                        tr("archivemgr.selected", "{count} selected", "count" to selected.size),
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(end = 8.dp),
                    )
                }
                Button(
                    enabled = !working && selected.isNotEmpty(),
                    onClick = { confirming = true },
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
                ) { Text(if (archiving) tr("archivemgr.archive", "Archive selected") else tr("archivemgr.restore", "Restore selected")) }
                progress?.let { (done, total) ->
                    Text(
                        if (archiving) {
                            tr("archivemgr.progress.archive", "Archiving {done} of {total}...", "done" to done, "total" to total)
                        } else {
                            tr("archivemgr.progress.restore", "Restoring {done} of {total}...", "done" to done, "total" to total)
                        },
                        modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp),
                    )
                }
                LazyColumn(Modifier.weight(1f), contentPadding = PaddingValues(vertical = 4.dp)) {
                    items(shown, key = { it.deviceId }) { device ->
                        val on = device.deviceId in selected
                        Row(
                            Modifier.fillMaxWidth()
                                .clickable(enabled = !working) {
                                    selected = if (on) selected - device.deviceId else selected + device.deviceId
                                }
                                .padding(horizontal = 8.dp, vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Checkbox(checked = on, enabled = !working, onCheckedChange = null, modifier = Modifier.padding(8.dp))
                            Column(Modifier.weight(1f)) {
                                Text(
                                    device.label,
                                    style = MaterialTheme.typography.titleSmall,
                                    fontWeight = FontWeight.SemiBold,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                if (device.label != device.deviceId) {
                                    Text(
                                        device.deviceId,
                                        fontFamily = FontFamily.Monospace,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                                Text(
                                    (device.ownerUsername?.takeIf { it.isNotBlank() } ?: tr("archivemgr.unassigned", "Unassigned")) +
                                        " · " +
                                        (device.lastSeen?.let { agoText(parseTime(it)) } ?: tr("archivemgr.never", "never reported")),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
