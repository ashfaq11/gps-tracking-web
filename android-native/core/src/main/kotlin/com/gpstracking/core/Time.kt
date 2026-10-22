package com.gpstracking.core

import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.Locale

/** Every time in the app is shown in India time, like the web dashboard. */
val IST: ZoneId = ZoneId.of("Asia/Kolkata")

/** Slack for a device clock running slightly ahead of the server's. */
private val FIX_CLOCK_SKEW: Duration = Duration.ofMinutes(10)

/** Longer than any tracker holds a backlog of unsent fixes. */
private val FIX_MAX_BUFFERED: Duration = Duration.ofDays(30)

private val ZONE_SUFFIX = Regex("(?:Z|[+-]\\d{2}:?\\d{2})$", RegexOption.IGNORE_CASE)

/**
 * An API timestamp ("2026-10-11T05:00:00Z", or without a zone = UTC), or null.
 * Hot: a day's sort and route checks parse every fix's times many times
 * over, so the common UTC form takes the fast path and nothing is compiled
 * per call.
 */
fun parseTime(iso: String?): Instant? {
    if (iso.isNullOrBlank()) return null
    return try {
        when {
            iso.endsWith('Z') -> Instant.parse(iso)
            ZONE_SUFFIX.containsMatchIn(iso) -> java.time.OffsetDateTime.parse(iso).toInstant()
            else -> java.time.OffsetDateTime.parse("${iso}Z").toInstant()
        }
    } catch (_: Exception) {
        null
    }
}

/**
 * When the device took this fix: its own clock, unless that is plainly wrong
 * (a GT06 without lock can report a reset date), in which case when we
 * received it. Same rule as the web app's `fixTime`.
 */
fun Fix.time(): Instant {
    val received = parseTime(receivedAt) ?: Instant.EPOCH
    val fixed = parseTime(fixedAt) ?: return received
    if (fixed.isAfter(received.plus(FIX_CLOCK_SKEW)) || fixed.isBefore(received.minus(FIX_MAX_BUFFERED))) {
        return received
    }
    return fixed
}

/** Fixes oldest first by the time the device took them; ties by arrival, then id. */
fun List<Fix>.byFixTime(): List<Fix> =
    // Each fix's times parsed once, not once per comparison.
    map { Triple(it, it.time(), parseTime(it.receivedAt) ?: Instant.EPOCH) }
        .sortedWith(compareBy<Triple<Fix, Instant, Instant>> { it.second }.thenBy { it.third }.thenBy { it.first.id })
        .map { it.first }

/** The UTC bounds of one IST calendar day; a day still running ends now. */
data class DayWindow(val since: Instant, val until: Instant)

fun dayWindow(day: LocalDate, now: Instant = Instant.now()): DayWindow {
    val start = day.atStartOfDay(IST).toInstant()
    val end = day.plusDays(1).atStartOfDay(IST).toInstant()
    return DayWindow(start, if (end.isAfter(now)) now else end)
}

// atZone, not LocalDate.ofInstant: that one only exists from Android 14.
fun todayIst(now: Instant = Instant.now()): LocalDate = now.atZone(IST).toLocalDate()

/** ISO-8601 in UTC, as the API's `since`/`until` parameters take it. */
fun Instant.toApi(): String = DateTimeFormatter.ISO_INSTANT.format(this.atOffset(ZoneOffset.UTC))

private val CLOCK = DateTimeFormatter.ofPattern("h:mm a", Locale.ENGLISH).withZone(IST)
private val DATE_TIME = DateTimeFormatter.ofPattern("dd/MM/yy, h:mm a", Locale.ENGLISH).withZone(IST)
private val DATE = DateTimeFormatter.ofPattern("dd MMM yyyy", Locale.ENGLISH).withZone(IST)
private val SECONDS = DateTimeFormatter.ofPattern("dd/MM/yy, h:mm:ss a", Locale.ENGLISH).withZone(IST)

fun formatClock(instant: Instant): String = CLOCK.format(instant).lowercase(Locale.ENGLISH)

fun formatDateTime(instant: Instant): String = DATE_TIME.format(instant).replace("AM", "am").replace("PM", "pm")

fun formatDate(day: LocalDate): String = DATE.format(day.atStartOfDay(IST))

/** "22/10/26, 10:00:09 am" IST -- a log line, where seconds matter. */
fun formatDateTimeSeconds(instant: Instant): String = SECONDS.format(instant).replace("AM", "am").replace("PM", "pm")

/** "just now", "5m ago", "3h ago", "6d ago". */
fun relativeTime(instant: Instant?, now: Instant = Instant.now()): String {
    if (instant == null) return "never"
    val seconds = Duration.between(instant, now).seconds.coerceAtLeast(0)
    return when {
        seconds < 45 -> "just now"
        seconds < 3600 -> "${(seconds + 30) / 60}m ago"
        seconds < 86_400 -> "${seconds / 3600}h ago"
        else -> "${seconds / 86_400}d ago"
    }
}

/** "1d 4h 5m" -- zero units left out, never rounded up to a larger unit. */
fun formatDurationMin(minutes: Double): String {
    val total = Math.round(minutes.coerceAtLeast(0.0))
    val days = total / 1440
    val hours = (total % 1440) / 60
    val mins = total % 60
    val parts = mutableListOf<String>()
    if (days > 0) parts += "${days}d"
    if (hours > 0) parts += "${hours}h"
    if (mins > 0 || parts.isEmpty()) parts += "${mins}m"
    return parts.joinToString(" ")
}
