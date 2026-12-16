package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.nativeapp.App
import kotlinx.coroutines.launch

/**
 * The anti-theft switch of one vehicle, in its details sheet: armed, it alerts when the vehicle
 * moves while its ignition is off (a tow or a push). Shows nothing on an older server.
 */
@Composable
fun AntiTheftSection(app: App, deviceId: String) {
    val available by app.antiTheft.available.collectAsStateWithLifecycle()
    val armed by app.antiTheft.armed.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    var busy by remember(deviceId) { mutableStateOf(false) }
    var failed by remember(deviceId) { mutableStateOf(false) }
    // Does the tracker's ignition wire look connected? Anything but "ok" warns; an older server counts as ok.
    // Read from the fleet's list the sheet already loaded (healthy vehicles are absent from it): no request of its own.
    val problems by app.ignitionHealth.problems.collectAsStateWithLifecycle()
    val health = problems[deviceId] ?: "ok"
    // The change waiting for a yes: true = turn on despite the warning, false = turn off.
    var pending by remember(deviceId) { mutableStateOf<Boolean?>(null) }
    LaunchedEffect(deviceId) { app.antiTheft.load() }
    if (!available) return

    // Read here, in composition: the click handlers below are not composable.
    val warning = when (health) {
        "unknown" -> tr("antitheft.warn.unknown", "This tracker has never reported its ignition, so anti-theft cannot tell when the engine is off and will not alert.")
        "stuck_off" -> tr("antitheft.warn.stuck_off", "This tracker always reads ignition OFF although the vehicle drives. The ignition wire is probably not connected, so anti-theft would raise a false alarm on every drive.")
        "stuck_on" -> tr("antitheft.warn.stuck_on", "This tracker has read ignition ON for days. It is probably wired to a permanent feed, so anti-theft would never alert.")
        else -> ""
    }

    fun change(on: Boolean) {
        busy = true
        failed = false
        scope.launch {
            failed = !app.antiTheft.set(deviceId, on)
            busy = false
        }
    }

    HorizontalDivider()
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text(tr("antitheft.title", "Anti-theft"), fontWeight = FontWeight.SemiBold)
            Switch(
                checked = deviceId in armed,
                enabled = !busy,
                onCheckedChange = { on ->
                    // Turning off always asks; turning on asks when the ignition does not look connected.
                    if (!on || health != "ok") {
                        pending = on
                    } else {
                        change(true)
                    }
                },
            )
        }
        Muted(tr("antitheft.hint", "Alert me if this vehicle moves while its ignition is off - a tow or a push."))
        if (warning.isNotEmpty()) Text(warning, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.tertiary)
        if (failed) ErrorText(tr("antitheft.failed", "Could not change anti-theft mode. Try again."))
    }

    pending?.let { enabling ->
        AlertDialog(
            onDismissRequest = { pending = null },
            title = {
                Text(if (enabling) tr("antitheft.warn.title", "Ignition may not be connected") else tr("antitheft.title", "Anti-theft"))
            },
            text = {
                Text(if (enabling) warning else tr("antitheft.confirmOff", "Turn off anti-theft? You will not be alerted if this vehicle is moved while its engine is off."))
            },
            confirmButton = {
                TextButton(onClick = {
                    pending = null
                    change(enabling)
                }) {
                    Text(if (enabling) tr("antitheft.enableAnyway", "Enable anyway") else tr("antitheft.turnOff", "Turn off"))
                }
            },
            dismissButton = { TextButton(onClick = { pending = null }) { Text(tr("common.cancel", "Cancel")) } },
        )
    }
}
