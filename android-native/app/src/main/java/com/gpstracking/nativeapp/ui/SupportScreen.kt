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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.background
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import android.content.Intent
import android.net.Uri
import com.gpstracking.core.ApiException
import com.gpstracking.core.Forms
import com.gpstracking.core.SupportMessage
import com.gpstracking.core.SupportTicket
import com.gpstracking.core.SupportTicketDetail
import com.gpstracking.core.SupportTicketIn
import com.gpstracking.core.formatDateTime
import com.gpstracking.core.parseTime
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.BuildConfig
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/**
 * Support: write to the operator from inside the app and read the answers in a thread. A customer sees their
 * own tickets, an admin everybody's (with the customer's name and an Open/Closed filter). Opening a ticket goes
 * to [SupportThreadScreen]. A server without the route (404) shows a plain note instead.
 */
@Composable
fun SupportScreen(app: App, onOpen: (Long) -> Unit) {
    val user by app.session.user.collectAsStateWithLifecycle()
    val isAdmin = user?.isAdmin == true
    var tickets by remember { mutableStateOf<List<SupportTicket>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var unavailable by remember { mutableStateOf(false) }
    var filter by remember { mutableStateOf<String?>(null) }
    var creating by remember { mutableStateOf(false) }
    var phones by remember { mutableStateOf<List<String>>(emptyList()) }
    var editingPhones by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    // No numbers set (or an older server): nothing to show to a customer.
    LaunchedEffect(Unit) {
        phones = try { app.api.supportContact().phones } catch (e: CancellationException) { throw e } catch (e: Exception) { emptyList() }
    }

    suspend fun load() {
        error = null
        try {
            tickets = app.api.supportTickets(filter)
            app.support.refresh()
        } catch (e: CancellationException) {
            throw e
        } catch (e: ApiException) {
            if (e.status == 404) {
                unavailable = true
                tickets = emptyList()
            } else {
                error = messageFor(e)
            }
        } catch (e: Exception) {
            error = messageFor(e)
        }
    }
    LaunchedEffect(filter) { load() }

    val allLabel = tr("support.all", "All")
    val openLabel = tr("support.status.open", "Open")
    val closedLabel = tr("support.status.closed", "Closed")

    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp, top = 8.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Muted(
                tr(if (isAdmin) "support.hint.admin" else "support.hint", "Write to us about a problem or a question, and read our answers here."),
                Modifier.weight(1f),
            )
            if (!unavailable) Button(onClick = { creating = true }) { Text(tr("support.new", "New ticket")) }
        }
        if (phones.isNotEmpty() || isAdmin) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                phones.forEach { n ->
                    OutlinedButton(
                        onClick = { context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + Uri.encode(n)))) },
                        modifier = Modifier.padding(end = 6.dp),
                    ) { Text(tr("support.call", "Call {number}", "number" to n), maxLines = 1) }
                }
                if (isAdmin) TextButton(onClick = { editingPhones = true }) {
                    Text(tr(if (phones.isEmpty()) "support.phones.add" else "support.phones.edit", if (phones.isEmpty()) "Add support number" else "Edit numbers"))
                }
            }
        }
        Row(Modifier.padding(horizontal = 8.dp)) {
            TextButton(onClick = { filter = null }) { Text(allLabel, fontWeight = if (filter == null) FontWeight.Bold else FontWeight.Normal) }
            TextButton(onClick = { filter = "open" }) { Text(openLabel, fontWeight = if (filter == "open") FontWeight.Bold else FontWeight.Normal) }
            TextButton(onClick = { filter = "closed" }) { Text(closedLabel, fontWeight = if (filter == "closed") FontWeight.Bold else FontWeight.Normal) }
            TextButton(onClick = { scope.launch { load() } }) { Text(tr("geofence.refresh", "Refresh")) }
        }
        error?.let { Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(16.dp)) }
        val list = tickets
        if (list == null) {
            if (error != null) RetryPanel { scope.launch { load() } } else SkeletonRows(5)
            return@Column
        }
        if (unavailable) {
            Muted(tr("support.unavailable", "Support is not available on this server yet."), Modifier.padding(16.dp))
            return@Column
        }
        if (list.isEmpty()) {
            Muted(tr("support.empty", "No tickets yet."), Modifier.padding(horizontal = 16.dp, vertical = 12.dp))
            return@Column
        }
        LazyColumn(
            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 4.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            items(list, key = { it.id }) { t ->
                Card(Modifier.fillMaxWidth().clickable { onOpen(t.id) }) {
                    Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Box(
                            Modifier.size(9.dp).background(
                                if (t.unread) MaterialTheme.colorScheme.primary else androidx.compose.ui.graphics.Color.Transparent,
                                CircleShape,
                            ),
                        )
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(t.subject, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Muted((if (isAdmin) t.userName + " · " else "") + t.lastMessage)
                        }
                        Column(horizontalAlignment = Alignment.End) {
                            Text(
                                if (t.status == "closed") closedLabel else openLabel,
                                style = MaterialTheme.typography.labelMedium,
                                color = if (t.status == "closed") MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.primary,
                            )
                            Muted(agoText(parseTime(t.lastMessageAt)))
                        }
                    }
                }
            }
        }
    }

    if (editingPhones) {
        SupportPhonesDialog(app, phones, onDismiss = { editingPhones = false }) { saved ->
            phones = saved
            editingPhones = false
        }
    }

    if (creating) {
        NewTicketDialog(app, onDismiss = { creating = false }) { id ->
            creating = false
            onOpen(id)
        }
    }
}

/** Admin: the numbers customers can call from Support, one per line (up to 5). Saving none hides the option. */
@Composable
private fun SupportPhonesDialog(app: App, current: List<String>, onDismiss: () -> Unit, onSaved: (List<String>) -> Unit) {
    val scope = rememberCoroutineScope()
    var text by remember { mutableStateOf(current.joinToString("\n")) }
    var busy by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf<String?>(null) }
    val numbers = text.split('\n', ',').map { it.trim() }.filter { it.isNotEmpty() }.distinct()
    val invalid = numbers.size > 5 || numbers.any { Forms.mobile(it) != null }
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text(tr("support.phones.title", "Support numbers")) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = text,
                    onValueChange = { text = it.take(200) },
                    minLines = 2,
                    maxLines = 5,
                    isError = invalid,
                    label = { Text(tr("support.phones.label", "Phone numbers, one per line")) },
                )
                Muted(
                    if (invalid) tr("support.phones.invalid", "Enter valid numbers, at most 5.")
                    else tr("support.phones.hint", "Customers see a Call button for each. Leave empty to hide it."),
                )
                failed?.let { ErrorText(it) }
            }
        },
        confirmButton = {
            TextButton(
                enabled = !busy && !invalid,
                onClick = {
                    busy = true
                    failed = null
                    scope.launch {
                        try {
                            val saved = app.api.setSupportContact(numbers)
                            busy = false
                            onSaved(saved.phones)
                        } catch (e: CancellationException) {
                            throw e
                        } catch (e: Exception) {
                            busy = false
                            failed = messageFor(e)
                        }
                    }
                },
            ) { Text(tr("common.save", "Save")) }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = onDismiss) { Text(tr("common.cancel", "Cancel")) } },
    )
}

@Composable
private fun NewTicketDialog(app: App, onDismiss: () -> Unit, onCreated: (Long) -> Unit) {
    val scope = rememberCoroutineScope()
    val devices by app.fleet.devices.collectAsStateWithLifecycle()
    var subject by remember { mutableStateOf("") }
    var message by remember { mutableStateOf("") }
    var deviceId by remember { mutableStateOf<String?>(null) }
    var menu by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf<String?>(null) }
    val noVehicle = tr("support.vehicle.none", "Not about a vehicle")
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text(tr("support.new", "New ticket")) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = subject,
                    onValueChange = { subject = it.take(120) },
                    singleLine = true,
                    label = { Text(tr("support.subject", "Subject")) },
                )
                OutlinedTextField(
                    value = message,
                    onValueChange = { message = it.take(4000) },
                    minLines = 3,
                    maxLines = 6,
                    label = { Text(tr("support.message", "Message")) },
                )
                Box {
                    OutlinedButton(onClick = { menu = true }) {
                        Text(deviceId?.let { app.fleet.labelFor(it) } ?: noVehicle, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                        DropdownMenuItem(text = { Text(noVehicle) }, onClick = { deviceId = null; menu = false })
                        devices.forEach { d ->
                            DropdownMenuItem(text = { Text(app.fleet.labelFor(d.deviceId)) }, onClick = { deviceId = d.deviceId; menu = false })
                        }
                    }
                }
                failed?.let { ErrorText(it) }
            }
        },
        confirmButton = {
            TextButton(
                enabled = !busy && subject.isNotBlank() && message.isNotBlank(),
                onClick = {
                    busy = true
                    failed = null
                    scope.launch {
                        try {
                            val t = app.api.openSupportTicket(SupportTicketIn(subject.trim(), message.trim(), deviceId, BuildConfig.VERSION_NAME))
                            busy = false
                            onCreated(t.id)
                        } catch (e: CancellationException) {
                            throw e
                        } catch (e: Exception) {
                            busy = false
                            failed = messageFor(e)
                        }
                    }
                },
            ) { Text(tr("support.send", "Send")) }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = onDismiss) { Text(tr("common.cancel", "Cancel")) } },
    )
}

/** One ticket's thread: bubbles, a reply box, and Close / Reopen. Reading it clears the unread mark. */
@Composable
fun SupportThreadScreen(app: App, id: Long) {
    val user by app.session.user.collectAsStateWithLifecycle()
    val isAdmin = user?.isAdmin == true
    var thread by remember { mutableStateOf<SupportTicketDetail?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var reply by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    suspend fun load() {
        error = null
        try {
            thread = app.api.supportTicket(id)
            app.support.refresh() // reading clears the mark
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            error = messageFor(e)
        }
    }
    LaunchedEffect(id) { load() }

    val staffLabel = tr("support.staff", "Support")
    val openLabel = tr("support.status.open", "Open")
    val closedLabel = tr("support.status.closed", "Closed")
    val myRole = if (isAdmin) "admin" else "customer"

    Column(Modifier.fillMaxSize()) {
        error?.let { Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(16.dp)) }
        val t = thread
        if (t == null) {
            if (error != null) RetryPanel { scope.launch { load() } } else SkeletonRows(4)
            return@Column
        }
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(t.subject, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                Muted(
                    (if (isAdmin) t.userName + " · " else "") +
                        (if (t.status == "closed") closedLabel else openLabel) +
                        (t.deviceId?.let { " · " + app.fleet.labelFor(it) } ?: "") +
                        (t.appVersion?.let { " · $it" } ?: ""),
                )
            }
            val toggleTo = if (t.status == "open") "closed" else "open"
            TextButton(
                enabled = !busy,
                onClick = {
                    busy = true
                    scope.launch {
                        try {
                            thread = app.api.setSupportStatus(id, toggleTo)
                        } catch (e: CancellationException) {
                            throw e
                        } catch (e: Exception) {
                            error = messageFor(e)
                        }
                        busy = false
                    }
                },
            ) { Text(if (t.status == "open") tr("support.close", "Close ticket") else tr("support.reopen", "Reopen")) }
        }
        LazyColumn(
            Modifier.weight(1f),
            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            items(t.messages, key = { it.id }) { m -> Bubble(m, mine = m.authorRole == myRole, staffLabel = staffLabel) }
        }
        Row(Modifier.fillMaxWidth().padding(12.dp), verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(
                value = reply,
                onValueChange = { reply = it.take(4000) },
                modifier = Modifier.weight(1f),
                maxLines = 4,
                placeholder = { Text(tr("support.reply.placeholder", "Write a reply")) },
            )
            Button(
                enabled = !busy && reply.isNotBlank(),
                onClick = {
                    val text = reply.trim()
                    busy = true
                    scope.launch {
                        try {
                            app.api.replySupport(id, text)
                            reply = ""
                            load()
                        } catch (e: CancellationException) {
                            throw e
                        } catch (e: Exception) {
                            error = messageFor(e)
                        }
                        busy = false
                    }
                },
            ) { Text(tr("support.send", "Send")) }
        }
    }
}

@Composable
private fun Bubble(m: SupportMessage, mine: Boolean, staffLabel: String) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = if (mine) Arrangement.End else Arrangement.Start) {
        Card(
            Modifier.fillMaxWidth(0.85f),
            colors = CardDefaults.cardColors(
                containerColor = if (mine) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceVariant,
            ),
        ) {
            Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    if (m.authorRole == "admin") staffLabel else m.authorName,
                    style = MaterialTheme.typography.labelSmall,
                    fontWeight = FontWeight.Bold,
                )
                Text(m.body, style = MaterialTheme.typography.bodyMedium)
                parseTime(m.createdAt)?.let { Muted(formatDateTime(it)) }
            }
        }
    }
}
