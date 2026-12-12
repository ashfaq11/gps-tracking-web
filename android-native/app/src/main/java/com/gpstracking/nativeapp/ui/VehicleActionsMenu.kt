package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.DateRange
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.core.DeviceStatus
import com.gpstracking.core.formatDateTime
import com.gpstracking.core.formatSpeed
import com.gpstracking.core.positionMayBeOld
import com.gpstracking.core.statusOf
import com.gpstracking.core.time
import com.gpstracking.core.todayIst
import com.gpstracking.nativeapp.App

/**
 * What a long press on a vehicle (a Vehicles row or a vehicle on the live map) opens:
 * Share location, History, Reports and Vehicle details. Each reuses the existing
 * screen; the buttons follow the account's switches (share, history, reports).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun VehicleActionsMenu(app: App, deviceId: String, onHistory: (String) -> Unit, onDismiss: () -> Unit) {
    val context = LocalContext.current
    val account by app.session.user.collectAsStateWithLifecycle()
    val devices by app.fleet.devices.collectAsStateWithLifecycle()
    val latest by app.fleet.latest.collectAsStateWithLifecycle()
    val device = devices.firstOrNull { it.deviceId == deviceId }
    val fix = latest[deviceId]
    var details by remember { mutableStateOf(false) }
    var report by remember { mutableStateOf(false) }

    if (details) {
        VehicleDetailsSheet(app, deviceId) { details = false; onDismiss() }
        return
    }
    if (report) {
        VehicleReportSheet(app, deviceId, todayIst()) { report = false; onDismiss() }
        return
    }
    ModalBottomSheet(onDismissRequest = onDismiss) {
        Column(Modifier.fillMaxWidth().navigationBarsPadding().padding(bottom = 12.dp)) {
            Text(
                device?.label ?: deviceId,
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
                modifier = Modifier.padding(horizontal = 24.dp, vertical = 8.dp),
            )
            if (account?.hasFeature("share") != false) {
                val lastKnown = tr("share.lastKnown", "Last known position - may not be where it is now")
                val label = device?.label ?: deviceId
                MenuRow(Icons.Default.Share, tr("native.menu.shareLocation", "Share location"), enabled = fix != null) {
                    val f = fix ?: return@MenuRow
                    val old = statusOf(device?.lastSeen) == DeviceStatus.OFFLINE || f.positionMayBeOld()
                    shareText(
                        context,
                        label,
                        listOfNotNull(
                            label,
                            "${formatDateTime(f.time())} · ${formatSpeed(f.speedKmh ?: 0)}",
                            if (old) lastKnown else null,
                            mapsLink(f.latitude, f.longitude),
                        ).joinToString("\n"),
                    )
                    onDismiss()
                }
            }
            if (account?.hasFeature("history") != false) {
                MenuRow(Icons.Default.DateRange, tr("nav.history", "History")) { onDismiss(); onHistory(deviceId) }
            }
            if (account?.hasFeature("reports") != false) {
                MenuRow(Icons.AutoMirrored.Filled.List, tr("nav.reports", "Reports")) { report = true }
            }
            MenuRow(Icons.Default.Info, tr("native.vehicle.details", "Vehicle details")) { details = true }
        }
    }
}

@Composable
private fun MenuRow(icon: ImageVector, label: String, enabled: Boolean = true, onClick: () -> Unit) {
    val tint = if (enabled) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline
    Row(
        Modifier.fillMaxWidth().clickable(enabled = enabled, onClick = onClick).padding(horizontal = 24.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, contentDescription = null, tint = tint)
        Spacer(Modifier.width(16.dp))
        Text(label, color = if (enabled) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.outline)
    }
}
