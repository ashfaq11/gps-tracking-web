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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.gpstracking.core.AuditEvent
import com.gpstracking.core.FailedLogin
import com.gpstracking.core.formatDateTime
import com.gpstracking.core.parseTime
import com.gpstracking.nativeapp.App
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

private const val PAGE = 50

/** From this many failed attempts, a line is shown red. */
private const val ALARMING_ATTEMPTS = 5

/** The change families, each fetched as one request and merged, newest first. */
private val CHANGE_FAMILIES = listOf("user.", "subscription.", "relay.", "product.", "order.", "announcement.")

/** What each filter asks the API for; "changes" is the families above instead. */
private fun actionFor(filter: String): String? = when (filter) {
    "login" -> "login"
    "failed" -> "login_failed"
    else -> null
}

/**
 * Audit log (admin): who signed in or failed to, and what each administrator changed
 * (accounts, subscriptions, engine cut-off, products, orders). Newest first, "Load more"
 * reads the next page. A card on top lists failed sign-ins of the last 24 hours.
 */
@Composable
fun AuditLogScreen(app: App) {
    var query by androidx.compose.runtime.saveable.rememberSaveable { androidx.compose.runtime.mutableStateOf("") }
    var filter by rememberSaveable { mutableStateOf("all") }
    val entries = remember { mutableStateListOf<AuditEvent>() }
    var failed by remember { mutableStateOf<List<FailedLogin>>(emptyList()) }
    var total by remember { mutableStateOf(0) }
    var page by remember { mutableStateOf(0) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    suspend fun loadPage(next: Int, replace: Boolean) {
        loading = true
        try {
            if (filter == "changes") {
                val merged = coroutineScope {
                    CHANGE_FAMILIES.map { family -> async { app.api.auditEvents(1, PAGE, family).entries } }
                        .map { it.await() }
                        .flatten()
                        .sortedWith(compareByDescending<AuditEvent> { it.at }.thenByDescending { it.id })
                        .take(PAGE * 2)
                }
                entries.clear()
                entries.addAll(merged)
                total = merged.size
                page = 1
            } else {
                val result = app.api.auditEvents(next, PAGE, actionFor(filter))
                if (replace) entries.clear()
                entries.addAll(result.entries)
                total = result.total
                page = next
            }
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
    LaunchedEffect(Unit) {
        failed = try {
            app.api.failedLogins(24)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            emptyList()
        }
    }

    Column(Modifier.fillMaxSize()) {
        Row(Modifier.padding(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            listOf("all", "login", "failed", "changes").forEach { option ->
                FilterChip(selected = filter == option, onClick = { filter = option }, label = { Text(tr("audit.filter.$option", option)) })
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
                        onClick = { scope.launch { loadPage(page + 1, replace = false) } },
                        enabled = !loading,
                        modifier = Modifier.fillMaxWidth(),
                    ) { Text(tr("audit.more", "Load more")) }
                }
            }
        }
    }
}
