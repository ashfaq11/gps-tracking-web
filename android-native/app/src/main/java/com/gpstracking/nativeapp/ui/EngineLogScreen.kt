package com.gpstracking.nativeapp.ui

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
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.gpstracking.core.DeviceCommand
import com.gpstracking.core.formatDateTime
import com.gpstracking.core.parseTime
import com.gpstracking.nativeapp.App
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

private const val PAGE = 50

/**
 * Engine cut-off log (admin): every cut and restore sent to a tracker -- who asked, when, and what
 * came of it. Newest first; "Load more" reads the next page.
 */
@Composable
fun EngineLogScreen(app: App) {
    var query by androidx.compose.runtime.saveable.rememberSaveable { androidx.compose.runtime.mutableStateOf("") }
    var filter by rememberSaveable { mutableStateOf("all") }
    val entries = remember { mutableStateListOf<DeviceCommand>() }
    var total by remember { mutableStateOf(0) }
    var page by remember { mutableStateOf(0) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    suspend fun loadPage(next: Int, replace: Boolean) {
        loading = true
        try {
            val result = app.api.engineAudit(next, PAGE, filter.takeIf { it != "all" })
            if (replace) entries.clear()
            entries.addAll(result.entries)
            total = result.total
            page = next
            error = null
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            error = messageFor(e)
        } finally {
            loading = false
        }
    }

    LaunchedEffect(filter) { loadPage(1, replace = true) }

    Column(Modifier.fillMaxSize()) {
        Row(Modifier.padding(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            listOf("all", "cut", "restore").forEach { option ->
                FilterChip(selected = filter == option, onClick = { filter = option }, label = { Text(tr("engineLog.action.$option", option)) })
            }
        }
        SearchField(query, { query = it })
        ErrorText(error)
        if (loading && entries.isEmpty()) {
            Loading()
            return@Column
        }
        if (entries.isEmpty() && error == null) {
            Muted(tr("engineLog.empty", "No engine cut or restore has been sent yet."), Modifier.padding(16.dp))
            return@Column
        }
        LazyColumn(contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            val shownEntries = if (query.isBlank()) entries else entries.filter { c ->
                listOfNotNull(c.deviceId?.let(app.fleet::labelFor), c.deviceId, c.requestedBy, c.action).any { it.contains(query.trim(), ignoreCase = true) }
            }
            items(shownEntries, key = { it.id }) { c ->
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(
                                (c.deviceId?.let(app.fleet::labelFor) ?: "--"),
                                fontWeight = FontWeight.SemiBold,
                                modifier = Modifier.weight(1f),
                            )
                            Text(tr("engineLog.action.${c.action}", c.action), color = if (c.action == "cut") Tones.danger else MaterialTheme.colorScheme.primary)
                        }
                        Muted(listOfNotNull(parseTime(c.requestedAt)?.let { formatDateTime(it) }, c.requestedBy).joinToString(" · "))
                        Text(resultText(c), style = MaterialTheme.typography.bodyMedium)
                    }
                }
            }
            if (entries.size < total) {
                item {
                    OutlinedButton(
                        onClick = { scope.launch { loadPage(page + 1, replace = false) } },
                        enabled = !loading,
                        modifier = Modifier.fillMaxWidth(),
                    ) { Text(tr("native.engineLog.more", "Load more")) }
                }
            }
        }
    }
}

/** "Confirmed", or "Not sent: the ignition was on" -- the server's reason in words. */
@Composable
private fun resultText(c: DeviceCommand): String {
    val status = tr("engineLog.status.${c.status}", c.status)
    if (c.status != "failed" && c.status != "expired") return status
    val error = c.error ?: return status
    val reason = tr("engine.error.$error", "")
    return reason.ifBlank { "$status: $error" }
}
