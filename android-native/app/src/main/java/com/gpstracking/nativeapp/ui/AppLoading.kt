package com.gpstracking.nativeapp.ui

import androidx.compose.animation.core.LinearEasing
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.width
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.gpstracking.nativeapp.R

/**
 * The waiting sign everywhere in the app: the app's own icon -- its blue
 * tile and pin, as on the home screen -- ringed by a spinner.
 */
@Composable
fun AppLoadingMark(modifier: Modifier = Modifier, size: Dp = 64.dp) {
    Box(modifier.size(size), contentAlignment = Alignment.Center) {
        CircularProgressIndicator(Modifier.fillMaxSize(), strokeWidth = 3.dp)
        Box(Modifier.padding(size / 8).fillMaxSize().shadow(2.dp, CircleShape).clip(CircleShape)) {
            Image(painterResource(R.drawable.ic_launcher_bg), contentDescription = null, modifier = Modifier.fillMaxSize())
            Image(painterResource(R.drawable.ic_launcher_fg), contentDescription = null, modifier = Modifier.fillMaxSize())
        }
    }
}

/** Which real row a placeholder imitates, so nothing jumps when the data arrives. */
enum class SkeletonShape {
    /** A card with three text lines (reports, admin lists). */
    CARD,

    /** A vehicle row: status circle, name and detail, status chip on the right. */
    VEHICLE,

    /** An alert row: small dot, title and time. */
    ALERT,

    /** Dashboard figures: two rows of two tiles, then a wide card. */
    TILES,
}

/**
 * A soft band of light sweeping across grey placeholders, left to right, once every 1.2 s:
 * the standard "loading" look. All placeholders under one [shimmerBrush] move together.
 */
@Composable
fun shimmerBrush(): Brush {
    val base = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.08f)
    val light = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.02f)
    // Reduced motion (animations off in system settings): a still grey, no sweep.
    val animate = LocalContext.current.let { ctx ->
        android.provider.Settings.Global.getFloat(ctx.contentResolver, android.provider.Settings.Global.ANIMATOR_DURATION_SCALE, 1f) != 0f
    }
    if (!animate) return SolidColor(base)
    val width = with(LocalDensity.current) { LocalConfiguration.current.screenWidthDp.dp.toPx() }
    val x by rememberInfiniteTransition(label = "shimmer").animateFloat(
        initialValue = -width,
        targetValue = width * 2,
        animationSpec = infiniteRepeatable(tween(1200, easing = LinearEasing), RepeatMode.Restart),
        label = "shimmer-x",
    )
    return Brush.linearGradient(
        colors = listOf(base, light, base),
        start = Offset(x - width / 2, 0f),
        end = Offset(x + width / 2, 0f),
    )
}

/** One grey placeholder block painted with the shared shimmer. */
@Composable
private fun Bone(brush: Brush, modifier: Modifier, shape: Shape = RoundedCornerShape(6.dp)) {
    Box(modifier.clip(shape).background(brush))
}

/**
 * Placeholder rows with a shimmer, where a list or page is still loading for the first time: it
 * says "something is coming here" and keeps the screen from jumping when the rows arrive, which a
 * lone spinner does not. [shape] picks the row it imitates.
 */
@Composable
fun SkeletonRows(rows: Int = 4, modifier: Modifier = Modifier, shape: SkeletonShape = SkeletonShape.CARD) {
    val brush = shimmerBrush()
    val loading = tr("app.loading", "Loading…")
    val card = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.45f)
    Column(
        modifier.fillMaxWidth().padding(16.dp).semantics { contentDescription = loading },
        verticalArrangement = Arrangement.spacedBy(if (shape == SkeletonShape.ALERT) 0.dp else 10.dp),
    ) {
        if (shape == SkeletonShape.TILES) {
            repeat(2) {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    repeat(2) {
                        Column(
                            Modifier.weight(1f).clip(RoundedCornerShape(14.dp)).background(card).padding(14.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Bone(brush, Modifier.fillMaxWidth(0.5f).height(10.dp))
                            Bone(brush, Modifier.fillMaxWidth(0.7f).height(20.dp))
                        }
                    }
                }
            }
            Bone(brush, Modifier.fillMaxWidth().height(160.dp), RoundedCornerShape(14.dp))
            return@Column
        }
        repeat(rows) { i ->
            // Slightly different line lengths per row, so it reads as a list, not a pattern.
            val first = 0.45f + (i % 3) * 0.1f
            when (shape) {
                SkeletonShape.VEHICLE -> Row(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(card).padding(horizontal = 14.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Bone(brush, Modifier.size(36.dp), CircleShape)
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Bone(brush, Modifier.fillMaxWidth(first).height(13.dp))
                        Bone(brush, Modifier.fillMaxWidth(0.4f).height(10.dp))
                    }
                    Bone(brush, Modifier.width(56.dp).height(20.dp), RoundedCornerShape(10.dp))
                }
                SkeletonShape.ALERT -> Row(
                    Modifier.fillMaxWidth().padding(vertical = 10.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Bone(brush, Modifier.padding(top = 3.dp).size(8.dp), CircleShape)
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Bone(brush, Modifier.fillMaxWidth(first + 0.2f).height(13.dp))
                        Bone(brush, Modifier.fillMaxWidth(0.3f).height(10.dp))
                    }
                }
                else -> Column(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(card).padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Bone(brush, Modifier.fillMaxWidth(first + 0.1f).height(14.dp))
                    Bone(brush, Modifier.fillMaxWidth(0.85f).height(10.dp))
                    Bone(brush, Modifier.fillMaxWidth(0.4f).height(10.dp))
                }
            }
        }
    }
}
