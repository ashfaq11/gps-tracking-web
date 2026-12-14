package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import android.content.Context
import android.content.Intent
import androidx.compose.material3.Card
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.SelectableDates
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Icon
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.repeatOnLifecycle
import com.gpstracking.core.dayWindow
import com.gpstracking.core.todayIst
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.time.temporal.ChronoUnit

/** A titled card, the building block of most pages. */
@Composable
fun SectionCard(title: String?, modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Card(modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (title != null) Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            content()
        }
    }
}

/**
 * Buttons side by side that wrap onto a second line on a narrow phone (or with a
 * longer translation) instead of squeezing or cutting off their labels.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ButtonRow(content: @Composable () -> Unit) {
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        content()
    }
}

/** One headline figure: label, value, optional hint. */
@Composable
fun Kpi(label: String, value: String, hint: String? = null, modifier: Modifier = Modifier) {
    Column(modifier.padding(vertical = 4.dp)) {
        Text(label.uppercase(), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
        if (hint != null) Text(hint, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** Figures two to a row. */
@Composable
fun KpiGrid(items: List<Triple<String, String, String?>>) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        items.chunked(2).forEach { row ->
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                row.forEach { (label, value, hint) -> Kpi(label, value, hint, Modifier.weight(1f)) }
                if (row.size == 1) Box(Modifier.weight(1f))
            }
        }
    }
}

@Composable
fun Loading(modifier: Modifier = Modifier) {
    // Placeholder rows rather than a lone spinner: the screen keeps its shape while it loads.
    SkeletonRows(3, modifier)
}

@Composable
fun Muted(text: String, modifier: Modifier = Modifier) {
    Text(text, modifier = modifier, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

@Composable
fun ErrorText(text: String?) {
    if (text != null) Text(text, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium)
}

/** The report periods the web app offers. */
enum class Period(val key: String, val fallback: String) {
    TODAY("report.period.today", "Today"),
    YESTERDAY("report.period.yesterday", "Yesterday"),
    WEEK("report.period.7d", "7 days"),
    MONTH("report.period.30d", "30 days");

    /** [since, until] for this period, IST days. */
    fun window(now: Instant = Instant.now()): Pair<Instant, Instant> = when (this) {
        TODAY -> dayWindow(todayIst(now), now).let { it.since to it.until }
        YESTERDAY -> dayWindow(todayIst(now).minusDays(1), now).let { it.since to it.until }
        WEEK -> now.minus(7, ChronoUnit.DAYS) to now
        MONTH -> now.minus(30, ChronoUnit.DAYS) to now
    }
}

@Composable
fun PeriodChips(selected: Period, onSelect: (Period) -> Unit, periods: List<Period> = Period.entries) {
    LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        items(periods) { p -> FilterChip(selected = p == selected, onClick = { onSelect(p) }, label = { Text(tr(p.key, p.fallback)) }) }
    }
}

/** A user-facing message for any failure. */
fun messageFor(e: Throwable): String = when (e) {
    is com.gpstracking.core.ApiException ->
        if (e.status == 403 && e.message?.startsWith("Viewing as another account") == true) {
            UiText.t("viewas.readOnly", "This is a read-only view: nothing can be changed here.")
        } else {
            e.message ?: UiText.t("native.err.request", "Request failed.")
        }
    else -> offlineMessage()
}

/**
 * The link every shared location carries: Google Maps, which opens in the
 * Maps app on nearly every phone -- the web dashboard shares the same.
 */
fun mapsLink(latitude: Double, longitude: Double): String =
    String.format(java.util.Locale.ENGLISH, "https://www.google.com/maps?q=%.6f,%.6f", latitude, longitude)

/** Opens the share sheet (WhatsApp, SMS, email...) with plain text. */
fun shareText(context: Context, subject: String, text: String) {
    val send = Intent(Intent.ACTION_SEND).apply {
        type = "text/plain"
        putExtra(Intent.EXTRA_SUBJECT, subject)
        putExtra(Intent.EXTRA_TEXT, text)
    }
    context.startActivity(Intent.createChooser(send, subject))
}

/** Saves `bytes` as a file in the cache and opens the share sheet for it (email, Drive, WhatsApp...). */
fun shareFile(context: Context, fileName: String, mime: String, bytes: ByteArray) {
    val dir = java.io.File(context.cacheDir, "exports").apply { mkdirs() }
    val file = java.io.File(dir, fileName).apply { writeBytes(bytes) }
    val uri = androidx.core.content.FileProvider.getUriForFile(context, "${context.packageName}.files", file)
    val send = Intent(Intent.ACTION_SEND).apply {
        type = mime
        putExtra(Intent.EXTRA_STREAM, uri)
        putExtra(Intent.EXTRA_SUBJECT, fileName)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
    context.startActivity(Intent.createChooser(send, fileName))
}

/** A date picker limited to [earliest]..[latest]; the picker works in UTC midnights. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DayPickerDialog(initial: LocalDate, earliest: LocalDate, latest: LocalDate, onPick: (LocalDate) -> Unit, onDismiss: () -> Unit) {
    val state = rememberDatePickerState(
        initialSelectedDateMillis = initial.atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli(),
        selectableDates = object : SelectableDates {
            override fun isSelectableDate(utcTimeMillis: Long): Boolean {
                val d = Instant.ofEpochMilli(utcTimeMillis).atZone(ZoneOffset.UTC).toLocalDate()
                return d in earliest..latest
            }
        },
    )
    DatePickerDialog(
        onDismissRequest = onDismiss,
        confirmButton = {
            TextButton(onClick = {
                state.selectedDateMillis?.let { onPick(Instant.ofEpochMilli(it).atZone(ZoneOffset.UTC).toLocalDate()) }
                onDismiss()
            }) { Text(tr("native.show", "Show")) }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text(tr("common.cancel", "Cancel")) } },
    ) { DatePicker(state = state) }
}

/** Whole days from today (IST) to an API date; negative once past, null if unset. */
fun daysUntil(iso: String?): Long? =
    com.gpstracking.core.parseTime(iso)?.let {
        java.time.temporal.ChronoUnit.DAYS.between(com.gpstracking.core.todayIst(), it.atZone(com.gpstracking.core.IST).toLocalDate())
    }

/** "12 Jun 2027", or "--". */
fun apiDay(iso: String?): String =
    com.gpstracking.core.parseTime(iso)?.let { com.gpstracking.core.formatDate(it.atZone(com.gpstracking.core.IST).toLocalDate()) } ?: "--"

/** Red once expired, amber within 30 days, else normal. */
@Composable
fun expiryColor(days: Long?): androidx.compose.ui.graphics.Color = when {
    days == null -> MaterialTheme.colorScheme.onSurfaceVariant
    days < 0 -> MaterialTheme.colorScheme.error
    days <= 30 -> Tones.warning
    else -> MaterialTheme.colorScheme.onSurfaceVariant
}

/** "Expires 12 Jun 2027 (240 days left)" / "Expired 3 days ago" / "No expiry". */
@Composable
fun expiryText(iso: String?): String {
    val days = daysUntil(iso) ?: return tr("native.subscription.never", "No expiry")
    return when {
        days < 0 -> tr("native.subscription.expiredAgo", "Expired {date} ({days} days ago)", "date" to apiDay(iso), "days" to -days)
        days == 0L -> tr("native.subscription.today", "Expires today")
        else -> tr("native.subscription.left", "Expires {date} ({days} days left)", "date" to apiDay(iso), "days" to days)
    }
}

/** A top speed worth showing: never "0 km/h" or "--" for a vehicle that did not move. */
fun Int?.shownSpeed(): Int? = this?.takeIf { it > 0 }


private val SignalGreen = androidx.compose.ui.graphics.Color(0xFF16A34A)
private val SignalAmber = androidx.compose.ui.graphics.Color(0xFFF59E0B)
private val SignalRed = androidx.compose.ui.graphics.Color(0xFFDC2626)

/**
 * The tracker's mobile signal (four bars) and battery (six steps) from its last heartbeat, as two small
 * icons for a vehicle list. Nothing at all for a tracker that does not send them.
 */
@Composable
fun TrackerSignalIcons(gsmLevel: Int?, batteryLevel: Int?, modifier: Modifier = Modifier) {
    if (gsmLevel == null && batteryLevel == null) return
    val gsmWords = listOf("none", "very weak", "weak", "good", "strong")
    val batteryWords = listOf("no power", "extremely low", "very low", "low", "medium", "high", "very high")
    val description = listOfNotNull(
        gsmLevel?.let { tr("signal.gsm", "Signal") + ": " + tr("signal.gsm.$it", gsmWords.getOrElse(it) { "?" }) },
        batteryLevel?.let { tr("signal.battery", "Battery") + ": " + tr("signal.battery.$it", batteryWords.getOrElse(it) { "?" }) },
    ).joinToString(", ")
    val dim = androidx.compose.ui.graphics.Color(0x6694A3B8)
    val outline = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.6f)
    androidx.compose.foundation.layout.Row(
        modifier.semantics { contentDescription = description },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        if (gsmLevel != null) {
            val color = when { gsmLevel >= 3 -> SignalGreen; gsmLevel == 2 -> SignalAmber; else -> SignalRed }
            androidx.compose.foundation.Canvas(Modifier.size(width = 16.dp, height = 12.dp)) {
                val barW = size.width / 4.6f
                for (i in 0 until 4) {
                    val h = size.height * (i + 1) / 4f
                    drawRoundRect(
                        color = if (i < gsmLevel) color else dim,
                        topLeft = androidx.compose.ui.geometry.Offset(i * (barW * 1.2f), size.height - h),
                        size = androidx.compose.ui.geometry.Size(barW, h),
                        cornerRadius = androidx.compose.ui.geometry.CornerRadius(1.5f, 1.5f),
                    )
                }
            }
        }
        if (batteryLevel != null) {
            val color = when { batteryLevel >= 4 -> SignalGreen; batteryLevel == 3 -> SignalAmber; else -> SignalRed }
            androidx.compose.foundation.Canvas(Modifier.size(width = 21.dp, height = 12.dp)) {
                val body = size.width * 0.86f
                drawRoundRect(
                    color = outline,
                    size = androidx.compose.ui.geometry.Size(body, size.height),
                    cornerRadius = androidx.compose.ui.geometry.CornerRadius(4f, 4f),
                    style = androidx.compose.ui.graphics.drawscope.Stroke(width = 2f),
                )
                drawRect(
                    color = outline,
                    topLeft = androidx.compose.ui.geometry.Offset(body + 1.5f, size.height * 0.3f),
                    size = androidx.compose.ui.geometry.Size(size.width - body - 1.5f, size.height * 0.4f),
                )
                drawRoundRect(
                    color = color,
                    topLeft = androidx.compose.ui.geometry.Offset(4f, 4f),
                    size = androidx.compose.ui.geometry.Size((body - 8f) * batteryLevel / 6f, size.height - 8f),
                    cornerRadius = androidx.compose.ui.geometry.CornerRadius(2f, 2f),
                )
            }
        }
    }
}


/**
 * The current time, re-read every [periodMs], so "5m ago" text and status
 * dots age while the screen is open instead of freezing at first draw.
 */
@Composable
fun rememberNow(periodMs: Long = 30_000L): Instant {
    var now by remember { mutableStateOf(Instant.now()) }
    // Only while the app is in front: in the background nobody reads it, and each tick wakes the phone.
    val lifecycle = androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(periodMs, lifecycle) {
        lifecycle.repeatOnLifecycle(androidx.lifecycle.Lifecycle.State.STARTED) {
            now = Instant.now()
            while (true) {
                delay(periodMs)
                now = Instant.now()
            }
        }
    }
    return now
}

/** "just now", "5m ago", "3h ago", "6d ago" -- in the app's language. */
@Composable
fun agoText(instant: Instant?, now: Instant = Instant.now()): String {
    if (instant == null) return tr("time.never", "never")
    val seconds = java.time.Duration.between(instant, now).seconds.coerceAtLeast(0)
    return when {
        seconds < 45 -> tr("time.justNow", "just now")
        seconds < 3600 -> tr("time.minAgo", "{n}m ago", "n" to (seconds + 30) / 60)
        seconds < 86_400 -> tr("time.hAgo", "{n}h ago", "n" to seconds / 3600)
        else -> tr("time.dAgo", "{n}d ago", "n" to seconds / 86_400)
    }
}


/** A load failed and nothing is on screen yet: say so, with a Retry. */
@Composable
fun RetryPanel(onRetry: () -> Unit) {
    Column(
        Modifier.fillMaxWidth().padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(
            tr("common.loadFailed", "Could not load. Check the connection and try again."),
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        androidx.compose.material3.Button(onClick = onRetry) { Text(tr("track.retry", "Try again")) }
    }
}

/** A one-line search box over a list; filters what is loaded as you type. */
@Composable
fun SearchField(query: String, onChange: (String) -> Unit, modifier: Modifier = Modifier) {
    androidx.compose.material3.OutlinedTextField(
        value = query,
        onValueChange = { onChange(it.take(100)) },
        placeholder = { Text(tr("native.search", "Search…")) },
        singleLine = true,
        trailingIcon = if (query.isNotEmpty()) {
            { androidx.compose.material3.TextButton(onClick = { onChange("") }) { Text("✕") } }
        } else null,
        modifier = modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
    )
}

/** Map button size for this screen: a little smaller on narrow phones. */
@Composable
fun mapButtonSize(): androidx.compose.ui.unit.Dp =
    if (androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp < 380) 36.dp else 40.dp

/** A see-through round map button, like the day pill: the map shows through it. */
@Composable
fun GlassButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    selected: Boolean = false,
    content: @Composable () -> Unit,
) {
    androidx.compose.material3.Surface(
        onClick = onClick,
        modifier = modifier.size(mapButtonSize()),
        shape = androidx.compose.foundation.shape.CircleShape,
        color = if (selected) MaterialTheme.colorScheme.primary.copy(alpha = 0.85f) else MaterialTheme.colorScheme.surface.copy(alpha = 0.55f),
        contentColor = if (selected) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.primary,
        border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.25f)),
    ) {
        Box(contentAlignment = Alignment.Center) {
            androidx.compose.runtime.CompositionLocalProvider(
                androidx.compose.material3.LocalContentColor provides
                    if (selected) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.primary,
            ) { content() }
        }
    }
}

/** The one control a full-screen map keeps: back to the normal page, clear of a camera cut-out. */
@Composable
fun androidx.compose.foundation.layout.BoxScope.FullScreenBack(onExit: () -> Unit) {
    GlassButton(
        onClick = onExit,
        modifier = Modifier.align(Alignment.TopStart)
            .windowInsetsPadding(WindowInsets.displayCutout)
            .padding(12.dp),
    ) {
        Icon(
            Icons.AutoMirrored.Filled.ArrowBack,
            contentDescription = tr("native.map.exitFullScreen", "Exit full screen"),
            modifier = Modifier.size(20.dp),
        )
    }
}
