package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.nativeapp.App

private val IGNITION_HINTS = mapOf(
    "unknown" to "This tracker has never reported its ignition.",
    "stuck_off" to "Ignition always reads off although the vehicle drives: the ignition wire may not be connected.",
    "stuck_on" to "Ignition has read on for days: the wire may be on a permanent feed.",
)

/**
 * A small amber "Ignition?" marker for a vehicle whose tracker's ignition wire looks wrong; tap it to read why.
 * Nothing at all when the ignition looks fine or the list could not be loaded.
 */
@Composable
fun IgnitionChip(app: App, deviceId: String) {
    val problems by app.ignitionHealth.problems.collectAsStateWithLifecycle()
    val status = problems[deviceId]
    var open by remember { mutableStateOf(false) }
    if (status != null) {
        Column(Modifier.clickable { open = !open }) {
            Text(
                "\u26A0 " + tr("ignition.chip", "Ignition?"),
                style = MaterialTheme.typography.bodySmall,
                color = Color(0xFFB45309),
                fontWeight = FontWeight.Medium,
            )
            if (open) Muted(tr("ignition.hint.$status", IGNITION_HINTS[status].orEmpty()))
        }
    }
}
