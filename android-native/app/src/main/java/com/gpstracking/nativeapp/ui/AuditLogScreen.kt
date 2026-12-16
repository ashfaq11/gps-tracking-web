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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.core.formatDateTime
import com.gpstracking.core.parseTime
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.ui.vm.AuditLogViewModel

/** From this many failed attempts, a line is shown red. */
private const val ALARMING_ATTEMPTS = 5

/**
 * Audit log (admin): who signed in or failed to, and what each administrator changed
 * (accounts, subscriptions, engine cut-off, products, orders). Newest first, "Load more"
 * reads the next page. A card on top lists failed sign-ins of the last 24 hours.
 */
@Composable
fun AuditLogScreen(app: App) {
    var query by androidx.compose.runtime.saveable.rememberSaveable { androidx.compose.runtime.mutableStateOf("") }
    val vm: AuditLogViewModel = hiltViewModel()
    val ui by vm.state.collectAsStateWithLifecycle()
    val filter = ui.filter
    val entries = ui.entries
    val failed = ui.failed
    val total = ui.total
    val loading = ui.loading
    val error = ui.error

    Column(Modifier.fillMaxSize()) {
        Row(Modifier.padding(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            listOf("all", "login", "failed", "changes").forEach { option ->
                FilterChip(selected = filter == option, onClick = { vm.setFilter(option) }, label = { Text(tr("audit.filter.$option", option)) })
            }
        }
        SearchField(query, { query = it })
        ErrorText(error)
        if (loading && entries.isEmpty()) {
            Loading()
            return@Column
        }
        LazyColumn(contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (failed.isNotEmpty()) {
                item {
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(tr("audit.failed.title", "Failed sign-ins (24 h)"), fontWeight = FontWeight.SemiBold)
                            failed.forEach { f ->
                                val who = f.username ?: tr("audit.unknownAccount", "Unknown account")
                                val line = listOf(
                                    who,
                                    f.ip ?: "--",
                                    tr("audit.failed.attempts", "{count} attempts", "count" to f.attempts),
                                    parseTime(f.lastAt)?.let { formatDateTime(it) } ?: "",
                                ).joinToString(" · ")
                                Text(
                                    line,
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = if (f.attempts >= ALARMING_ATTEMPTS) Tones.danger else MaterialTheme.colorScheme.onSurface,
                                )
                            }
                        }
                    }
                }
            }
            if (entries.isEmpty() && error == null) {
                item { Muted(tr("audit.none", "Nothing recorded yet."), Modifier.padding(vertical = 8.dp)) }
            }
            val shownEntries = if (query.isBlank()) entries else entries.filter { e ->
                listOfNotNull(e.actor, e.action, e.target, e.ip, e.detail).any { it.contains(query.trim(), ignoreCase = true) }
            }
            items(shownEntries, key = { it.id }) { e ->
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        val bad = e.action == "login_failed" || e.action == "relay.password_failed"
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(e.actor, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                            Text(
                                tr("audit.action.${e.action}", e.action),
                                color = if (bad) Tones.danger else MaterialTheme.colorScheme.primary,
                            )
                        }
                        Muted(listOfNotNull(parseTime(e.at)?.let { formatDateTime(it) }, e.target, e.ip).joinToString(" · "))
                        e.detail?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodyMedium) }
                    }
                }
            }
            if (filter != "changes" && entries.size < total) {
                item {
                    OutlinedButton(
                        onClick = { vm.loadMore() },
                        enabled = !loading,
                        modifier = Modifier.fillMaxWidth(),
                    ) { Text(tr("audit.more", "Load more")) }
                }
            }
        }
    }
}
