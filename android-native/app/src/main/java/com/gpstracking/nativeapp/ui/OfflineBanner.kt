package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.core.formatClock
import com.gpstracking.nativeapp.App

/**
 * "No connection" strip under the top bar, shown while the phone has no
 * network or the last refresh could not reach the server. Says when the
 * positions on screen were last updated, so they are not mistaken for live.
 */
@Composable
fun OfflineBanner(app: App, modifier: Modifier = Modifier) {
    val online by app.network.online.collectAsStateWithLifecycle()
    val unreachable by app.fleet.unreachable.collectAsStateWithLifecycle()
    val loadedAt by app.fleet.loadedAt.collectAsStateWithLifecycle()
    val signedIn by app.session.user.collectAsStateWithLifecycle()
    if (signedIn == null || (online && !unreachable)) return
    Surface(modifier.fillMaxWidth(), color = MaterialTheme.colorScheme.errorContainer) {
        Row(
            Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Icon(Icons.Default.Warning, contentDescription = null, tint = MaterialTheme.colorScheme.onErrorContainer)
            val updated = loadedAt?.let { " · " + tr("native.offline.updated", "updated {time}", "time" to formatClock(it)) }.orEmpty()
            Text(
                tr("native.offline.banner", "No connection. Showing the last known positions.") + updated,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onErrorContainer,
            )
        }
    }
}
