package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.foundation.layout.offset
import androidx.compose.ui.platform.LocalDensity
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
 * `speed` is the label above it, empty for none.
 */
@Composable
fun ReplayMarker(vehicleType: String, position: () -> Offset?, rotation: () -> Float, speed: () -> String) {
    val density = LocalDensity.current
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
            speed(),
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
            Image(halo, contentDescription = null, modifier = Modifier.size(MARKER).graphicsLayer { rotationZ = rotation() })
            Image(art, contentDescription = null, modifier = Modifier.size(30.dp).graphicsLayer { rotationZ = rotation() })
        }
    }
}
