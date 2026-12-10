package com.gpstracking.nativeapp.ui

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.pulltorefresh.PullToRefreshState
import androidx.compose.material3.pulltorefresh.rememberPullToRefreshState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.gpstracking.nativeapp.R
import kotlinx.coroutines.launch

/** Height of the road band once fully pulled (and while refreshing). */
private val BAND = 64.dp

/**
 * Pull down to reload a page. `onRefresh` starts the reload (it need not wait); the band
 * shows for a moment so the pull is acknowledged. The content must scroll for the pull to
 * register. Instead of the stock spinner, a little car drives onto a road as you pull, and
 * keeps driving along it while the page reloads.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PullRefresh(onRefresh: suspend () -> Unit, content: @Composable () -> Unit) {
    var refreshing by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val state = rememberPullToRefreshState()
    PullToRefreshBox(
        isRefreshing = refreshing,
        onRefresh = {
            if (!refreshing) {
                refreshing = true
                scope.launch {
                    try {
                        onRefresh()
                    } finally {
                        refreshing = false
                    }
                }
            }
        },
        modifier = Modifier.fillMaxSize(),
        state = state,
        indicator = { CarRefreshIndicator(state, refreshing, Modifier.align(Alignment.TopCenter)) },
    ) { content() }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CarRefreshIndicator(state: PullToRefreshState, refreshing: Boolean, modifier: Modifier) {
    val pulled = state.distanceFraction.coerceIn(0f, 1.4f)
    val shown = if (refreshing) 1f else pulled.coerceAtMost(1f)
    if (shown <= 0f) return
    // While refreshing the car loops across and the road's dashes stream past; while pulling
    // both follow the finger.
    val loop by rememberInfiniteTransition(label = "pull-car").animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(1400, easing = LinearEasing), RepeatMode.Restart),
        label = "pull-car-x",
    )
    val road = MaterialTheme.colorScheme.primary
    val label = when {
        refreshing -> tr("native.refresh.busy", "Refreshing…")
        pulled >= 1f -> tr("native.refresh.release", "Release to refresh")
        else -> tr("native.refresh.pull", "Pull to refresh")
    }
    BoxWithConstraints(
        modifier.fillMaxWidth().height(BAND * shown).clipToBounds()
            .background(MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.6f))
            .semantics { contentDescription = label },
    ) {
        val travel = maxWidth + 48.dp
        val progress = if (refreshing) loop else pulled.coerceAtMost(1f) * 0.45f
        Text(
            label,
            style = MaterialTheme.typography.labelMedium,
            fontWeight = FontWeight.SemiBold,
            color = MaterialTheme.colorScheme.onPrimaryContainer,
            modifier = Modifier.align(Alignment.TopCenter).padding(top = 6.dp),
        )
        Canvas(Modifier.fillMaxWidth().height(4.dp).align(Alignment.BottomCenter).offset(y = (-12).dp)) {
            val dash = 16.dp.toPx()
            val gap = 12.dp.toPx()
            drawLine(
                road,
                Offset(0f, size.height / 2),
                Offset(size.width, size.height / 2),
                strokeWidth = size.height,
                pathEffect = PathEffect.dashPathEffect(floatArrayOf(dash, gap), -progress * (dash + gap) * 6),
            )
        }
        // The vehicle art is drawn nose-up for the map; turned a quarter it drives to the right.
        Image(
            painterResource(R.drawable.veh_car),
            contentDescription = null,
            modifier = Modifier.align(Alignment.BottomStart)
                .offset(x = travel * progress - 40.dp, y = (-6).dp)
                .size(32.dp)
                .graphicsLayer { rotationZ = 90f },
        )
    }
}
