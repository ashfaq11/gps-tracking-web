package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.weight
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.gpstracking.core.batteryBars
import com.gpstracking.core.Device
import com.gpstracking.core.DeviceStatus
import com.gpstracking.core.hasGpsLock
import com.gpstracking.core.statusOf
import com.gpstracking.nativeapp.App

/**
 * "Why isn't it reporting?": for a vehicle not heard from for over an hour, the likely reasons, worked
 * out from what the app already knows (SIM and subscription dates, the last signal and GPS reading).
 * Nothing at all while the vehicle is reporting.
 */
@Composable
fun NotReportingCard(app: App, device: Device) {
    val status = statusOf(device.lastSeen)
    if (status == DeviceStatus.LIVE || status == DeviceStatus.IDLE) return
    val spot = app.fleet.latest.value[device.deviceId]
    // Read the words here, in composition, and decide below which apply.
    val never = tr("notreporting.never", "It has never reported. Check that the tracker is powered, has a SIM with data, and that the server address was set on it.")
    val simEnded = tr("notreporting.sim", "The SIM plan has ended: the tracker cannot send anything until it is recharged.")
    val subEnded = tr("notreporting.subscription", "The subscription has expired, so positions are hidden until it is renewed.")
    val noLock = tr("notreporting.noLock", "Its last position had no GPS lock: it may be indoors, or its antenna is covered.")
    val battery = tr("notreporting.battery", "Its battery was almost empty at the last report.")
    val signal = tr("notreporting.signal", "Its mobile signal was very weak at the last report: it may be in a basement or an area with no coverage.")
    val power = tr("notreporting.power", "Check the tracker is still wired to the vehicle (a cut or disconnected wire switches it off) and that the SIM has data.")
    val parked = tr("notreporting.parked", "A parked tracker reports only every few minutes; give it one parked interval before worrying.")

    val reasons = buildList {
        if (device.lastSeen == null) add(never)
        if ((daysUntil(device.simExpiryDate) ?: 1L) < 0) add(simEnded)
        if (device.subscriptionStatus == "expired") add(subEnded)
        if (spot != null && !spot.hasGpsLock()) add(noLock)
        if ((device.batteryBars ?: 6) <= 2) add(battery)
        if ((device.gsmLevel ?: 4) <= 1) add(signal)
        if (device.lastSeen != null) {
            if (status == DeviceStatus.STALE) add(parked)
            add(power)
        }
    }
    val expanded = remember(device.deviceId) { mutableStateOf(false) }

    Surface(
        Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.medium,
        color = Color(0x1AD97706),
    ) {
        Column {
            Row(
                Modifier
                    .fillMaxWidth()
                    .clickable(role = Role.Button) { expanded.value = !expanded.value }
                    .padding(horizontal = 12.dp, vertical = 11.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("!", color = Color(0xFFB45309), fontWeight = FontWeight.Bold)
                Text(
                    tr("notreporting.title", "Why isn't it reporting?"),
                    modifier = Modifier.weight(1f),
                    fontWeight = FontWeight.SemiBold,
                )
                Text(if (expanded.value) "⌃" else "⌄", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (expanded.value) {
                Column(
                    Modifier.padding(start = 42.dp, end = 12.dp, bottom = 12.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    reasons.forEach { Text("• $it", style = MaterialTheme.typography.bodySmall) }
                }
            }
        }
    }
}
