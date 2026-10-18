package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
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

@Composable
fun SettingsScreen(app: App) {
    val user by app.session.user.collectAsStateWithLifecycle()
    val language by app.i18n.language.collectAsStateWithLifecycle()
    val context = LocalContext.current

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

        AlertSettingsCard(app)

        // After a crash: what happened, ready to send to support.
        var crash by remember { mutableStateOf(app.crashes.read()) }
        crash?.let { report ->
            SectionCard(tr("native.crash.title", "The app closed unexpectedly")) {
                Muted(tr("native.crash.hint", "Send this report so the problem can be fixed."))
                Text(report.lineSequence().take(8).joinToString("\n"), style = MaterialTheme.typography.bodySmall)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = { shareText(context, "GPS Tracking crash report", report) }) {
                        Text(tr("native.crash.send", "Send report"))
                    }
                    TextButton(onClick = {
                        app.crashes.clear()
                        crash = null
                    }) { Text(tr("dash.clear", "Clear")) }
                }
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
                app.signOut()
            },
        ) { Text(tr("nav.signOut", "Sign out"), color = MaterialTheme.colorScheme.error) }

        Text(
            "Version ${BuildConfig.VERSION_NAME}",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}
