package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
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
    LaunchedEffect(deviceId) { app.antiTheft.load() }
    if (!available) return

    HorizontalDivider()
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text(tr("antitheft.title", "Anti-theft"), fontWeight = FontWeight.SemiBold)
            Switch(
                checked = deviceId in armed,
                enabled = !busy,
                onCheckedChange = { on ->
                    busy = true
                    failed = false
                    scope.launch {
                        failed = !app.antiTheft.set(deviceId, on)
                        busy = false
                    }
                },
            )
        }
        Muted(tr("antitheft.hint", "Alert me if this vehicle moves while its ignition is off - a tow or a push."))
        if (failed) ErrorText(tr("antitheft.failed", "Could not change anti-theft mode. Try again."))
    }
}
