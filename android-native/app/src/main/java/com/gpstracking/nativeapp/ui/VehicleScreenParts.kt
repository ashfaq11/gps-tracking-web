@file:Suppress("UnusedImport")

package com.gpstracking.nativeapp.ui

import androidx.compose.ui.res.painterResource
import androidx.compose.foundation.Image
import androidx.compose.ui.layout.onSizeChanged
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.DateRange
import androidx.compose.material.icons.filled.KeyboardArrowLeft
import androidx.compose.material.icons.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Place
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.layout.Spacer
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Slider
import androidx.compose.material3.SmallFloatingActionButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.withFrameMillis
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.material.icons.filled.ArrowDropDown
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.core.ApiException
import com.gpstracking.core.DeviceDriving
import com.gpstracking.core.DeviceReport
import com.gpstracking.core.Fix
import com.gpstracking.core.GLIDE_JUMP_M
import com.gpstracking.core.GLIDE_MAX_MS
import com.gpstracking.core.GLIDE_MIN_MS
import com.gpstracking.core.REPLAY_SPEEDS
import com.gpstracking.core.Replay
import com.gpstracking.core.Stop
import com.gpstracking.core.byFixTime
import com.gpstracking.core.cleanRoute
import com.gpstracking.core.dayWindow
import com.gpstracking.core.findStops
import com.gpstracking.core.HALT_CLUSTER_ZOOM
import com.gpstracking.core.formatClock
import com.gpstracking.core.formatDate
import com.gpstracking.core.formatDateTime
import com.gpstracking.core.formatDistanceKm
import com.gpstracking.core.formatDurationMin
import com.gpstracking.core.haltClusterRadius
import com.gpstracking.core.formatSpeed
import com.gpstracking.core.haltedMinutesAt
import com.gpstracking.core.haversineMetres
import com.gpstracking.core.time
import com.gpstracking.core.todayIst
import com.gpstracking.core.drawingRoute
import com.gpstracking.core.DeviceStatus
import com.gpstracking.core.statusOf
import com.gpstracking.core.topSpeedIndex
import com.gpstracking.core.trackDistanceKm
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.ui.map.MapLayers
import com.gpstracking.nativeapp.ui.map.MapLibreView
import com.gpstracking.nativeapp.ui.map.MapLayersButton
import com.gpstracking.nativeapp.ui.map.GoogleLayers
import com.gpstracking.nativeapp.ui.map.GoogleMapView
import com.gpstracking.nativeapp.ui.map.useGoogleMap
import com.google.android.gms.maps.GoogleMap
import com.google.android.gms.maps.model.LatLng as GLatLng
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import org.maplibre.android.camera.CameraUpdateFactory
import org.maplibre.android.geometry.LatLng
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.maps.Style
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import kotlin.math.floor
import kotlin.math.roundToInt

/* The vehicle page's smaller pieces (replay rows, summary strip, day picker, halt cards), split out of VehicleScreen.kt. */

internal data class ReplayTimelineEvent(
    val time: Instant,
    val title: String,
    val detail: String,
    val fixIndex: Int,
    val tag: String,
    val tint: Color,
)

/** Events at the same minute: a halt ends before the drive that leaves it; a halt starts after the drive that reaches it. */
internal val TIMELINE_ORDER = listOf("RESUME", "DRIVE", "SPEED", "PARK")

@Composable
internal fun ReplayEventRow(
    title: String,
    detail: String,
    time: String,
    tag: String,
    tint: Color,
    onClick: () -> Unit,
) {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp))
            .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.55f))
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(tag, color = tint, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.labelSmall)
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold)
            Text(detail, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Text(time, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Medium)
    }
}

/** Compact metric used by the native replay tabs. */
@Composable
internal fun ReplayMetric(label: String, value: String) {
    Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.padding(vertical = 5.dp)) {
        Text(value, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold)
        Text(label, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** One figure of the day, in the strip above the map. */
internal data class Figure(
    val label: String,
    val value: String,
    val hint: String? = null,
    val color: Color = Color.Unspecified,
    val onClick: () -> Unit,
)

/** The day's figures side by side, to swipe, with the full report at the end. */
@Composable
internal fun SummaryStrip(figures: List<Figure>, onReport: () -> Unit) {
    LazyRow(
        Modifier.fillMaxWidth().padding(bottom = 8.dp),
        contentPadding = PaddingValues(horizontal = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        items(figures) { f -> Stat(f.label, f.value, Modifier.width(112.dp), hint = f.hint, valueColor = f.color, onClick = f.onClick) }
        item {
            FilledTonalIconButton(onClick = onReport) {
                Icon(Icons.AutoMirrored.Filled.List, contentDescription = tr("native.report.short", "Report"))
            }
        }
    }
}

/** The replay's speed, one button opening the choices -- instead of a row of chips taking a line of the map. */
@Composable
internal fun SpeedMenu(speed: Int, onPick: (Int) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        // A pill with the value and a chevron, so it reads as a dropdown and not as plain text.
        Row(
            Modifier
                .clip(RoundedCornerShape(50))
                .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.5f))
                .clickable { open = true }
                .padding(start = 10.dp, end = 4.dp, top = 4.dp, bottom = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("${speed}×", fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.labelLarge)
            Icon(Icons.Default.ArrowDropDown, contentDescription = null, modifier = Modifier.size(20.dp))
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            REPLAY_SPEEDS.forEach { s ->
                DropdownMenuItem(
                    text = { Text("${s}×", fontWeight = if (s == speed) FontWeight.Bold else FontWeight.Normal) },
                    onClick = { onPick(s); open = false },
                )
            }
        }
    }
}

/** The day on screen, as a see-through pill over the map; tap the date to pick another day. */
@Composable
internal fun DayPill(date: LocalDate, today: LocalDate, onPick: (LocalDate) -> Unit, modifier: Modifier = Modifier) {
    val earliest = today.minusDays(MAX_DAYS_BACK)
    var open by remember { mutableStateOf(false) }
    Surface(
        modifier,
        shape = RoundedCornerShape(50),
        color = MaterialTheme.colorScheme.surface.copy(alpha = 0.55f),
        border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.25f)),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = { onPick(date.minusDays(1)) }, enabled = date > earliest, modifier = Modifier.size(36.dp)) {
                Icon(Icons.Default.KeyboardArrowLeft, contentDescription = tr("native.a11y.prevDay", "Previous day"))
            }
            Row(
                Modifier.clip(RoundedCornerShape(50)).clickable { open = true }.padding(horizontal = 4.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(Icons.Default.DateRange, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(6.dp))
                Text(
                    if (date == today) "${tr("report.period.today", "Today")} · ${formatDate(date)}" else formatDate(date),
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.primary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            IconButton(onClick = { onPick(date.plusDays(1)) }, enabled = date < today, modifier = Modifier.size(36.dp)) {
                Icon(Icons.Default.KeyboardArrowRight, contentDescription = tr("native.a11y.nextDay", "Next day"))
            }
        }
    }
    if (open) DayPickerDialog(date, earliest, today, onPick) { open = false }
}

/** A request whose answer is a bonus: null when it fails (cancellation still propagates). */
internal suspend fun <T> quietly(block: suspend () -> T): T? = try {
    block()
} catch (e: CancellationException) {
    throw e
} catch (_: Exception) {
    null
}

@Composable
internal fun DayPicker(date: LocalDate, today: LocalDate, onPick: (LocalDate) -> Unit) {
    var open by remember { mutableStateOf(false) }
    val earliest = today.minusDays(MAX_DAYS_BACK)
    Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        IconButton(onClick = { onPick(date.minusDays(1)) }, enabled = date > earliest) {
            Icon(Icons.Default.KeyboardArrowLeft, contentDescription = tr("native.a11y.prevDay", "Previous day"))
        }
        OutlinedButton(onClick = { open = true }, modifier = Modifier.weight(1f)) {
            Icon(Icons.Default.DateRange, contentDescription = null, modifier = Modifier.size(18.dp))
            Text(if (date == today) "  ${tr("report.period.today", "Today")} · ${formatDate(date)}" else "  ${formatDate(date)}")
        }
        IconButton(onClick = { onPick(date.plusDays(1)) }, enabled = date < today) {
            Icon(Icons.Default.KeyboardArrowRight, contentDescription = tr("native.a11y.nextDay", "Next day"))
        }
    }
    if (open) DayPickerDialog(date, earliest, today, onPick) { open = false }
}

/** The halts one merged badge stands for, oldest first; a row opens that halt's card. */
@Composable
internal fun HaltListCard(halts: List<Pair<Int, Stop>>, modifier: Modifier = Modifier, onPick: (Int) -> Unit, onClose: () -> Unit) {
    val total = halts.sumOf { it.second.minutes }
    val title = tr("native.halt.cluster", "{count} halts here · {duration} in all", "count" to halts.size.toString(), "duration" to formatDurationMin(total))
    Card(
        modifier.fillMaxWidth().padding(8.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface.copy(alpha = 0.94f)),
    ) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                TextButton(onClick = onClose) { Text("✕") }
            }
            halts.forEach { (index, stop) ->
                Row(
                    Modifier.fillMaxWidth().clickable { onPick(index) }.padding(vertical = 6.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Text("${formatClock(stop.from)} – ${if (stop.ongoing) tr("native.halt.now", "now") else formatClock(stop.shownEnd)}", style = MaterialTheme.typography.bodyMedium)
                    Text(formatDurationMin(stop.minutes), style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
                }
            }
        }
    }
}

/** One halt's details -- when, how long, where -- with a way to share them. */
@Composable
internal fun HaltCard(vehicle: String, stop: Stop, modifier: Modifier = Modifier, onClose: () -> Unit) {
    val context = LocalContext.current
    val app = context.applicationContext as com.gpstracking.nativeapp.App
    val from = stop.from
    val to = stop.shownEnd
    val place = stop.midpoint
    val coords = String.format(java.util.Locale.ENGLISH, "%.5f, %.5f", place.latitude, place.longitude)
    val link = mapsLink(place.latitude, place.longitude)
    val halted = tr("native.halt.title", "Halted {duration}", "duration" to formatDurationMin(stop.minutes))
    // Still parked: it has not ended, so "now" (the duration counts to it).
    val period = "${formatDateTime(from)} – ${if (stop.ongoing) tr("native.halt.now", "now") else formatClock(to)}"
    Card(
        modifier.fillMaxWidth().padding(8.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface.copy(alpha = 0.94f)),
    ) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(halted, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                TextButton(onClick = onClose) { Text("✕") }
            }
            Text(period, style = MaterialTheme.typography.bodyMedium)
            placeName(app, place.latitude, place.longitude)?.let { address ->
                Text(address, style = MaterialTheme.typography.bodyMedium, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
            Text(coords, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Button(onClick = {
                shareText(context, "$vehicle · $halted", "$vehicle\n$halted\n$period\n$coords\n$link")
            }) {
                Icon(Icons.Default.Share, contentDescription = null, modifier = Modifier.size(18.dp))
                Text("  " + tr("native.halt.share", "Share"))
            }
        }
    }
}

/** The top-speed mark's red (MapLayers), so the figure and the dot read as one. */
internal val TOP_SPEED_RED = Color(0xFFDC2626)

@Composable
internal fun Stat(
    label: String,
    value: String,
    modifier: Modifier = Modifier,
    hint: String? = null,
    valueColor: Color = Color.Unspecified,
    onClick: () -> Unit,
) {
    Card(onClick = onClick, modifier = modifier) {
        Column(Modifier.padding(horizontal = 10.dp, vertical = 10.dp)) {
            Text(
                label.uppercase(),
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(value, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, color = valueColor, maxLines = 1)
            if (hint != null) {
                Text(hint, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
            }
        }
    }
}

internal fun formatSeconds(seconds: Long): String = if (seconds < 60) "${seconds}s" else "${Math.round(seconds / 60.0)} min"

/** The signed turn from `from` to `to` in degrees, the short way round (-180..180]. */
internal fun shortestTurn(from: Float, to: Float): Float {
    val d = ((to - from) % 360f + 540f) % 360f - 180f
    return if (d == -180f) 180f else d
}

/** Room the top row (back, day, details) takes over the map: 8 dp + 40 dp buttons + 8 dp + a gap. */
internal val TOP_ROW_SPACE = 60.dp
