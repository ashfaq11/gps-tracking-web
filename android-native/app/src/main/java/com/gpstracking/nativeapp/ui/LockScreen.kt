package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

/**
 * Drawn over the whole app while it is locked (see data/AppLock.kt): opaque, so nothing of the app shows
 * through, and it swallows touches. The phone's own prompt opens by itself; the button asks again after
 * it was cancelled.
 */
@Composable
fun LockScreen(onUnlock: () -> Unit) {
    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
        Column(
            Modifier.fillMaxSize().padding(32.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text(tr("lock.title", "GPS Tracking is locked"), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
            Muted(tr("lock.hint", "Unlock with your fingerprint, face or screen lock."))
            Button(onClick = onUnlock) { Text(tr("lock.unlock", "Unlock")) }
        }
    }
}
