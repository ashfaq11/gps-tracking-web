package com.gpstracking.nativeapp.ui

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

/**
 * Grey placeholder cards with a soft pulse, where a list is still loading for the first time: it
 * says "something is coming here" and keeps the screen from jumping when the rows arrive, which a
 * lone spinner does not.
 */
@Composable
fun SkeletonRows(rows: Int = 4, modifier: Modifier = Modifier) {
    val pulse by rememberInfiniteTransition(label = "skeleton").animateFloat(
        initialValue = 0.35f,
        targetValue = 0.8f,
        animationSpec = infiniteRepeatable(tween(900), RepeatMode.Reverse),
        label = "skeleton-alpha",
    )
    val loading = tr("app.loading", "Loading…")
    Column(
        modifier.fillMaxWidth().padding(16.dp).semantics { contentDescription = loading },
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        repeat(rows) {
            Column(
                Modifier.fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = pulse))
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                val bar = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.12f)
                Box(Modifier.fillMaxWidth(0.55f).height(14.dp).clip(RoundedCornerShape(7.dp)).background(bar))
                Box(Modifier.fillMaxWidth(0.85f).height(10.dp).clip(RoundedCornerShape(5.dp)).background(bar))
                Box(Modifier.fillMaxWidth(0.4f).height(10.dp).clip(RoundedCornerShape(5.dp)).background(bar))
            }
        }
    }
}
