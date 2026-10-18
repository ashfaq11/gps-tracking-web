package com.gpstracking.nativeapp.ui

import android.Manifest
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.compose.material3.RadioButton
import com.gpstracking.core.LANGUAGES
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.BuildConfig
import com.gpstracking.nativeapp.alerts.AlertService
import com.gpstracking.nativeapp.alerts.Notifier
import kotlinx.coroutines.launch

@Composable
fun SettingsScreen(app: App) {
    val context = LocalContext.current
    val user by app.session.user.collectAsStateWithLifecycle()
    val alertsOn by app.alerts.enabled.collectAsStateWithLifecycle()
    val language by app.i18n.language.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()

    fun enableAlerts() {
        app.alerts.set(true)
        AlertService.start(context)
    }

    val askPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) enableAlerts()
    }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Card(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("Signed in as", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(user?.displayName ?: "", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                Text(user?.username ?: "", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }

        Card(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(tr("native.alerts.title", "Vehicle alerts"), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                        Text(
                            tr("native.alerts.hint", "A loud alarm when a vehicle starts, stops or its ignition switches — even with the app closed."),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    Switch(
                        checked = alertsOn,
                        onCheckedChange = { on ->
                            if (!on) {
                                app.alerts.set(false)
                                AlertService.stop(context)
                            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !Notifier.canNotify(context)) {
                                askPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
                            } else {
                                enableAlerts()
                            }
                        },
                    )
                }
                OutlinedButton(onClick = { Notifier.showTest(context) }) { Text(tr("settings.sound.test", "Play test sound")) }
                Text(
                    "Keep the phone's alarm volume up. While alerts are on, Android shows a small \"Watching your vehicles\" notification.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }

        SectionCard(tr("settings.language.title", "Language")) {
            LANGUAGES.forEach { (code, name) ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    RadioButton(selected = language == code, onClick = { app.i18n.set(code) })
                    Text(name)
                }
            }
        }

        TextButton(
            onClick = {
                scope.launch {
                    app.alerts.set(false)
                    AlertService.stop(context)
                    app.api.logout()
                    app.fleet.clear()
                    app.session.clear()
                }
            },
        ) { Text(tr("nav.signOut", "Sign out"), color = MaterialTheme.colorScheme.error) }

        Text(
            "Version ${BuildConfig.VERSION_NAME} · ${BuildConfig.API_BASE_URL}",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}
