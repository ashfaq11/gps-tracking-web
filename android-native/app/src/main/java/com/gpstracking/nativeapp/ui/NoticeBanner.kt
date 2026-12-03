package com.gpstracking.nativeapp.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.nativeapp.App
import kotlinx.coroutines.delay

// Deep enough for white text (5:1).
private val SUCCESS = Color(0xFF15803D)
private val FAILURE = Color(0xFFDC2626)

/**
 * The saved / not-saved banner (SavedNotice), sliding in at the top: green
 * with a tick, or red with the reason. Goes by itself (errors stay longer)
 * or on a tap. `inSheet` is the copy a bottom sheet shows over itself; while
 * one is open the screen's own copy stays hidden behind it.
 */
@Composable
fun NoticeBanner(app: App, modifier: Modifier = Modifier, inSheet: Boolean = false) {
    val notices = app.notices
    val notice by notices.current.collectAsStateWithLifecycle()
    val sheets by notices.sheets.collectAsStateWithLifecycle()
    if (inSheet) {
        DisposableEffect(Unit) {
            notices.sheets.value += 1
            onDispose { notices.sheets.value -= 1 }
        }
    }
    LaunchedEffect(notice) {
        val n = notice ?: return@LaunchedEffect
        delay(if (n.isError) 4_000 else 2_000)
        notices.dismiss(n)
    }
    // Kept through the slide-out, after the notice itself is gone.
    val last = remember { mutableStateOf(notice) }
    SideEffect { if (notice != null) last.value = notice }
    AnimatedVisibility(
        visible = notice != null && (inSheet || sheets == 0),
        enter = slideInVertically { -it } + fadeIn(),
        exit = slideOutVertically { -it } + fadeOut(),
        modifier = modifier,
    ) {
        val n = notice ?: last.value ?: return@AnimatedVisibility
        Surface(
            color = if (n.isError) FAILURE else SUCCESS,
            contentColor = Color.White,
            shape = RoundedCornerShape(12.dp),
            shadowElevation = 6.dp,
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp).clickable { notices.dismiss(n) },
        ) {
            Row(Modifier.padding(horizontal = 16.dp, vertical = 12.dp), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(if (n.isError) Icons.Default.Warning else Icons.Default.CheckCircle, contentDescription = null)
                Text(n.text, fontWeight = FontWeight.SemiBold)
            }
        }
    }
}
