package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowForward
import androidx.compose.material.icons.filled.Place
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.Star
import androidx.compose.material3.Icon
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import com.gpstracking.core.formatDateTime
import com.gpstracking.core.hasGpsLock
import com.gpstracking.core.formatDistanceKm
import com.gpstracking.core.vehicleGlyph
import com.gpstracking.core.formatSpeed
import com.gpstracking.core.parseTime
import com.gpstracking.core.DeviceStatus
import com.gpstracking.core.needsAttention
import com.gpstracking.core.batteryBars
import com.gpstracking.core.signalIsFresh
import com.gpstracking.core.statusOf
import com.gpstracking.core.time
import com.gpstracking.nativeapp.App
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** A subscription or SIM expiry is shown on the vehicle card once it is this many days away or past. */
private const val EXPIRY_SHOWN_DAYS = 60L

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun VehiclesScreen(app: App, onOpen: (String) -> Unit, onReplay: (String) -> Unit = onOpen) {
    val devices by app.fleet.devices.collectAsStateWithLifecycle()
    val latest by app.fleet.latest.collectAsStateWithLifecycle()
    val context = LocalContext.current
    // Ticks every 30 s so times and status dots age on screen.
    val now = rememberNow()
    val account by app.session.user.collectAsStateWithLifecycle()
    val loadedAt by app.fleet.loadedAt.collectAsStateWithLifecycle()
    val error by app.fleet.error.collectAsStateWithLifecycle()
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    val last24h by app.fleet.last24h.collectAsStateWithLifecycle()
    val armedVehicles by app.antiTheft.armed.collectAsStateWithLifecycle()
    LaunchedEffect(Unit) {
        app.antiTheft.load()
        app.ignitionHealth.load()
    }
    val day = last24h?.devices.orEmpty().associateBy { it.deviceId }
    var query by rememberSaveable { mutableStateOf("") }

    // Fresh on opening, then every minute while on screen; positions
    // arrive in between over the live socket.
    // Only while the app is in front: it stops in the background and refreshes at
    // once on return. Every 30 s while a vehicle moves, every 3 minutes when all are parked.
    val lifecycle = androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(lifecycle) {
        lifecycle.repeatOnLifecycle(androidx.lifecycle.Lifecycle.State.STARTED) {
            while (true) {
                app.fleet.refresh()
                // Today's History for the vehicles seen most recently, so it opens ready.
                app.fleet.prefetchToday(devices.map { it.deviceId })
                delay(app.fleet.refreshDelayMs())
            }
        }
    }

    // Trackers whose battery is very low or whose signal is very weak: a filter appears when there are any.
    var onlyAttention by rememberSaveable { mutableStateOf(false) }
    // A status picked on the Dashboard.
    val statusFilter by app.fleet.statusFilter.collectAsStateWithLifecycle()
    val attention = devices.count { it.needsAttention() }
    // Pinned vehicles first (the star on a card), the existing order within each group.
    var pinned by remember(account?.id) { mutableStateOf(app.pins.load(account?.id)) }
    val shown = devices.filter {
        (query.isBlank() || it.label.contains(query, ignoreCase = true) || it.deviceId.contains(query)) &&
            (!onlyAttention || it.needsAttention()) &&
            (statusFilter == null || statusOf(it.lastSeen, now) == statusFilter)
    }.sortedByDescending { it.deviceId in pinned }

    Column(Modifier.fillMaxSize()) {
        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            placeholder = { Text(tr("settings.deviceNames.placeholder", "Filter by name or device id…")) },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
        )
        statusFilter?.let { s ->
            androidx.compose.material3.FilterChip(
                selected = true,
                onClick = { app.fleet.statusFilter.value = null },
                leadingIcon = { StatusDot(s) },
                label = { Text(statusName(s) + "  ✕") },
                modifier = Modifier.padding(horizontal = 16.dp),
            )
        }
        if (attention > 0 || onlyAttention) {
            androidx.compose.material3.FilterChip(
                selected = onlyAttention,
                onClick = { onlyAttention = !onlyAttention },
                label = { Text(tr("signal.attention", "Needs attention ({count})", "count" to attention)) },
                modifier = Modifier.padding(horizontal = 16.dp),
            )
        }
        error?.let {
            Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(horizontal = 16.dp))
        }
        if (loadedAt == null && devices.isEmpty()) {
            // The first load failed: a Retry, not an endless spinner under the error.
            if (error != null) {
                RetryPanel { scope.launch { app.fleet.refresh() } }
            } else {
                SkeletonRows(6, shape = SkeletonShape.VEHICLE)
            }
            return@Column
        }
        if (devices.isEmpty()) {
            Box(Modifier.fillMaxSize().padding(24.dp), contentAlignment = Alignment.Center) {
                Text(tr("dash.empty.title", "No devices yet"), color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            return@Column
        }
        if (shown.isEmpty()) {
            // The search (or the attention filter) matches nothing: say so, with a way back.
            Column(
                Modifier.fillMaxWidth().padding(24.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(tr("devices.empty.noMatch.title", "No matching devices"), style = MaterialTheme.typography.titleMedium)
                Text(
                    tr("devices.empty.noMatch.body", "Nothing matches that filter."),
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                TextButton(onClick = { query = ""; onlyAttention = false; app.fleet.statusFilter.value = null }) {
                    Text(tr("native.clearFilter", "Clear filter"))
                }
            }
            return@Column
        }
        LazyColumn(
            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            items(shown, key = { it.deviceId }) { device ->
                val fix = latest[device.deviceId]
                val status = statusOf(device.lastSeen, now)
                Card(Modifier.fillMaxWidth().clickable { onOpen(device.deviceId) }) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            StatusDot(status)
                            Spacer(Modifier.width(8.dp))
                            Text(vehicleGlyph(device.icon) + "  ", style = MaterialTheme.typography.titleMedium)
                            Text(
                                device.label,
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.SemiBold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f),
                            )
                            // Signal and battery at the right of the name; only a recent reading (an offline
                            // vehicle's last one is old news, not its network now).
                            device.signalIsFresh().let { fresh ->
                                TrackerSignalIcons(device.gsmLevel.takeIf { fresh }, device.batteryBars.takeIf { fresh })
                            }
                            // The star: pins the vehicle to the top of this list.
                            val isPinned = device.deviceId in pinned
                            androidx.compose.material3.IconButton(onClick = {
                                pinned = if (isPinned) pinned - device.deviceId else pinned + device.deviceId
                                app.pins.save(account?.id, pinned)
                            }) {
                                Icon(
                                    Icons.Default.Star,
                                    contentDescription = if (isPinned) tr("pin.remove", "Unpin") else tr("pin.add", "Pin to the top"),
                                    tint = if (isPinned) androidx.compose.ui.graphics.Color(0xFFF59E0B) else MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.4f),
                                )
                            }
                        }
                        // The id under a name; not twice when the vehicle has no name of its own.
                        if (device.label != device.deviceId) {
                            Text(
                                device.deviceId,
                                fontFamily = FontFamily.Monospace,
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        // Where it is, in words: one line, cut off with an ellipsis. A position with no GPS lock
                        // is an old one the tracker kept: say so instead of naming a place.
                        if (fix != null && !fix.hasGpsLock()) {
                            Text(
                                tr("gps.noLock.note", "No GPS lock - this position may be old"),
                                style = MaterialTheme.typography.bodySmall,
                                color = Tones.warning,
                                fontWeight = FontWeight.Medium,
                            )
                        } else {
                            placeName(app, fix?.latitude, fix?.longitude, fix?.gpsFixed)?.let { place ->
                                Text(
                                    place,
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                        // An offline vehicle's position is where it was last heard, not where it is now.
                        if (status == DeviceStatus.OFFLINE && fix != null) {
                            Text(
                                tr("position.old", "Old position · last heard {ago}", "ago" to agoText(parseTime(device.lastSeen), now)),
                                style = MaterialTheme.typography.bodySmall,
                                color = Tones.warning,
                                fontWeight = FontWeight.Medium,
                            )
                        }
                        if (device.deviceId in armedVehicles) {
                            Text(
                                "\uD83D\uDEE1 " + tr("antitheft.chip", "Anti-theft ON"),
                                style = MaterialTheme.typography.bodySmall,
                                color = StatusColors.live,
                                fontWeight = FontWeight.Medium,
                            )
                        }
                        IgnitionChip(app, device.deviceId)
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(agoText(parseTime(device.lastSeen), now), style = MaterialTheme.typography.bodyMedium)
                            Text(formatSpeed(fix?.speedKmh), style = MaterialTheme.typography.bodyMedium)
                            if (status == DeviceStatus.OFFLINE) {
                                // Not heard from for over a day: its last ignition and "halted 28d" are old news.
                                Text(
                                    tr("status.offline", "Offline"),
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    fontWeight = FontWeight.Medium,
                                )
                            } else {
                                IgnitionPill(device.ignition)
                                HaltedPill(device.haltedSince)
                            }
                        }
                        // A tracker that sends its signal but no battery (some models never do): say so.
                        if (device.signalIsFresh() && device.gsmLevel != null && device.batteryBars == null) {
                            Text(
                                tr("signal.battery.notSentShort", "Battery not reported by this tracker"),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        // In words, only when it needs a look.
                        if (device.needsAttention()) {
                            Text(
                                listOfNotNull(
                                    if ((device.batteryBars ?: 6) <= 2) tr("signal.attention.battery", "Battery low") else null,
                                    if ((device.gsmLevel ?: 4) <= 1) tr("signal.attention.signal", "Weak signal") else null,
                                ).joinToString(" · "),
                                style = MaterialTheme.typography.bodySmall,
                                color = Tones.danger,
                                fontWeight = FontWeight.Medium,
                            )
                        }
                        // Subscription and SIM: only when the service (or the SIM) runs out soon or already has;
                        // the full dates are in the vehicle's details.
                        val subscriptionDays = daysUntil(device.subscriptionEndDate)
                        if (subscriptionDays != null && subscriptionDays <= EXPIRY_SHOWN_DAYS) {
                            Text(
                                expiryText(device.subscriptionEndDate),
                                style = MaterialTheme.typography.bodySmall,
                                color = expiryColor(subscriptionDays),
                                fontWeight = FontWeight.Medium,
                            )
                        }
                        val simDays = daysUntil(device.simExpiryDate)
                        if (simDays != null && simDays <= EXPIRY_SHOWN_DAYS) {
                            Text(
                                tr("native.subscription.simLine", "SIM expires {date}", "date" to apiDay(device.simExpiryDate)),
                                style = MaterialTheme.typography.bodySmall,
                                color = expiryColor(daysUntil(device.simExpiryDate)),
                            )
                        }
                        // The last 24 hours at a glance -- the server's trip
                        // report, so the figures match the Reports page.
                        day[device.deviceId]?.let { d ->
                            Muted(
                                listOfNotNull(
                                    d.maxSpeedKmh.shownSpeed()?.let { "${tr("popup.topSpeed", "Top speed (today)")}: ${formatSpeed(it)}" },
                                    "${tr("popup.distance", "Distance (today)")}: ${formatDistanceKm(d.distanceKm)}",
                                ).joinToString(" · "),
                            )
                        }
                        // Quick actions on the last known position: the Maps app, or a link to send.
                        if (fix != null) {
                            // One line whatever the phone's width: four equal buttons, icon over a short label.
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                QuickAction(Icons.Default.PlayArrow, tr("native.replayToday", "Replay today"), Modifier.weight(1f)) {
                                    onReplay(device.deviceId)
                                }
                                QuickAction(Icons.Default.Place, tr("native.openMaps", "Open in Maps"), Modifier.weight(1f)) {
                                    val uri = android.net.Uri.parse(
                                        "geo:${fix.latitude},${fix.longitude}?q=${fix.latitude},${fix.longitude}(${android.net.Uri.encode(device.label)})",
                                    )
                                    runCatching {
                                        context.startActivity(
                                            android.content.Intent(android.content.Intent.ACTION_VIEW, uri)
                                                .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK),
                                        )
                                    }
                                }
                                // "Find my vehicle": walking directions from here to it, in the Maps app.
                                QuickAction(Icons.AutoMirrored.Filled.ArrowForward, tr("devices.directions", "Directions"), Modifier.weight(1f)) {
                                    val uri = android.net.Uri.parse(
                                        "https://www.google.com/maps/dir/?api=1&destination=${fix.latitude},${fix.longitude}&travelmode=walking",
                                    )
                                    runCatching {
                                        context.startActivity(
                                            android.content.Intent(android.content.Intent.ACTION_VIEW, uri)
                                                .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK),
                                        )
                                    }
                                }
                                if (account?.hasFeature("share") != false) {
                                    val lastKnown = tr("share.lastKnown", "Last known position - may not be where it is now")
                                    QuickAction(Icons.Default.Share, tr("native.share.location", "Share location"), Modifier.weight(1f)) {
                                        // An offline vehicle or one with no lock: say it is the last known position.
                                        val old = status == DeviceStatus.OFFLINE || !fix.hasGpsLock()
                                        shareText(
                                            context,
                                            device.label,
                                            listOfNotNull(
                                                device.label,
                                                "${formatDateTime(fix.time())} · ${formatSpeed(fix.speedKmh ?: 0)}",
                                                if (old) lastKnown else null,
                                                mapsLink(fix.latitude, fix.longitude),
                                            ).joinToString("\n"),
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

/** One of the vehicle card's quick actions: an icon over a short label, sharing the row equally. */
@Composable
private fun QuickAction(icon: androidx.compose.ui.graphics.vector.ImageVector, label: String, modifier: Modifier, onClick: () -> Unit) {
    TextButton(
        onClick = onClick,
        modifier = modifier,
        contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 2.dp, vertical = 4.dp),
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Icon(icon, contentDescription = null, modifier = Modifier.size(20.dp))
            Text(
                label,
                style = MaterialTheme.typography.labelSmall,
                maxLines = 2,
                textAlign = androidx.compose.ui.text.style.TextAlign.Center,
            )
        }
    }
}
