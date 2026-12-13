package com.gpstracking.nativeapp.ui

import android.content.Intent
import java.util.Locale
import kotlinx.coroutines.delay
import com.gpstracking.core.LocateResult
import android.net.Uri
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.foundation.clickable
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material3.IconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.core.batteryVoltsState
import com.gpstracking.core.DeviceProfileUpdate
import com.gpstracking.core.DeviceSubscription
import com.gpstracking.core.statusOf
import com.gpstracking.core.positionMayBeOld
import com.gpstracking.core.DeviceSubscriptionUpdate
import com.gpstracking.core.RelayState
import com.gpstracking.core.TRACKER_CENTER
import com.gpstracking.core.TrackerState
import com.gpstracking.core.VEHICLE_ICONS
import com.gpstracking.core.formatDateTime
import com.gpstracking.core.parseTime
import com.gpstracking.core.signalIsFresh
import com.gpstracking.core.ApiException
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.BuildConfig
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.ZoneOffset

/**
 * Everything about one vehicle that is not its route: name and icon,
 * subscription, the share-location link -- and for administrators, engine
 * cut-off and tracker reporting.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun VehicleDetailsSheet(app: App, deviceId: String, onDismiss: () -> Unit) {
    val devices by app.fleet.devices.collectAsStateWithLifecycle()
    val user by app.session.user.collectAsStateWithLifecycle()
    val device = devices.firstOrNull { it.deviceId == deviceId }
    val isAdmin = user?.isAdmin == true
    val scope = rememberCoroutineScope()
    val context = LocalContext.current

    var name by remember(device?.name) { mutableStateOf(device?.name.orEmpty()) }
    var icon by remember(device?.icon) { mutableStateOf(device?.icon ?: "car") }
    var subscription by remember { mutableStateOf<DeviceSubscription?>(null) }
    var message by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(deviceId) { app.ignitionHealth.load() }
    LaunchedEffect(deviceId) {
        subscription = runCatching { app.api.subscription(deviceId) }.getOrNull()
    }

    // A full page in its own window (back closes it), not a sheet: scrolling a sheet could dismiss it.
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
      Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
        // The page is its own window, above the screen's banner: it shows its own.
        Box(Modifier.statusBarsPadding().navigationBarsPadding()) {
            Column(Modifier.fillMaxSize()) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = onDismiss) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = tr("native.a11y.back", "Back"))
                }
                Text(tr("native.vehicle.details", "Vehicle details"), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            }
            Column(
                Modifier.fillMaxWidth().weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Text(device?.label ?: deviceId, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
                Text(deviceId, fontFamily = FontFamily.Monospace, color = MaterialTheme.colorScheme.onSurfaceVariant)
                // Where it is, in words (its last position).
                val spot = app.fleet.latest.value[deviceId]
                if (spot != null && spot.positionMayBeOld()) {
                    Text(
                        tr("gps.noLock.note", "No GPS lock - this position may be old"),
                        style = MaterialTheme.typography.bodySmall,
                        color = Tones.warning,
                        fontWeight = FontWeight.Medium,
                    )
                } else {
                    placeName(app, spot?.latitude, spot?.longitude, spot?.positionMayBeOld() != true)?.let { Muted(it) }
                }
                message?.let { Muted(it) }

                device?.let { NotReportingCard(app, it) }
                // Subscription first: the question an owner opens this for.
                SubscriptionSection(app, deviceId, subscription ?: device?.let {
                    DeviceSubscription(it.deviceId, it.subscriptionEndDate, it.subscriptionStatus ?: "active", it.installedAt, it.simExpiryDate)
                }, isAdmin) { subscription = it }
                TopPlacesSection(app, deviceId)
                IgnitionChip(app, deviceId)
                AntiTheftSection(app, deviceId)
                device?.let { d ->
                    KpiGrid(
                        listOf(
                            Triple(tr("native.details.lastSeen", "Last seen"), agoText(parseTime(d.lastSeen)), parseTime(d.lastSeen)?.let { formatDateTime(it) }),
                            Triple(tr("native.details.owner", "Owner"), d.ownerUsername ?: "--", null),
                            Triple(tr("native.details.status", "Status"), statusName(statusOf(d.lastSeen)), null),
                            Triple(tr("native.details.type", "Vehicle type"), d.icon?.let { tr("marker.icon.$it", it.replaceFirstChar(Char::uppercase)) } ?: "--", null),
                            Triple(tr("native.details.positions", "Positions recorded"), d.fixCount.toString(), null),
                            Triple(tr("native.details.ignition", "Ignition"), when (d.ignition) { true -> tr("native.details.on", "On"); false -> tr("native.details.off", "Off"); null -> "--" }, d.ignitionChangedAt?.let(::parseTime)?.let { agoText(it) }),
                        ),
                    )
                    // What the tracker itself reports: mobile signal and battery from its heartbeat, GPS from its newest position.
                    val fix = app.fleet.latest.value[deviceId]
                    val notSent = tr("signal.notSentShort", "not reported")
                    // Words, never the bare level number: the translation when there is one, else the English.
                    val gsmWords = listOf("none", "very weak", "weak", "good", "strong")
                    val batteryWords = listOf("no power", "extremely low", "very low", "low", "medium", "high", "very high")
                    @Composable fun word(key: String, fallback: String) = tr(key, fallback).replaceFirstChar { it.uppercase() }
                    val signal = listOf(
                        Triple(
                            tr("signal.gsm", "Signal"),
                            d.gsmLevel?.let { word("signal.gsm.$it", gsmWords.getOrElse(it) { "?" }) } ?: notSent,
                            // A reading that is not current says how old it is.
                            d.gsmLevel?.let { d.signalAt?.let(::parseTime)?.takeIf { !d.signalIsFresh() }?.let { t -> tr("signal.lastKnown", "last known {ago}", "ago" to agoText(t)) } },
                        ),
                        Triple(
                            tr("signal.battery", "Battery"),
                            // The vehicle battery's voltage, when the tracker reports it, says more than the 0-6 level.
                            d.powerVolts?.let { v ->
                                val volts = String.format(java.util.Locale.US, "%.1f", v)
                                when (batteryVoltsState(v)) {
                                    "charging" -> tr("signal.volts.charging", "{volts} V · charging (engine on)", "volts" to volts)
                                    "good" -> tr("signal.volts.good", "{volts} V · good", "volts" to volts)
                                    "low" -> tr("signal.volts.low", "{volts} V · low", "volts" to volts)
                                    else -> tr("signal.volts.weak", "{volts} V · weak, check the battery", "volts" to volts)
                                }
                            }
                                ?: d.batteryLevel?.let { word("signal.battery.$it", batteryWords.getOrElse(it) { "?" }) }
                                ?: notSent,
                            (d.powerVolts ?: d.batteryLevel)?.let { d.signalAt?.let(::parseTime)?.takeIf { !d.signalIsFresh() }?.let { t -> tr("signal.lastKnown", "last known {ago}", "ago" to agoText(t)) } },
                        ),
                        Triple(
                            tr("signal.gps", "GPS"),
                            when {
                                fix == null || (fix.satellites == null && fix.gpsFixed == null) -> notSent
                                fix.gpsFixed == false -> tr("signal.noLock", "no lock")
                                else -> {
                                    // A word for how good the GPS is, then the count; the tracker reports the count in
                                    // 4 bits, so 15 means 15 or more.
                                    val sats = fix.satellites ?: 0
                                    val (key, english) = when {
                                        sats >= 10 -> "excellent" to "Excellent"
                                        sats >= 7 -> "good" to "Good"
                                        sats >= 4 -> "fair" to "Fair"
                                        sats >= 1 -> "weak" to "Weak"
                                        else -> "" to ""
                                    }
                                    if (key.isEmpty()) tr("signal.noLock", "no lock")
                                    else tr("signal.gps.$key", english) + " · " + tr("signal.satellites", "{count} satellites", "count" to if (sats >= 15) "15+" else sats)
                                }
                            },
                            null,
                        ),
                    )
                    Text(tr("signal.title", "Tracker signal"), fontWeight = FontWeight.SemiBold)
                    KpiGrid(signal)
                }
                HorizontalDivider()

                // Name and icon.
                CollapsibleSection(tr("settings.deviceNames.title", "Vehicle names & icons")) {
                Field(tr("settings.vehicle.nameHint", "Vehicle number or name"), name) { name = it }
                LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    items(VEHICLE_ICONS) { i ->
                        FilterChip(selected = icon == i, onClick = { icon = i }, label = { Text(tr("marker.icon.$i", i.replaceFirstChar(Char::uppercase))) })
                    }
                }
                val saved = tr("settings.markers.saved", "Saved")
                Button(onClick = {
                    scope.launch {
                        message = try {
                            app.api.updateDevice(deviceId, DeviceProfileUpdate(name = name.trim(), icon = icon))
                            app.fleet.refresh()
                            saved
                        } catch (e: Exception) {
                            messageFor(e)
                        }
                    }
                }) { Text(tr("geofence.save", "Save")) }
                }

                HorizontalDivider()
                // Share live location.
                CollapsibleSection(tr("native.share.title", "Share live location")) {
                val code = subscription?.secretCode
                if (code != null) {
                    val web = "${BuildConfig.WEB_BASE_URL}/track/$code"
                    Muted(tr("native.share.hint", "Anyone with this link can watch the vehicle live — no account needed."))
                    androidx.compose.foundation.text.selection.SelectionContainer {
                        Text(web, fontFamily = FontFamily.Monospace)
                    }
                    var linkCopied by remember(web) { mutableStateOf(false) }
                    OutlinedButton(onClick = {
                        val manager = context.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager
                        manager.setPrimaryClip(android.content.ClipData.newPlainText("Share link", web))
                        linkCopied = true
                    }) { Text(if (linkCopied) tr("track.linkCopied", "Link copied") else tr("sub.copyLink", "Copy link")) }
                    Button(onClick = {
                        val send = Intent(Intent.ACTION_SEND).apply {
                            type = "text/plain"
                            putExtra(Intent.EXTRA_TEXT, "${device?.label ?: deviceId}: $web")
                        }
                        context.startActivity(Intent.createChooser(send, null))
                    }) { Text(tr("native.share.button", "Share link")) }
                } else {
                    Muted(tr("native.share.none", "No share code yet. Ask your provider to set one up."))
                }
                if (isAdmin) {
                    var custom by remember { mutableStateOf("") }
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(custom, { custom = it.trim() }, label = { Text(tr("native.share.custom", "Custom code")) }, singleLine = true, modifier = Modifier.weight(1f))
                        OutlinedButton(onClick = {
                            scope.launch {
                                runCatching { app.api.setSecretCode(deviceId, custom.ifBlank { null }) }
                                    .onSuccess { r -> subscription = subscription?.copy(secretCode = r.secretCode) ?: runCatching { app.api.subscription(deviceId) }.getOrNull() }
                                    .onFailure { message = messageFor(it) }
                            }
                        }) { Text(if (custom.isBlank()) tr("native.share.generate", "Generate") else tr("native.share.set", "Set")) }
                    }
                }
                }

                if (isAdmin) {
                    HorizontalDivider()
                    CollapsibleSection(tr("locate.title", "Where is it now?")) { LocateSection(app, deviceId) }
                    HorizontalDivider()
                    CollapsibleSection(tr("native.engine.title", "Engine cut-off")) { EngineSection(app, deviceId) }
                    HorizontalDivider()
                    CollapsibleSection(tr("native.tracker.title", "Tracker reporting")) { TrackerSection(app, deviceId) }
                }
            }
            }
            NoticeBanner(app, Modifier.align(Alignment.TopCenter), inSheet = true)
        }
      }
    }
}

@Composable
private fun SubscriptionSection(app: App, deviceId: String, sub: DeviceSubscription?, isAdmin: Boolean, onChange: (DeviceSubscription) -> Unit) {
    val scope = rememberCoroutineScope()
    Text(tr("native.subscription.title", "Subscription"), fontWeight = FontWeight.SemiBold)
    if (sub == null) {
        Loading()
        return
    }
    val expired = sub.subscriptionStatus == "expired"
    Text(
        if (expired) tr("native.subscription.expired", "Expired") else tr("native.subscription.active", "Active"),
        style = MaterialTheme.typography.headlineSmall,
        fontWeight = FontWeight.Bold,
        color = if (expired) MaterialTheme.colorScheme.error else expiryColor(daysUntil(sub.subscriptionEndDate)).takeIf { daysUntil(sub.subscriptionEndDate)?.let { it <= 30 } == true } ?: StatusColors.live,
    )
    Text(expiryText(sub.subscriptionEndDate), color = expiryColor(daysUntil(sub.subscriptionEndDate)), fontWeight = FontWeight.Medium)
    if (expired) Muted(tr("native.subscription.expiredHint", "Positions are hidden until the subscription is renewed. Contact your provider."))
    val simDays = daysUntil(sub.simExpiryDate)
    KpiGrid(
        listOf(
            Triple(
                tr("native.subscription.expires", "Expires"),
                if (sub.subscriptionEndDate == null) tr("native.subscription.neverShort", "Never") else apiDay(sub.subscriptionEndDate),
                daysUntil(sub.subscriptionEndDate)?.let { if (it < 0) tr("native.subscription.simExpired", "expired") else tr("native.subscription.daysLeft", "{days} days left", "days" to it) },
            ),
            Triple(tr("native.subscription.installed", "Installed"), apiDay(sub.installedAt), null),
            Triple(
                tr("native.subscription.sim", "SIM expiry"),
                apiDay(sub.simExpiryDate),
                simDays?.let { if (it < 0) tr("native.subscription.simExpired", "expired") else tr("native.subscription.daysLeft", "{days} days left", "days" to it) },
            ),
            Triple(tr("native.subscription.device", "Device ID"), sub.deviceId, null),
        ),
    )
    if (isAdmin) {
        var end by remember(sub) { mutableStateOf(sub.subscriptionEndDate?.take(10).orEmpty()) }
        var error by remember { mutableStateOf<String?>(null) }
        OutlinedTextField(end, { end = it.trim() }, label = { Text(tr("native.subscription.endLabel", "Expires on (YYYY-MM-DD, empty = 1 year)")) }, singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii), modifier = Modifier.fillMaxWidth())
        ErrorText(error)
        OutlinedButton(onClick = {
            scope.launch {
                try {
                    val iso = end.takeIf { it.isNotBlank() }?.let { LocalDate.parse(it).atStartOfDay().toInstant(ZoneOffset.UTC).toString() }
                    onChange(app.api.putSubscription(deviceId, DeviceSubscriptionUpdate(subscriptionEndDate = iso)))
                    error = null
                } catch (e: Exception) {
                    error = messageFor(e)
                }
            }
        }) { Text(tr("native.subscription.renew", "Save subscription")) }

        // Installed and SIM expiry: plain dates, saved without renewing anything.
        var installed by remember(sub) { mutableStateOf(sub.installedAt?.take(10).orEmpty()) }
        var sim by remember(sub) { mutableStateOf(sub.simExpiryDate?.take(10).orEmpty()) }
        var datesError by remember { mutableStateOf<String?>(null) }
        val badDate = tr("native.subscription.badDate", "Dates are YYYY-MM-DD, e.g. 2027-03-31.")
        OutlinedTextField(installed, { installed = it.trim() }, label = { Text(tr("native.subscription.installedLabel", "Installed on (YYYY-MM-DD)")) }, singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii), modifier = Modifier.fillMaxWidth())
        OutlinedTextField(sim, { sim = it.trim() }, label = { Text(tr("native.subscription.simLabel", "SIM expires on (YYYY-MM-DD)")) }, singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii), modifier = Modifier.fillMaxWidth())
        ErrorText(datesError)
        OutlinedButton(onClick = {
            scope.launch {
                datesError = try {
                    // Checked up front, so a typo never half-saves.
                    listOf(installed, sim).filter { it.isNotBlank() }.forEach { LocalDate.parse(it) }
                    onChange(app.api.setDeviceDates(deviceId, sub, installed.ifBlank { null }, sim.ifBlank { null }))
                    app.fleet.refresh()
                    null
                } catch (e: java.time.format.DateTimeParseException) {
                    badDate
                } catch (e: Exception) {
                    messageFor(e)
                }
            }
        }) { Text(tr("native.subscription.saveDates", "Save dates")) }
    }
}

@Composable
private fun EngineSection(app: App, deviceId: String) {
    val scope = rememberCoroutineScope()
    var state by remember { mutableStateOf<RelayState?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var confirm by remember { mutableStateOf<String?>(null) }
    // A cut asks for the admin's own password, every time.
    var password by remember { mutableStateOf("") }
    val passwordNeeded = tr("engine.passwordNeeded", "Enter your password to cut the engine.")
    suspend fun load() {
        state = runCatching { app.api.relay(deviceId) }.onFailure { error = messageFor(it) }.getOrNull()
    }
    LaunchedEffect(deviceId) { load() }

    val s = state ?: run {
        ErrorText(error)
        return
    }
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(tr("native.engine.enabled", "Allow engine cut-off for this vehicle"), Modifier.weight(1f))
        Switch(checked = s.enabled, onCheckedChange = { on ->
            scope.launch { runCatching { app.api.setRelayEnabled(deviceId, on) }.onSuccess { state = it }.onFailure { error = messageFor(it) } }
        })
    }
    Muted(tr("native.engine.safety", "A cut only goes out while the ignition is off, and a command expires after 5 minutes."))
    ButtonRow {
        Button(enabled = s.enabled, onClick = { password = ""; error = null; confirm = "cut" }) { Text(tr("native.engine.cut", "Immobilize")) }
        OutlinedButton(onClick = { confirm = "restore" }) { Text(tr("native.engine.restore", "Restore")) }
    }
    confirm?.let { action ->
        if (action == "cut") {
            OutlinedTextField(
                password, { password = it },
                label = { Text(tr("engine.password", "Your password")) },
                singleLine = true,
                visualTransformation = PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                modifier = Modifier.fillMaxWidth(),
            )
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(if (action == "cut") tr("native.engine.confirmCut", "Stop this engine from starting?") else tr("native.engine.confirmRestore", "Let this engine start again?"), Modifier.weight(1f))
            TextButton(onClick = {
                if (action == "cut" && password.isEmpty()) {
                    error = passwordNeeded
                    return@TextButton
                }
                val typed = password
                scope.launch {
                    val sent = runCatching { app.api.sendRelay(deviceId, action, typed.takeIf { action == "cut" }) }
                    // A wrong password leaves the prompt open to try again; anything else closes it.
                    val wrongPassword = action == "cut" && (sent.exceptionOrNull() as? ApiException)?.status == 403
                    sent.onFailure { error = messageFor(it) }.onSuccess { error = null }
                    if (!wrongPassword) {
                        confirm = null
                        password = ""
                    }
                    load()
                }
            }) { Text(tr("native.confirm", "Confirm")) }
            TextButton(onClick = { confirm = null }) { Text(tr("geofence.cancel", "Cancel")) }
        }
    }
    ErrorText(error)
    s.commands.take(5).forEach { c ->
        Muted("${parseTime(c.requestedAt)?.let { formatDateTime(it) } ?: ""} · ${c.action} · ${c.status}${c.reply?.let { " · $it" } ?: ""}")
    }
}

/**
 * WHERE#: asks the tracker where it is now. Its answer is a position, which the server saves as a new
 * fix, so the map and history show it too. Admin only, like the other tracker commands.
 */
@Composable
private fun LocateSection(app: App, deviceId: String) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var result by remember { mutableStateOf<LocateResult?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var sending by remember { mutableStateOf(false) }
    // Bumped after a send, so the poll below starts again.
    var asked by remember { mutableStateOf(0) }
    LaunchedEffect(deviceId, asked) {
        // While on its way, look for the answer every 3 s, as long as the API waits (5 minutes).
        val until = System.currentTimeMillis() + 5 * 60_000
        do {
            runCatching { app.api.locateResult(deviceId) }
                .onSuccess { result = it; error = null }
                .onFailure { if (asked > 0) error = messageFor(it) }
            if (result?.waiting != true) break
            delay(3_000)
        } while (System.currentTimeMillis() < until)
    }

    Muted(tr("locate.intro", "Asks the tracker for its position right now (WHERE#). Its answer is saved as a new position, so the map and history show it too."))
    ButtonRow {
        Button(enabled = !sending && result?.waiting != true, onClick = {
            sending = true
            scope.launch {
                runCatching { app.api.locate(deviceId) }
                    .onSuccess { result = LocateResult(command = it); asked++ }
                    .onFailure { error = messageFor(it) }
                sending = false
            }
        }) { Text(tr("locate.send", "Where")) }
    }
    ErrorText(error)
    val now = result
    val command = now?.command ?: return
    val position = now.position
    when {
        now.waiting -> Muted(tr("engine.status.${command.status}", command.status))
        position != null -> {
            val coords = "%.6f, %.6f".format(Locale.ROOT, position.latitude, position.longitude)
            val at = parseTime(position.fixedAt ?: command.completedAt ?: command.requestedAt)?.let { formatDateTime(it) } ?: ""
            Muted("${tr("locate.found", "Tracker answered")} · $at")
            Text(
                coords,
                fontWeight = FontWeight.SemiBold,
                color = MaterialTheme.colorScheme.primary,
                modifier = Modifier.clickable {
                    val uri = Uri.parse("geo:${position.latitude},${position.longitude}?q=${position.latitude},${position.longitude}")
                    runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, uri)) }
                },
            )
            if (!position.gpsFixed) {
                Text(tr("locate.noFix", "No GPS fix: this is its last known position"), color = MaterialTheme.colorScheme.error)
            }
            Muted(tr("locate.saved", "Saved as the latest position"))
        }
        command.status == "confirmed" || command.status == "failed" -> {
            val key = if (command.error == "no_position") "locate.noPosition" else "engine.error.${command.error ?: "tracker_reported_failure"}"
            ErrorText(tr(key, "The tracker answered without a position"))
            command.reply?.let { Muted(it) }
        }
        else -> Muted(tr("engine.status.${command.status}", command.status))
    }
}

@Composable
private fun TrackerSection(app: App, deviceId: String) {
    val scope = rememberCoroutineScope()
    var state by remember { mutableStateOf<TrackerState?>(null) }
    var moving by remember { mutableStateOf("10") }
    var parked by remember { mutableStateOf("3600") }
    var error by remember { mutableStateOf<String?>(null) }
    var center by remember { mutableStateOf("") }
    // null: nothing asked; true: set the typed number; false: remove it.
    var confirmCenter by remember { mutableStateOf<Boolean?>(null) }
    suspend fun load() {
        state = runCatching { app.api.tracker(deviceId) }.onFailure { error = messageFor(it) }.getOrNull()
    }
    LaunchedEffect(deviceId) { load() }

    Muted(tr("native.tracker.hint", "How often the tracker sends its position, in seconds."))
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        OutlinedTextField(moving, { moving = it.filter(Char::isDigit) }, label = { Text(tr("native.tracker.moving", "While moving")) }, singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.weight(1f))
        OutlinedTextField(parked, { parked = it.filter(Char::isDigit) }, label = { Text(tr("native.tracker.parked", "While parked")) }, singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.weight(1f))
    }
    ButtonRow {
        Button(onClick = {
            scope.launch {
                runCatching { app.api.setTrackerInterval(deviceId, moving.toIntOrNull() ?: 10, parked.toIntOrNull() ?: 3600) }.onFailure { error = messageFor(it) }
                load()
            }
        }) { Text(tr("native.tracker.send", "Send to tracker")) }
        OutlinedButton(onClick = {
            scope.launch {
                runCatching { app.api.readTrackerParams(deviceId) }.onFailure { error = messageFor(it) }
                load()
            }
        }) { Text(tr("native.tracker.read", "Read settings")) }
    }
    ErrorText(error)
    val tracker = state
    val centerKnown = tracker?.centerKnown
    if (tracker != null && centerKnown != null) {
        Text(tr("tracker.security.title", "Tracker security"), fontWeight = FontWeight.SemiBold)
        val masked = tracker.centerNumber
        if (!centerKnown) {
            Muted(tr("tracker.security.unknown", "Not checked yet: tap Read settings"))
        } else if (masked != null) {
            Muted(tr("tracker.security.set", "Only the number {number} may text it commands", "number" to masked))
        } else {
            Text(
                tr("tracker.security.none", "No authorised number: anyone who knows this SIM's number can text it commands"),
                color = MaterialTheme.colorScheme.error,
            )
        }
        OutlinedTextField(center, { center = it.filter { ch -> ch.isDigit() || ch == '+' } },
            label = { Text(tr("tracker.security.field", "Authorised number (with country code, digits only)")) }, singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone), modifier = Modifier.fillMaxWidth())
        ButtonRow {
            Button(onClick = { confirmCenter = true }, enabled = TRACKER_CENTER.matches(center)) {
                Text(tr("tracker.security.setBtn", "Set number"))
            }
            if (masked != null) {
                OutlinedButton(onClick = { confirmCenter = false }) { Text(tr("tracker.security.removeBtn", "Remove number")) }
            }
        }
    }
    val asking = confirmCenter
    if (asking != null) {
        val confirmLabel = tr("tracker.security.confirm", "Confirm")
        val cancelLabel = tr("engine.cancel", "Cancel")
        AlertDialog(
            onDismissRequest = { confirmCenter = null },
            title = { Text(tr("tracker.security.title", "Tracker security")) },
            text = {
                Text(
                    if (asking) tr("tracker.security.confirmSet", "Only this number will be able to text commands to the tracker. Make sure it is yours.")
                    else tr("tracker.security.confirmRemove", "Anyone who knows the SIM's number will be able to text commands to the tracker again. Remove the authorised number?"),
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    val number = if (asking) center else null
                    confirmCenter = null
                    center = ""
                    scope.launch {
                        runCatching { app.api.setTrackerCenter(deviceId, number) }.onFailure { error = messageFor(it) }
                        load()
                    }
                }) { Text(confirmLabel) }
            },
            dismissButton = { TextButton(onClick = { confirmCenter = null }) { Text(cancelLabel) } },
        )
    }
    state?.commands?.take(5)?.forEach { c ->
        Muted("${parseTime(c.requestedAt)?.let { formatDateTime(it) } ?: ""} · ${maskCenter(c.command)} · ${c.status}${c.reply?.let { " · ${maskCenter(it)}" } ?: ""}")
    }
    PacketLogSection(app, deviceId)
}

/** The tracker's authorised number is never shown in full -- only its last four digits. */
private val CENTER_IN_TEXT = Regex("(CENTER(?:,A,|:))\\+?(\\d{5,20})")

private fun maskCenter(text: String): String =
    CENTER_IN_TEXT.replace(text) { m -> "${m.groupValues[1]}\u2022\u2022\u2022\u2022${m.groupValues[2].takeLast(4)}" }

/**
 * A section header you tap to open or close. Closed by default: a long page of settings is hard to
 * scan, and a closed section does not load anything (engine and tracker state are fetched on open).
 */
@Composable
private fun CollapsibleSection(title: String, content: @Composable () -> Unit) {
    var open by remember { mutableStateOf(false) }
    Row(
        Modifier.fillMaxWidth().clickable { open = !open }.padding(vertical = 6.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(title, fontWeight = FontWeight.SemiBold)
        Icon(if (open) Icons.Default.KeyboardArrowUp else Icons.Default.KeyboardArrowDown, contentDescription = null)
    }
    if (open) Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) { content() }
}
