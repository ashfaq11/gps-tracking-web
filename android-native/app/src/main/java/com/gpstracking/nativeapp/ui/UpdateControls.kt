package com.gpstracking.nativeapp.ui

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.data.UpdateInstaller

/**
 * The Update button's progress, in place of the button while a download or install is under way: a bar and
 * Cancel while downloading, "Installing..." while Android has it, and on a failure the reason, Retry and
 * (after two failures) the old way, a download in the browser.
 */
@Composable
fun UpdateStatus(app: App, status: UpdateInstaller.State, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        when (status) {
            is UpdateInstaller.State.Downloading -> {
                // 0% is also "connecting": a moving bar there, so a tap on Update shows at once that it started.
                if (status.percent > 0) {
                    LinearProgressIndicator(progress = { status.percent / 100f }, modifier = Modifier.fillMaxWidth())
                } else {
                    LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(
                        if (status.percent >= 0) {
                            tr("native.update.progress", "Downloading {percent}%", "percent" to status.percent)
                        } else {
                            tr("native.update.progressUnknown", "Downloading...")
                        },
                        style = MaterialTheme.typography.bodySmall,
                    )
                    TextButton(onClick = { app.installer.cancel() }) { Text(tr("native.update.cancel", "Cancel")) }
                }
            }
            UpdateInstaller.State.Installing ->
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
                    Text(tr("native.update.installing", "Installing... confirm on the Android screen if it asks."), style = MaterialTheme.typography.bodySmall)
                }
            is UpdateInstaller.State.Failed -> {
                Text(
                    tr("native.update.error", "Update failed: {message}", "message" to status.message),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.error,
                )
                ButtonRow {
                    Button(onClick = { app.installer.start(app.updates.downloadUrl) }) { Text(tr("native.update.retry", "Retry")) }
                    TextButton(onClick = { app.installer.dismiss() }) { Text(tr("native.update.cancel", "Cancel")) }
                    if (status.failures >= 2) {
                        TextButton(onClick = {
                            try {
                                context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(app.updates.downloadUrl)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                            } catch (_: ActivityNotFoundException) {
                                // No browser: nothing more to offer.
                            }
                        }) { Text(tr("native.update.browser", "Download in browser")) }
                    }
                }
            }
            else -> Unit
        }
    }
}

/**
 * Android needs "Install unknown apps" switched on for this app before it may install an update. Explains,
 * opens that setting, and carries on with the update when the person comes back from it. One copy, shown
 * from the banner (which is always on screen while an update is on offer).
 */
@Composable
fun InstallPermissionDialog(app: App, status: UpdateInstaller.State) {
    val context = LocalContext.current
    val owner = LocalLifecycleOwner.current
    DisposableEffect(owner) {
        val observer = LifecycleEventObserver { _, event -> if (event == Lifecycle.Event.ON_RESUME) app.installer.resumeAfterPermission() }
        owner.lifecycle.addObserver(observer)
        onDispose { owner.lifecycle.removeObserver(observer) }
    }
    if (status != UpdateInstaller.State.NeedsPermission) return
    AlertDialog(
        onDismissRequest = { app.installer.dismiss() },
        title = { Text(tr("native.update.permission.title", "Allow installing updates")) },
        text = {
            Text(
                tr(
                    "native.update.permission.body",
                    "So the app can update itself, Android needs your OK for GPS Tracking to install updates. Switch on \"Allow from this source\", then come back here.",
                ),
            )
        },
        confirmButton = {
            TextButton(onClick = {
                try {
                    context.startActivity(app.installer.permissionSettings())
                } catch (_: ActivityNotFoundException) {
                    app.installer.dismiss()
                }
            }) { Text(tr("native.update.permission.open", "Open settings")) }
        },
        dismissButton = { TextButton(onClick = { app.installer.dismiss() }) { Text(tr("native.update.cancel", "Cancel")) } },
    )
}
