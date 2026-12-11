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
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.heightIn
import androidx.compose.ui.draw.drawBehind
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
        // One row of filters: all, each status with its count, and the trackers that need a look.
        val counts = devices.groupingBy { statusOf(it.lastSeen, now) }.eachCount()
        androidx.compose.foundation.lazy.LazyRow(
            contentPadding = PaddingValues(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            item {
                androidx.compose.material3.FilterChip(
                    selected = statusFilter == null && !onlyAttention,
                    onClick = { app.fleet.statusFilter.value = null; onlyAttention = false },
                    label = { Text(tr("native.filter.all", "All {count}", "count" to devices.size)) },
                )
            }
            items(DeviceStatus.entries.toList()) { s ->
                androidx.compose.material3.FilterChip(
                    selected = statusFilter == s,
                    onClick = { app.fleet.statusFilter.value = if (statusFilter == s) null else s },
                    leadingIcon = { StatusDot(s) },
                    label = { Text(statusName(s) + " " + (counts[s] ?: 0)) },
                )
            }
            if (attention > 0 || onlyAttention) item {
                androidx.compose.material3.FilterChip(
                    selected = onlyAttention,
                    onClick = { onlyAttention = !onlyAttention },
                    label = { Text(tr("signal.attention", "Needs attention ({count})", "count" to attention)) },
                )
            }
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
                  // The status as a coloured strip down the left edge, painted behind the row so the
                  // row takes its content's full height. (IntrinsicSize.Min under-measured the wrapped
                  // FlowRow of figures and cut the Replay/Maps/Directions/Share buttons off.)
                  val strip = statusColor(status)
                  Row(
                    Modifier.drawBehind {
                        drawRect(strip, size = androidx.compose.ui.geometry.Size(5.dp.toPx(), size.height))
                    },
                  ) {
                    Spacer(Modifier.width(5.dp))
                    Column(Modifier.weight(1f).padding(horizontal = 12.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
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
                            StatusChip(status)
                            Spacer(Modifier.width(6.dp))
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
                        Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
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
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(agoText(parseTime(device.lastSeen), now), style = MaterialTheme.typography.bodySmall)
                            Text(formatSpeed(fix?.speedKmh), style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.SemiBold)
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
                        }
                        // Today on the right: speed over the day as a small line, distance and top speed.
                        TodayFigures(app, device.deviceId, day[device.deviceId], statusColor(status), now)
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
                        // Quick actions on the last known position: the Maps app, or a link to send.
                        if (fix != null) {
                            // One line whatever the phone's width: four equal buttons, icon over a short label.
                            Row(Modifier.fillMaxWidth().padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                QuickAction(Icons.Default.PlayArrow, tr("native.quick.replay", "Replay"), Modifier.weight(1f)) {
                                    onReplay(device.deviceId)
                                }
                                QuickAction(Icons.Default.Place, tr("native.quick.maps", "Maps"), Modifier.weight(1f)) {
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
                                    QuickAction(Icons.Default.Share, tr("native.quick.share", "Share"), Modifier.weight(1f)) {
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
}

/** One of the vehicle card's quick actions: icon over a short label in a rounded tile; the four share the row equally. */
@Composable
private fun QuickAction(icon: androidx.compose.ui.graphics.vector.ImageVector, label: String, modifier: Modifier, onClick: () -> Unit) {
    Column(
        modifier.heightIn(min = 52.dp)
            .clip(androidx.compose.foundation.shape.RoundedCornerShape(12.dp))
            .background(MaterialTheme.colorScheme.surfaceVariant)
            .clickable(onClick = onClick)
            .padding(horizontal = 4.dp, vertical = 6.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Icon(icon, contentDescription = null, modifier = Modifier.size(20.dp), tint = MaterialTheme.colorScheme.primary)
        Spacer(Modifier.height(3.dp))
        Text(
            label,
            style = MaterialTheme.typography.labelSmall,
            fontWeight = FontWeight.SemiBold,
            maxLines = 1,
            overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
        )
    }
}

/** A status as a small coloured label (the card's header). */
@Composable
private fun StatusChip(status: DeviceStatus) {
    val color = statusColor(status)
    Text(
        statusName(status),
        style = MaterialTheme.typography.labelSmall,
        fontWeight = FontWeight.SemiBold,
        color = color,
        maxLines = 1,
        modifier = Modifier.clip(androidx.compose.foundation.shape.RoundedCornerShape(50))
            .background(color.copy(alpha = 0.14f)).padding(horizontal = 8.dp, vertical = 2.dp),
    )
}

/**
 * The card's right side: today's speed as a small line (from the day History already holds in
 * memory, nothing downloaded for it), then today's distance and top speed from the trip report.
 */
@Composable
private fun TodayFigures(app: App, deviceId: String, day: com.gpstracking.core.DeviceReport?, color: androidx.compose.ui.graphics.Color, now: java.time.Instant) {
    val speeds = remember(deviceId, now) {
        app.fleet.cachedDay(deviceId, com.gpstracking.core.todayIst())?.let { fixes -> sparkline(fixes.map { (it.speedKmh ?: 0).toFloat() }) }
    }
    Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(1.dp)) {
        if (speeds != null && speeds.any { it > 0f }) {
            androidx.compose.foundation.Canvas(Modifier.width(64.dp).height(24.dp)) {
                val max = speeds.max().coerceAtLeast(1f)
                val step = size.width / (speeds.size - 1).coerceAtLeast(1)
                val path = androidx.compose.ui.graphics.Path()
                speeds.forEachIndexed { i, v ->
                    val x = i * step
                    val y = size.height - v / max * (size.height - 2f) - 1f
                    if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
                }
                drawPath(path, color, style = androidx.compose.ui.graphics.drawscope.Stroke(width = 2.dp.toPx(), join = androidx.compose.ui.graphics.StrokeJoin.Round))
            }
        }
        if (day != null) {
            Text(
                formatDistanceKm(day.distanceKm) + " " + tr("native.today.short", "today"),
                style = MaterialTheme.typography.labelLarge,
                fontWeight = FontWeight.Bold,
                maxLines = 1,
            )
            day.maxSpeedKmh.shownSpeed()?.let {
                Text(tr("native.top", "top {speed}", "speed" to formatSpeed(it)), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
            }
        }
    }
}

/** A day's speeds squeezed into at most 24 points (each the highest speed of its slice). */
private fun sparkline(speeds: List<Float>): List<Float>? {
    if (speeds.size < 2) return null
    val buckets = minOf(24, speeds.size)
    return (0 until buckets).map { b ->
        val from = b * speeds.size / buckets
        val to = maxOf(from + 1, (b + 1) * speeds.size / buckets)
        speeds.subList(from, to).max()
    }
}
