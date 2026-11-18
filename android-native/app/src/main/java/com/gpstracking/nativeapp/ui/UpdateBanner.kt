package com.gpstracking.nativeapp.ui

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.nativeapp.App

/** "New version X is available" with Update (opens the download) and Later (not for this version again). */
@Composable
fun UpdateBanner(app: App, modifier: Modifier = Modifier) {
    val latest by app.updates.available.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val offer = latest ?: return
    Surface(modifier.fillMaxWidth(), color = MaterialTheme.colorScheme.primaryContainer) {
        Row(
            Modifier.padding(start = 16.dp, end = 4.dp, top = 4.dp, bottom = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Text(
                tr("native.update.available", "New version {version} is available", "version" to offer.versionName),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onPrimaryContainer,
                modifier = Modifier.weight(1f),
            )
            TextButton(onClick = { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(app.updates.downloadUrl)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }) {
                Text(tr("native.update.action", "Update"))
            }
            TextButton(onClick = { app.updates.dismiss(offer) }) { Text(tr("native.update.later", "Later")) }
        }
    }
}
