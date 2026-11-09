package com.gpstracking.nativeapp.ui

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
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
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.unit.dp
import com.gpstracking.core.DeviceStatus
import com.gpstracking.core.formatDurationMin
import com.gpstracking.core.parseTime

fun DeviceStatus.color(): Color = when (this) {
    DeviceStatus.LIVE -> StatusColors.live
    DeviceStatus.IDLE -> StatusColors.idle
    DeviceStatus.STALE -> StatusColors.stale
    DeviceStatus.OFFLINE -> StatusColors.offline
}

@Composable
fun StatusDot(status: DeviceStatus, modifier: Modifier = Modifier) {
    Box(modifier.size(10.dp), contentAlignment = Alignment.Center) {
        // An active (live) vehicle blinks: a ring that grows and fades behind the dot, all the time.
        if (status == DeviceStatus.LIVE) {
            val phase = rememberInfiniteTransition(label = "blink").animateFloat(
                initialValue = 0f,
                targetValue = 1f,
                animationSpec = infiniteRepeatable(tween(1300, easing = LinearEasing), RepeatMode.Restart),
                label = "blink-phase",
            )
            Box(
                Modifier
                    .size(10.dp)
                    .graphicsLayer {
                        val p = phase.value
                        scaleX = 1f + 1.8f * p
                        scaleY = 1f + 1.8f * p
                        alpha = 0.55f * (1f - p)
                    }
                    .background(status.color(), CircleShape),
            )
        }
        Box(Modifier.size(10.dp).background(status.color(), CircleShape))
    }
}

/**
 * "Halted 12m": how long a vehicle has been standing still, from the server's
 * `halted_since`, with the halted indigo dot. Nothing under a minute or when
 * it is moving (the server sends none).
 */
@Composable
fun HaltedPill(haltedSince: String?) {
    val since = parseTime(haltedSince) ?: return
    val minutes = java.time.Duration.between(since, java.time.Instant.now()).toMinutes()
    if (minutes < 1) return
    val indigo = Color(0xFF6366F1)
    Row(
        Modifier.background(indigo.copy(alpha = 0.14f), RoundedCornerShape(50)).padding(horizontal = 10.dp, vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(6.dp).background(indigo, CircleShape))
        Spacer(Modifier.width(6.dp))
        Text(
            tr("native.halted.for", "Halted {duration}", "duration" to formatDurationMin(minutes.toDouble())),
            color = indigo,
            style = MaterialTheme.typography.labelSmall,
        )
    }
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
