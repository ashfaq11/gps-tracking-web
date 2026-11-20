package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.data.UpdateInstaller

/**
 * "New version X is available" with Update (downloads and installs it in the app) and Later (not for this
 * version again). While an update is under way the buttons give way to its progress.
 */
@Composable
fun UpdateBanner(app: App, modifier: Modifier = Modifier) {
    val latest by app.updates.available.collectAsStateWithLifecycle()
    val status by app.installer.status.collectAsStateWithLifecycle()
    // Before the early return: the permission screen can send the person away and back.
    InstallPermissionDialog(app, status)
    val offer = latest ?: return
    val busy = status != UpdateInstaller.State.Idle && status != UpdateInstaller.State.NeedsPermission
    Surface(modifier.fillMaxWidth(), color = MaterialTheme.colorScheme.primaryContainer) {
        Column(Modifier.padding(start = 16.dp, end = 4.dp, top = 4.dp, bottom = 4.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(
                    tr("native.update.available", "New version {version} is available", "version" to offer.versionName),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onPrimaryContainer,
                    modifier = Modifier.weight(1f),
                )
                if (!busy) {
                    TextButton(onClick = { app.installer.start(app.updates.downloadUrl) }) { Text(tr("native.update.action", "Update")) }
                    TextButton(onClick = { app.updates.dismiss(offer) }) { Text(tr("native.update.later", "Later")) }
                }
            }
            if (busy) UpdateStatus(app, status, Modifier.padding(end = 12.dp, bottom = 4.dp))
        }
    }
}
