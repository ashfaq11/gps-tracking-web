package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.LocalContentColor
import androidx.compose.runtime.LaunchedEffect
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
import androidx.compose.material3.Switch
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.FilterChip
import androidx.compose.runtime.rememberCoroutineScope
import com.gpstracking.core.DeviceProfileUpdate
import com.gpstracking.core.VEHICLE_ICONS
import com.gpstracking.core.vehicleGlyph
import com.gpstracking.nativeapp.data.MapEngine
import com.gpstracking.nativeapp.data.SaverMode
import com.gpstracking.nativeapp.data.MapStyle
import kotlinx.coroutines.launch
import com.gpstracking.core.LANGUAGES
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.BuildConfig
import com.gpstracking.nativeapp.data.UpdateChecker
import com.gpstracking.nativeapp.data.UpdateInstaller
import androidx.fragment.app.FragmentActivity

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
                Text(tr("native.signedInLabel", "Signed in as"), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(user?.displayName ?: "", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                Text(user?.username ?: "", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }

        AlertSettingsCard(app)

        AppLockCard(app)

        BatterySaverCard(app)

        // After a crash: what happened, ready to send to support.
        var crash by remember { mutableStateOf(app.crashes.read()) }
        crash?.let { report ->
            SectionCard(tr("native.crash.title", "The app closed unexpectedly")) {
                Muted(tr("native.crash.hint", "Send this report so the problem can be fixed."))
                Text(report.lineSequence().take(8).joinToString("\n"), style = MaterialTheme.typography.bodySmall)
                ButtonRow {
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

        MapSettingsCard(app)

        VehicleIconsCard(app)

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
            "Version ${BuildConfig.VERSION_NAME} (build ${BuildConfig.VERSION_CODE})",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

/** The "Check for updates" page, opened from More > Help & updates. */
@Composable
fun UpdatesScreen(app: App) {
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        UpdateCard(app)
        Text(
            "Version ${BuildConfig.VERSION_NAME} (build ${BuildConfig.VERSION_CODE})",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

/**
 * "Check for updates": looks for a newer APK now instead of waiting for the automatic look (at most
 * every 12 hours), and says what it found. A newer version offers the same download as the banner.
 */
@Composable
private fun UpdateCard(app: App) {
    val scope = rememberCoroutineScope()
    var checking by remember { mutableStateOf(false) }
    var outcome by remember { mutableStateOf<UpdateChecker.Outcome?>(null) }
    val installStatus by app.installer.status.collectAsStateWithLifecycle()
    val installBusy = installStatus != UpdateInstaller.State.Idle && installStatus != UpdateInstaller.State.NeedsPermission
    SectionCard(tr("native.update.title", "App updates")) {
        Muted(tr("native.update.current", "Installed version {version}", "version" to BuildConfig.VERSION_NAME))
        when (val result = outcome) {
            is UpdateChecker.Outcome.Newer ->
                Text(
                    tr("native.update.available", "New version {version} is available", "version" to result.latest.versionName),
                    fontWeight = FontWeight.SemiBold,
                )
            UpdateChecker.Outcome.UpToDate -> Muted(tr("native.update.latest", "You have the latest version."))
            UpdateChecker.Outcome.Failed -> ErrorText(tr("native.update.failed", "Could not check. Try again when you are online."))
            null -> Unit
        }
        // Opening the page ("Check for updates" in More) starts a check at once, with the spinner on the button.
        LaunchedEffect(Unit) {
            if (!installBusy) {
                checking = true
                try {
                    outcome = app.updates.checkNow()
                } finally {
                    checking = false
                }
            }
        }
        ButtonRow {
            Button(
                enabled = !checking,
                onClick = {
                    checking = true
                    scope.launch {
                        try {
                            outcome = app.updates.checkNow()
                        } finally {
                            checking = false
                        }
                    }
                },
            ) {
                if (checking) {
                    CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = LocalContentColor.current)
                    Spacer(Modifier.width(8.dp))
                    Text(tr("native.update.checking", "Checking..."))
                } else {
                    Text(tr("native.update.check", "Check for updates"))
                }
            }
            if (outcome is UpdateChecker.Outcome.Newer && !installBusy) {
                Button(onClick = { app.installer.start(app.updates.downloadUrl) }) { Text(tr("native.update.action", "Update")) }
            }
        }
        if (outcome is UpdateChecker.Outcome.Newer && !installBusy) {
            Muted(tr("native.update.confirmHint", "Android asks you to confirm once."))
        }
        if (installBusy) UpdateStatus(app, installStatus)
    }
}

/**
 * Each vehicle's map icon -- car, bike, auto, van, truck or bus -- in one
 * place; the same choice as the vehicle's own details sheet, saved to the
 * server so the web dashboard shows it too.
 */
@Composable
fun VehicleIconsCard(app: App) {
    val devices by app.fleet.devices.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    var error by remember { mutableStateOf<String?>(null) }
    if (devices.isEmpty()) return
    SectionCard(tr("native.icons.title", "Vehicle icons")) {
        Muted(tr("native.icons.hint", "How each vehicle looks on the map."))
        ErrorText(error)
        devices.forEach { device ->
            val current = device.icon ?: "car"
            Text("${vehicleGlyph(current)}  ${device.label}", fontWeight = FontWeight.Medium)
            LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                items(VEHICLE_ICONS) { icon ->
                    FilterChip(
                        selected = icon == current,
                        onClick = {
                            scope.launch {
                                error = try {
                                    app.api.updateDevice(device.deviceId, DeviceProfileUpdate(icon = icon))
                                    app.fleet.refresh()
                                    null
                                } catch (e: Exception) {
                                    messageFor(e)
                                }
                            }
                        },
                        label = { Text("${vehicleGlyph(icon)} ${tr("marker.icon.$icon", icon.replaceFirstChar(Char::uppercase))}") },
                    )
                }
            }
        }
    }
}

/**
 * Which map draws every map, and its basemap: MapLibre vector maps or the web
 * dashboard's Leaflet basemaps as classic tiles -- only the ones an admin
 * switched on (website Settings > Map). The corner button switches basemaps.
 */
@Composable
fun MapSettingsCard(app: App) {
    val style by app.map.style.collectAsStateWithLifecycle()
    val allowed by app.map.allowed.collectAsStateWithLifecycle()
    SectionCard(tr("native.map.title", "Map")) {
        if (allowed.size > 1) {
            allowed.forEach { engine ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    RadioButton(selected = style.engine == engine, onClick = { app.map.setEngine(engine) })
                    Text(tr(engine.key, engine.fallback))
                }
            }
        }
        LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            items(MapStyle.entries.filter { it.engine == style.engine }) { s ->
                FilterChip(selected = style == s, onClick = { app.map.set(s) }, label = { Text(tr(s.key, s.fallback)) })
            }
        }
        Muted(tr("native.map.adminHint", "Your admin chooses which maps are offered."))
    }
}


private tailrec fun android.content.Context.findActivity(): FragmentActivity? = when (this) {
    is FragmentActivity -> this
    is android.content.ContextWrapper -> baseContext.findActivity()
    else -> null
}

/** Battery saver: Auto follows the phone's power-saving mode and a battery of 20% or less. */
@Composable
private fun BatterySaverCard(app: App) {
    val mode by app.saver.mode.collectAsStateWithLifecycle()
    val active by app.saver.active.collectAsStateWithLifecycle()
    SectionCard(tr("native.saver.title", "Battery saver")) {
        LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            items(SaverMode.entries.toList()) { m ->
                FilterChip(
                    selected = mode == m,
                    onClick = { app.saver.set(m) },
                    label = {
                        Text(
                            when (m) {
                                SaverMode.AUTO -> tr("native.saver.auto", "Auto")
                                SaverMode.ON -> tr("native.saver.on", "On")
                                SaverMode.OFF -> tr("native.saver.off", "Off")
                            },
                        )
                    },
                )
            }
        }
        if (active) Muted(tr("native.saver.chip", "Battery saver on"))
        Muted(tr("native.saver.hint", "Refreshes lists and the map three times less often and stops decorative animation when the battery is low or the phone is in power-saving mode. Live positions and alerts are not affected."))
    }
}

/**
 * Lock the app behind the phone's fingerprint, face or screen lock. Turning it on asks once, so a
 * lock that cannot be opened is never switched on; a phone with no screen lock cannot use it.
 */
@Composable
private fun AppLockCard(app: App) {
    val context = LocalContext.current
    val enabled by app.lock.enabled.collectAsStateWithLifecycle()
    val available = remember(context) { app.lock.available(context) }
    val title = tr("lock.prompt.title", "Unlock GPS Tracking")
    val subtitle = tr("lock.prompt.subtitle", "Confirm it is you")
    SectionCard(tr("lock.setting.title", "App lock")) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(tr("lock.setting.label", "Lock the app with fingerprint / screen lock"), Modifier.weight(1f))
            Switch(
                checked = enabled,
                enabled = available || enabled,
                onCheckedChange = { on ->
                    if (!on) {
                        app.lock.setEnabled(false)
                    } else {
                        context.findActivity()?.let { activity ->
                            app.lock.prompt(activity, title, subtitle) { ok -> if (ok) app.lock.setEnabled(true) }
                        }
                    }
                },
            )
        }
        Muted(
            if (available || enabled) {
                tr("lock.setting.hint", "Asks for your fingerprint, face or screen lock when you open the app, and after it has been in the background for 30 seconds.")
            } else {
                tr("lock.unavailable", "Set a screen lock (PIN, pattern or fingerprint) in your phone's settings first. Needs Android 9 or newer.")
            },
        )
    }
}
