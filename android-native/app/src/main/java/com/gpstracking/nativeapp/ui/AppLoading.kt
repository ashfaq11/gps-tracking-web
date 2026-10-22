package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.res.painterResource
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
