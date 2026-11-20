package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.gpstracking.core.Announcement
import com.gpstracking.core.AnnouncementIn
import com.gpstracking.core.User
import com.gpstracking.core.formatDateTime
import com.gpstracking.core.parseTime
import com.gpstracking.nativeapp.App
import java.time.Instant
import java.time.temporal.ChronoUnit
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

private val LEVELS = listOf("info", "warning", "critical")

/** "Show for" choices, in days. The server allows up to 60. */
private val DURATIONS = listOf(1, 3, 7, 30)

/** "To: everyone", or "To: ravi, anita, kiran +2 more". */
@Composable
private fun audienceText(a: Announcement): String {
    val ids = a.userIds ?: return tr("announce.to.everyone", "To: everyone")
    val names = a.audience.orEmpty()
    val shown = names.take(3).joinToString(", ").ifEmpty { ids.size.toString() }
    val more = names.size - 3
    return tr("announce.to.names", "To: {names}{more}", "names" to shown, "more" to (if (more > 0) " +$more" else ""))
}

private fun isLive(a: Announcement, now: Instant): Boolean {
    val start = parseTime(a.startsAt) ?: return false
    val end = parseTime(a.endsAt) ?: return false
    return !now.isBefore(start) && now.isBefore(end)
}

/**
 * Announcements (admin): write a notice every signed-in account sees as a banner until it ends --
 * "maintenance tonight 2-3 am" -- and end one early. A critical notice cannot be dismissed by the
 * people who see it.
 */
@Composable
fun AnnouncementsScreen(app: App) {
    var title by remember { mutableStateOf("") }
    var body by remember { mutableStateOf("") }
    var level by remember { mutableStateOf("info") }
    var days by remember { mutableStateOf(7) }
    var push by remember { mutableStateOf(false) }
    // "Send to": everyone, or the accounts ticked in the list.
    var chosen by remember { mutableStateOf(false) }
    var accounts by remember { mutableStateOf<List<User>>(emptyList()) }
    var accountsError by remember { mutableStateOf<String?>(null) }
    var selected by remember { mutableStateOf<Set<Long>>(emptySet()) }
    var query by remember { mutableStateOf("") }
    var notices by remember { mutableStateOf<List<Announcement>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var publishing by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var formError by remember { mutableStateOf<String?>(null) }
    var ending by remember { mutableStateOf<Announcement?>(null) }
    val scope = rememberCoroutineScope()

    suspend fun load() {
        loading = true
        try {
            notices = app.api.allAnnouncements()
            error = null
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            error = messageFor(e)
        } finally {
            loading = false
        }
    }
    LaunchedEffect(Unit) { load() }
    // The account list is fetched the first time "Chosen accounts" is picked.
    LaunchedEffect(chosen) {
        if (chosen && accounts.isEmpty()) {
            try {
                accounts = app.api.users().filter { it.isActive }.sortedBy { it.username.lowercase() }
                accountsError = null
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                accountsError = messageFor(e)
            }
        }
    }

    ending?.let { notice ->
        AlertDialog(
            onDismissRequest = { ending = null },
            title = { Text(tr("announce.end", "End now")) },
            text = { Text(notice.title) },
            confirmButton = {
                TextButton(onClick = {
                    ending = null
                    scope.launch {
                        try {
                            app.api.endAnnouncement(notice.id)
                            app.announcements.refresh(app.api)
                            load()
                        } catch (e: CancellationException) {
                            throw e
                        } catch (e: Exception) {
                            error = messageFor(e)
                        }
                    }
                }) { Text(tr("announce.end", "End now"), color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton(onClick = { ending = null }) { Text(tr("common.cancel", "Cancel")) } },
        )
    }

    val now = Instant.now()
    LazyColumn(Modifier.fillMaxSize(), contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        item {
            SectionCard(tr("announce.new", "New announcement")) {
                Muted(tr("announce.subtitle", "Write a notice every signed-in account sees as a banner until it ends."))
                OutlinedTextField(
                    title, { title = it.take(80) },
                    label = { Text(tr("announce.field.title", "Headline")) },
                    singleLine = true, modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    body, { body = it.take(500) },
                    label = { Text(tr("announce.field.body", "Details (optional)")) },
                    minLines = 2, maxLines = 5, modifier = Modifier.fillMaxWidth(),
                )
                Text(tr("announce.field.level", "Importance"), style = MaterialTheme.typography.labelMedium)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    LEVELS.forEach { l ->
                        FilterChip(selected = level == l, onClick = { level = l }, label = { Text(tr("announce.level.$l", l)) })
                    }
                }
                Text(tr("announce.field.duration", "Show for"), style = MaterialTheme.typography.labelMedium)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    DURATIONS.forEach { d ->
                        FilterChip(selected = days == d, onClick = { days = d }, label = { Text(tr("announce.days", "{count} day(s)", "count" to d)) })
                    }
                }
                Text(tr("announce.field.audience", "Send to"), style = MaterialTheme.typography.labelMedium)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    FilterChip(selected = !chosen, onClick = { chosen = false }, label = { Text(tr("announce.audience.everyone", "Everyone")) })
                    FilterChip(selected = chosen, onClick = { chosen = true }, label = { Text(tr("announce.audience.chosen", "Chosen accounts")) })
                }
                if (chosen) {
                    OutlinedTextField(
                        query, { query = it },
                        label = { Text(tr("announce.audience.search", "Search accounts")) },
                        singleLine = true, modifier = Modifier.fillMaxWidth(),
                    )
                    Muted(tr("announce.audience.count", "{count} selected", "count" to selected.size))
                    if (accountsError != null) {
                        ErrorText(accountsError)
                    } else if (accounts.isEmpty()) {
                        Loading()
                    } else {
                        val q = query.trim().lowercase()
                        val shown = accounts.filter { q.isEmpty() || it.username.lowercase().contains(q) || (it.fullName ?: "").lowercase().contains(q) }
                        Column(Modifier.fillMaxWidth().heightIn(max = 240.dp).verticalScroll(rememberScrollState())) {
                            shown.forEach { u ->
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Checkbox(
                                        checked = u.id in selected,
                                        onCheckedChange = { on -> selected = if (on) selected + u.id else selected - u.id },
                                    )
                                    Text(u.username + " · " + u.role, style = MaterialTheme.typography.bodyMedium)
                                }
                            }
                        }
                    }
                    if (selected.isEmpty()) Muted(tr("announce.audience.hint", "Pick at least one account to publish."))
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(tr("announce.field.push", "Also send a push notification"), Modifier.weight(1f))
                    Switch(checked = push, onCheckedChange = { push = it })
                }
                ErrorText(formError)
                Button(
                    enabled = !publishing && title.isNotBlank() && (!chosen || selected.isNotEmpty()),
                    modifier = Modifier.fillMaxWidth(),
                    onClick = {
                        publishing = true
                        formError = null
                        scope.launch {
                            try {
                                app.api.createAnnouncement(
                                    AnnouncementIn(
                                        title = title.trim(),
                                        body = body.trim(),
                                        level = level,
                                        endsAt = Instant.now().plus(days.toLong(), ChronoUnit.DAYS).toString(),
                                        push = push,
                                        userIds = if (chosen) selected.toList() else null,
                                    ),
                                )
                                title = ""
                                body = ""
                                level = "info"
                                push = false
                                chosen = false
                                selected = emptySet()
                                query = ""
                                app.announcements.refresh(app.api)
                                load()
                            } catch (e: CancellationException) {
                                throw e
                            } catch (e: Exception) {
                                formError = messageFor(e)
                            } finally {
                                publishing = false
                            }
                        }
                    },
                ) { Text(tr("announce.publish", "Publish")) }
            }
        }
        item { ErrorText(error) }
        if (loading && notices.isEmpty()) {
            item { Loading() }
        } else if (notices.isEmpty() && error == null) {
            item { Muted(tr("announce.none", "No announcements yet.")) }
        }
        items(notices, key = { it.id }) { a ->
            val live = isLive(a, now)
            Card(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(
                            tr("announce.level.${a.level}", a.level),
                            style = MaterialTheme.typography.labelMedium,
                            color = when (a.level) {
                                "critical" -> Color(0xFFDC2626)
                                "warning" -> Color(0xFFB45309)
                                else -> MaterialTheme.colorScheme.primary
                            },
                            fontWeight = FontWeight.SemiBold,
                        )
                        Text(a.title, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                        Text(
                            if (live) tr("announce.live", "Live") else tr("announce.ended", "Ended"),
                            style = MaterialTheme.typography.labelMedium,
                            color = if (live) Color(0xFF047857) else MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    if (a.body.isNotBlank()) Text(a.body, style = MaterialTheme.typography.bodyMedium)
                    Muted(
                        tr("announce.by", "by {name}", "name" to a.author) + " · " +
                            (parseTime(a.startsAt)?.let { formatDateTime(it) } ?: "--") + " → " +
                            (parseTime(a.endsAt)?.let { formatDateTime(it) } ?: "--"),
                    )
                    Muted(audienceText(a))
                    if (live) {
                        OutlinedButton(onClick = { ending = a }) { Text(tr("announce.end", "End now")) }
                    }
                }
            }
        }
    }
}
