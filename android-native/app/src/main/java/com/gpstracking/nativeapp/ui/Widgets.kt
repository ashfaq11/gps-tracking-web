package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import kotlinx.coroutines.launch
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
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
    Box(modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) { AppLoadingMark() }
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
    is com.gpstracking.core.ApiException -> e.message ?: UiText.t("native.err.request", "Request failed.")
    else -> offlineMessage()
}

/**
 * Pull down to reload a page. `onRefresh` starts the reload (it need not wait);
 * the spinner shows for a moment so the pull is acknowledged. The content must
 * scroll for the pull to register.
 */
@OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
@Composable
fun PullRefresh(onRefresh: () -> Unit, content: @Composable () -> Unit) {
    var refreshing by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    androidx.compose.material3.pulltorefresh.PullToRefreshBox(
        isRefreshing = refreshing,
        onRefresh = {
            refreshing = true
            onRefresh()
            scope.launch {
                kotlinx.coroutines.delay(900)
                refreshing = false
            }
        },
        modifier = Modifier.fillMaxSize(),
    ) { content() }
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
    days <= 30 -> androidx.compose.ui.graphics.Color(0xFFD97706)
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
