package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Card
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.core.formatDateTime
import com.gpstracking.nativeapp.App
import java.time.Instant

/** Recent alerts on this phone, newest first; tap one to open the vehicle. */
@Composable
fun AlertsScreen(app: App, onOpen: (String) -> Unit) {
    val entries by app.history.entries.collectAsStateWithLifecycle()
    Column(Modifier.fillMaxSize()) {
        if (entries.isEmpty()) {
            Muted(tr("native.alerts.empty", "No alerts yet. They appear here when a vehicle starts, stops or its ignition switches."), Modifier.padding(16.dp))
            return@Column
        }
        TextButton(onClick = { app.history.clear() }, modifier = Modifier.padding(horizontal = 8.dp)) { Text(tr("dash.clear", "Clear")) }
        LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            items(entries) { e ->
                Card(Modifier.fillMaxWidth().clickable { onOpen(e.deviceId) }) {
                    Column(Modifier.padding(14.dp)) {
                        Text(e.title, fontWeight = FontWeight.SemiBold)
                        Muted("${e.text} · ${formatDateTime(Instant.ofEpochMilli(e.at))}")
                    }
                }
            }
        }
    }
}
