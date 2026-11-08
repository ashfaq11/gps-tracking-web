package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import com.gpstracking.core.DeviceStatus

fun DeviceStatus.color(): Color = when (this) {
    DeviceStatus.LIVE -> StatusColors.live
    DeviceStatus.IDLE -> StatusColors.idle
    DeviceStatus.STALE -> StatusColors.stale
    DeviceStatus.OFFLINE -> StatusColors.offline
}

@Composable
fun StatusDot(status: DeviceStatus, modifier: Modifier = Modifier) {
    Box(modifier.size(10.dp).background(status.color(), CircleShape))
}

/** Ignition on/off/unknown, as a small pill. */
@Composable
fun IgnitionPill(on: Boolean?) {
    if (on == null) return
    val (bg, fg) = if (on) Color(0x2216A34A) to StatusColors.live else MaterialTheme.colorScheme.surfaceVariant to MaterialTheme.colorScheme.onSurfaceVariant
    Row(
        Modifier.background(bg, RoundedCornerShape(50)).padding(horizontal = 10.dp, vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(6.dp).background(fg, CircleShape))
        Spacer(Modifier.width(6.dp))
        Text(if (on) tr("native.ignition.on", "Ignition on") else tr("native.ignition.off", "Ignition off"), color = fg, style = MaterialTheme.typography.labelSmall)
    }
}
