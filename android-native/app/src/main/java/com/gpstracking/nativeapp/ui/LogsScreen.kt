package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.background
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
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.Card
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.gpstracking.core.LogEntry
import com.gpstracking.core.LogFile
import com.gpstracking.core.LogPage
import com.gpstracking.core.formatDate
import com.gpstracking.core.formatDateTimeSeconds
import com.gpstracking.core.parseTime
import com.gpstracking.nativeapp.App
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import java.time.LocalDate

private const val PAGE_SIZE = 50
private val ERROR_RED = Color(0xFFDC2626)
private val WARNING_AMBER = Color(0xFFB45309)

/**
 * Administrators: the server's log files -- one per week, the API's and the
 * gateway's warnings and errors -- read a page at a time, newest first.
 * Opens on the latest week; the dropdown picks another. Filter by level or
 * any text (a request id from an error message finds that request's lines),
 * tap a record for its traceback. The level switch decides what the server
 * writes from now on: errors only, or warnings too.
 */
@Composable
fun LogsScreen(app: App) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val listState = rememberLazyListState()
    var files by remember { mutableStateOf<List<LogFile>?>(null) }
    var file by rememberSaveable { mutableStateOf<String?>(null) }
    var level by rememberSaveable { mutableStateOf<String?>(null) }
    var query by rememberSaveable { mutableStateOf("") }
    var applied by rememberSaveable { mutableStateOf("") }
    var page by rememberSaveable { mutableIntStateOf(1) }
    var data by remember { mutableStateOf<LogPage?>(null) }
    var serverLevel by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var loading by remember { mutableStateOf(false) }
    var reload by remember { mutableIntStateOf(0) }

    LaunchedEffect(reload) {
        try {
            val list = app.api.logFiles()
            files = list
            // The latest week by default -- and again if the one shown is gone.
            if (file == null || list.none { it.name == file }) file = list.firstOrNull { !it.packets }?.name ?: list.firstOrNull()?.name
            serverLevel = app.api.logLevel().level
            error = null
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            error = messageFor(e)
        }
    }

    LaunchedEffect(file, level, applied, page, reload) {
        val name = file ?: return@LaunchedEffect
        loading = true
        try {
            data = app.api.logEntries(name, page, PAGE_SIZE, level, applied)
            error = null
            listState.scrollToItem(0)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            error = messageFor(e)
        } finally {
            loading = false
        }
    }

    LazyColumn(Modifier.fillMaxSize(), state = listState, contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        item {
            SectionCard(tr("native.logs.level", "What the server writes")) {
                Muted(tr("native.logs.levelHint", "Errors only, or warnings too. Takes effect at once and stays after a restart."))
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf("ERROR" to tr("native.logs.errorsOnly", "Errors only"), "WARNING" to tr("native.logs.withWarnings", "Errors + warnings")).forEach { (value, label) ->
                        FilterChip(
                            selected = serverLevel == value,
                            onClick = {
                                scope.launch {
                                    runCatching { app.api.setLogLevel(value) }
                                        .onSuccess { serverLevel = it.level }
                                        .onFailure { error = messageFor(it) }
                                }
                            },
                            label = { Text(label) },
                        )
                    }
                }
            }
        }
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                val list = files.orEmpty()
                val current = list.firstOrNull { it.name == file }
                VehicleDropdown(
                    current?.let { weekLabel(it) } ?: tr("native.logs.noFiles", "No log files yet"),
                    list.map<LogFile, Pair<String?, String>> { it.name to weekLabel(it) },
                    onPick = { picked -> file = picked; page = 1 },
                    modifier = Modifier.weight(1f),
                )
                IconButton(onClick = { reload++ }) { Icon(Icons.Default.Refresh, contentDescription = tr("native.logs.refresh", "Refresh")) }
            }
        }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                listOf(null to tr("native.kind.all", "All"), "ERROR" to tr("native.logs.errors", "Errors"), "WARNING" to tr("native.logs.warnings", "Warnings")).forEach { (value, label) ->
                    FilterChip(selected = level == value, onClick = { level = value; page = 1 }, label = { Text(label) })
                }
            }
        }
        item {
            OutlinedTextField(
                value = query,
                onValueChange = { query = it.take(100) },
                label = { Text(tr("native.logs.search", "Search text or request id")) },
                singleLine = true,
                trailingIcon = {
                    IconButton(onClick = { applied = query.trim(); page = 1 }) {
                        Icon(Icons.Default.Search, contentDescription = tr("native.logs.search", "Search text or request id"))
                    }
                },
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                keyboardActions = KeyboardActions(onSearch = { applied = query.trim(); page = 1 }),
                modifier = Modifier.fillMaxWidth(),
            )
        }
        item { ErrorText(error) }
        val shown = data
        when {
            files?.isEmpty() == true -> item { Muted(tr("native.logs.empty", "Nothing logged yet -- no errors so far."), Modifier.padding(vertical = 8.dp)) }
            shown == null -> if (error == null) item { Loading() }
            else -> {
                item {
                    Muted(
                        tr("native.logs.count", "{count} record(s) · newest first · times in IST", "count" to shown.total) +
                            if (loading) " · …" else "",
                    )
                }
                if (shown.entries.isEmpty()) item { Muted(tr("native.logs.none", "No records match."), Modifier.padding(vertical = 8.dp)) }
                items(shown.entries, key = { it.line }) { entry ->
                    LogEntryCard(entry) { shareText(context, "Log ${shown.name} line ${entry.line}", entryText(entry)) }
                }
                if (shown.pages > 1) {
                    item {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            OutlinedButton(enabled = page > 1 && !loading, onClick = { page-- }) { Text("‹ " + tr("native.logs.newer", "Newer")) }
                            Text(tr("native.logs.page", "Page {page} of {pages}", "page" to shown.page, "pages" to shown.pages))
                            OutlinedButton(enabled = page < shown.pages && !loading, onClick = { page++ }) { Text(tr("native.logs.older", "Older") + " ›") }
                        }
                    }
                }
            }
        }
    }
}

/** "19 Oct 2026 – 25 Oct 2026 · 12 KB", the packet log marked as such. */
@Composable
private fun weekLabel(f: LogFile): String {
    val start = runCatching { formatDate(LocalDate.parse(f.weekStart)) }.getOrDefault(f.weekStart)
    val end = runCatching { formatDate(LocalDate.parse(f.weekEnd)) }.getOrDefault(f.weekEnd)
    val kind = if (f.packets) " · " + tr("native.logs.packets", "packets") else ""
    return "$start – $end$kind · ${sizeText(f.sizeBytes)}"
}

private fun sizeText(bytes: Long): String = when {
    bytes >= 1_048_576 -> String.format(java.util.Locale.ENGLISH, "%.1f MB", bytes / 1_048_576.0)
    bytes >= 1024 -> "${bytes / 1024} KB"
    else -> "$bytes B"
}

/** One record: when (IST), how bad, who wrote it, what -- tap for the rest. */
@Composable
private fun LogEntryCard(entry: LogEntry, onShare: () -> Unit) {
    var open by rememberSaveable(entry.line) { mutableStateOf(false) }
    // White on the red and amber; the quiet levels take the theme's own pair, readable in both themes.
    val (color, onColor) = when (entry.level) {
        "ERROR", "CRITICAL" -> ERROR_RED to Color.White
        "WARNING" -> WARNING_AMBER to Color.White
        else -> MaterialTheme.colorScheme.surfaceVariant to MaterialTheme.colorScheme.onSurfaceVariant
    }
    Card(Modifier.fillMaxWidth().clickable { open = !open }) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    entry.level ?: entry.source.uppercase(),
                    color = onColor,
                    style = MaterialTheme.typography.labelSmall,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.background(color, RoundedCornerShape(4.dp)).padding(horizontal = 6.dp, vertical = 2.dp),
                )
                Text(
                    parseTime(entry.at)?.let { formatDateTimeSeconds(it) } ?: entry.at,
                    style = MaterialTheme.typography.labelMedium,
                    modifier = Modifier.weight(1f),
                )
                IconButton(onClick = onShare) { Icon(Icons.Default.Share, contentDescription = tr("native.logs.share", "Share record")) }
            }
            Muted(listOfNotNull(entry.source, entry.logger, entry.requestId).joinToString(" · "))
            Text(
                entry.message,
                fontFamily = FontFamily.Monospace,
                style = MaterialTheme.typography.bodySmall,
                maxLines = if (open) Int.MAX_VALUE else 3,
                overflow = TextOverflow.Ellipsis,
            )
            entry.details?.let { details ->
                if (open) {
                    Text(details, fontFamily = FontFamily.Monospace, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                } else {
                    Muted(tr("native.logs.more", "Tap for the full traceback"))
                }
            }
        }
    }
}

private fun entryText(e: LogEntry): String =
    listOfNotNull(
        "${parseTime(e.at)?.let { formatDateTimeSeconds(it) } ?: e.at} IST ${e.level ?: e.source}",
        listOfNotNull(e.source, e.logger, e.requestId?.let { "request $it" }).joinToString(" · "),
        e.message,
        e.details,
    ).joinToString("\n")
