package com.gpstracking.nativeapp.ui

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.foundation.layout.offset
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.gpstracking.nativeapp.ui.map.MapLayers
import kotlin.math.roundToInt

private val MARKER = 44.dp
private val LABEL = 20.dp
private val WIDTH = 120.dp

/**
 * The replay vehicle, drawn over the map instead of as a map layer. A map
 * layer moves only once MapLibre has re-tiled its source on a worker
 * thread, a frame or more late and unevenly -- the stutter. Here each frame
 * only moves and turns two images: `position` (map pixels) and `rotation`
 * are read in the layout and draw phases, so playback never recomposes.
 * `speed` empty means standing still, which turns off the moving rings.
 * `label` is the km/h drawn above the vehicle (only while the replay plays), empty for none.
 */
@Composable
fun ReplayMarker(
    vehicleType: String,
    position: () -> Offset?,
    rotation: () -> Float,
    speed: () -> String,
    live: Boolean = false,
    parked: () -> Boolean = { false },
    label: () -> String = { "" },
) {
    val density = LocalDensity.current
    // Battery saver: no endless animation, the rings stand still.
    val saving by ((LocalContext.current.applicationContext as com.gpstracking.nativeapp.App).saver.active).collectAsStateWithLifecycle()
    val animated = if (saving) {
        remember { androidx.compose.runtime.mutableStateOf(0.35f) }
    } else {
        rememberInfiniteTransition(label = "pulse").animateFloat(
            initialValue = 0f,
            targetValue = 1f,
            animationSpec = infiniteRepeatable(tween(1300, easing = LinearEasing), RepeatMode.Restart),
            label = "pulse-phase",
        )
    }
    val phase by animated
    val halo = remember(density.density) { MapLayers.replayHalo(density.density).asImageBitmap() }
    val art = painterResource(MapLayers.vehicleArt(vehicleType))
    val half = with(density) { (WIDTH / 2).roundToPx() }
    val above = with(density) { (LABEL + MARKER / 2).roundToPx() }
    Column(
        Modifier
            .width(WIDTH)
            .offset {
                val p = position() ?: return@offset IntOffset(-100_000, -100_000)
                IntOffset(p.x.roundToInt() - half, p.y.roundToInt() - above)
            },
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(
            label(),
            modifier = Modifier.height(LABEL),
            textAlign = TextAlign.Center,
            style = TextStyle(
                color = Color(0xFF14532D),
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                shadow = Shadow(Color.White, blurRadius = 6f),
            ),
        )
        Box(Modifier.size(MARKER), contentAlignment = Alignment.Center) {
            // Google-style moving look, while a speed is shown: a steady blue
            // ring and a blue pulse blinking outward. Read in the draw phase only.
            Canvas(Modifier.size(MARKER)) {
                val moving = speed().isNotEmpty()
                // Moving: the blue ring and pulse. Standing still but live (a halt):
                // the indigo pulse alone. Neither for a vehicle that is not active.
                if (!moving && !live) return@Canvas
                if (moving) {
                    val blue = Color(0xFF4285F4)
                    val ring = 20.dp.toPx()
                    drawCircle(blue.copy(alpha = 0.18f), radius = ring)
                    drawCircle(blue.copy(alpha = 0.5f), radius = ring, style = Stroke(1.5.dp.toPx()))
                    drawCircle(blue.copy(alpha = 0.45f * (1f - phase)), radius = (12 + 24 * phase).dp.toPx())
                } else {
                    drawCircle(Color(0xFF6366F1).copy(alpha = 0.35f * (1f - phase)), radius = (10 + 18 * phase).dp.toPx())
                }
            }
            Image(halo, contentDescription = null, modifier = Modifier.size(MARKER).graphicsLayer { rotationZ = rotation() })
            Image(art, contentDescription = null, modifier = Modifier.size(30.dp).graphicsLayer { rotationZ = rotation() })
            // The halt's own P pin sits on this very spot, under the car. At a halt the car carries
            // a small P badge on its corner instead, so the halt is never hidden by the vehicle.
            if (parked()) {
                Box(
                    Modifier
                        .align(Alignment.TopEnd)
                        .offset(x = 4.dp, y = (-2).dp)
                        .size(18.dp)
                        .background(Color(0xFF4F46E5), CircleShape)
                        .border(1.5.dp, Color.White, CircleShape),
                    contentAlignment = Alignment.Center,
                ) {
                    Text("P", style = TextStyle(color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold))
                }
            }
        }
    }
}
