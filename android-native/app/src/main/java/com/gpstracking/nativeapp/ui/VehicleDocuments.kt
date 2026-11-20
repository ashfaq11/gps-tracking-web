package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.gpstracking.core.DOCUMENT_KINDS
import com.gpstracking.core.VehicleDocument
import com.gpstracking.core.VehicleDocumentIn
import com.gpstracking.nativeapp.App
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import java.time.LocalDate

/** Red once past, amber within a week, green otherwise. */
@Composable
private fun documentColor(days: Int): Color = when {
    days < 0 -> MaterialTheme.colorScheme.error
    days <= 7 -> Color(0xFFD97706)
    else -> StatusColors.live
}

@Composable
private fun documentWhen(days: Int): String = when {
    days < 0 -> tr("doc.overdue", "{days} days overdue", "days" to -days)
    days == 0 -> tr("doc.today", "Due today")
    else -> tr("doc.left", "{days} days left", "days" to days)
}

@Composable
private fun documentKindName(kind: String): String =
    tr("doc.kind.$kind", kind.replaceFirstChar { it.uppercase() })

/**
 * Insurance, PUC, RC, fitness, permit and next-service dates of one vehicle, inside its details sheet.
 * The server pushes a reminder a week and a day ahead. An older server has no such route: the section
 * then shows nothing at all.
 */
@Composable
fun DocumentsSection(app: App, deviceId: String) {
    val scope = rememberCoroutineScope()
    var rows by remember(deviceId) { mutableStateOf<List<VehicleDocument>?>(null) }
    var available by remember(deviceId) { mutableStateOf(true) }
    var error by remember(deviceId) { mutableStateOf<String?>(null) }
    var editing by remember(deviceId) { mutableStateOf(false) }
    var kind by remember(deviceId) { mutableStateOf("insurance") }
    var date by remember(deviceId) { mutableStateOf("") }
    var note by remember(deviceId) { mutableStateOf("") }
    var repeat by remember(deviceId) { mutableStateOf("") }
    val badDate = tr("native.subscription.badDate", "Dates are YYYY-MM-DD, e.g. 2027-03-31.")

    suspend fun load() {
        try {
            rows = app.api.vehicleDocuments(deviceId)
            available = true
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            available = false
        }
    }
    LaunchedEffect(deviceId) { load() }
    if (!available) return

    HorizontalDivider()
    Text(tr("doc.title", "Documents & service"), fontWeight = FontWeight.SemiBold)
    ErrorText(error)
    val list = rows.orEmpty()
    if (rows == null) {
        Loading()
    } else if (list.isEmpty() && !editing) {
        Muted(tr("doc.empty", "No dates added yet."))
    }
    list.forEach { d ->
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text(documentKindName(d.kind), fontWeight = FontWeight.Medium)
                Text(documentWhen(d.daysLeft), color = documentColor(d.daysLeft), fontWeight = FontWeight.SemiBold)
            }
            Muted(listOfNotNull(d.expiresOn, d.note?.takeIf { it.isNotBlank() }).joinToString(" · "))
            val markDone = tr("doc.done", "Mark service done")
            val editLabel = tr("doc.edit", "Edit")
            val deleteLabel = tr("doc.delete", "Delete")
            Row(Modifier.horizontalScroll(rememberScrollState())) {
                if (d.repeatDays != null) {
                    TextButton(onClick = {
                        scope.launch {
                            try {
                                app.api.vehicleServiceDone(deviceId, d.kind)
                                error = null
                                load()
                            } catch (e: CancellationException) {
                                throw e
                            } catch (e: Exception) {
                                error = messageFor(e)
                            }
                        }
                    }) { Text(markDone) }
                }
                TextButton(onClick = {
                    kind = d.kind
                    date = d.expiresOn
                    note = d.note.orEmpty()
                    repeat = d.repeatDays?.toString().orEmpty()
                    error = null
                    editing = true
                }) { Text(editLabel) }
                TextButton(onClick = {
                    scope.launch {
                        try {
                            app.api.deleteVehicleDocument(deviceId, d.kind)
                            error = null
                            load()
                        } catch (e: CancellationException) {
                            throw e
                        } catch (e: Exception) {
                            error = messageFor(e)
                        }
                    }
                }) { Text(deleteLabel, color = MaterialTheme.colorScheme.error) }
            }
        }
    }

    if (editing) {
        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            items(DOCUMENT_KINDS) { k ->
                FilterChip(selected = kind == k, onClick = { kind = k }, label = { Text(documentKindName(k)) })
            }
        }
        OutlinedTextField(
            date, { date = it.trim() },
            label = { Text(tr("doc.date", "Due date") + " (YYYY-MM-DD)") },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii),
            modifier = Modifier.fillMaxWidth(),
        )
        OutlinedTextField(
            note, { note = it.take(200) },
            label = { Text(tr("doc.note", "Note")) },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
        )
        if (kind == "service") {
            OutlinedTextField(
                repeat, { repeat = it.filter(Char::isDigit).take(4) },
                label = { Text(tr("doc.repeat", "Repeat every (days)")) },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                modifier = Modifier.fillMaxWidth(),
            )
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton(onClick = {
                scope.launch {
                    try {
                        // Checked up front, so a typo never reaches the server.
                        LocalDate.parse(date)
                        val days = if (kind == "service") repeat.toIntOrNull()?.takeIf { it in 1..3650 } else null
                        app.api.putVehicleDocument(deviceId, kind, VehicleDocumentIn(date, note.trim().ifBlank { null }, days))
                        error = null
                        editing = false
                        load()
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: java.time.format.DateTimeParseException) {
                        error = badDate
                    } catch (e: Exception) {
                        error = messageFor(e)
                    }
                }
            }) { Text(tr("common.save", "Save")) }
            TextButton(onClick = { editing = false; error = null }) { Text(tr("common.cancel", "Cancel")) }
        }
    } else {
        OutlinedButton(onClick = {
            kind = "insurance"
            date = ""
            note = ""
            repeat = ""
            error = null
            editing = true
        }) { Text(tr("doc.add", "Add a date")) }
    }
}

/** Dashboard card: dates past or due within 30 days, soonest first; tap opens the vehicle. Hidden when none. */
@Composable
fun DocumentsDueCard(app: App, onOpen: (String) -> Unit) {
    var rows by remember { mutableStateOf<List<VehicleDocument>>(emptyList()) }
    LaunchedEffect(Unit) {
        // An older server, or no network: no card rather than an error on the dashboard.
        rows = try {
            app.api.documentsDue(30)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            emptyList()
        }
    }
    if (rows.isEmpty()) return
    SectionCard(tr("doc.due.title", "Due soon")) {
        Muted(tr("doc.due.hint", "Insurance, PUC, service and other dates due in 30 days or already past."))
        rows.take(10).forEach { d ->
            Row(
                Modifier.fillMaxWidth().clickable { onOpen(d.deviceId) }.padding(vertical = 4.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(app.fleet.labelFor(d.deviceId) + " · " + documentKindName(d.kind), Modifier.weight(1f))
                Text(documentWhen(d.daysLeft), color = documentColor(d.daysLeft), fontWeight = FontWeight.SemiBold)
            }
        }
    }
}
