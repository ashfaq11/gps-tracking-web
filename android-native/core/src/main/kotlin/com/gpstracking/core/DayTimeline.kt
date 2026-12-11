package com.gpstracking.core

import java.time.Duration
import java.time.Instant
import java.time.temporal.ChronoUnit

/**
 * A stop this long or longer is a halt in a day's timeline and its figures: the API's
 * HALT_THRESHOLD (api/reports.py), so History, the reports and the dashboard count the same halts.
 * Shorter stops (a signal, traffic) stay inside their trip and are not running time.
 */
const val TIMELINE_HALT_MIN = 10.0

/** A trip under this distance is GPS drift, not a trip: neither shown nor counted. */
const val TIMELINE_MIN_TRIP_KM = 0.2

/** A first fix this close to the day's start, already moving, means the trip began the day before. */
private const val CARRIED_OVER_S = 120L

sealed class DayEntry {
    abstract val from: Instant

    data class Trip(
        override val from: Instant,
        val to: Instant,
        val km: Double,
        /** Time on the move: from first to last fix, less the short stops inside. */
        val runningMinutes: Double,
        val topKmh: Int?,
        /** Already moving at 12:00 am: the trip started the day before and is cut at midnight. */
        val fromPreviousDay: Boolean,
    ) : DayEntry()

    data class Halt(
        override val from: Instant,
        /** The end to show (11:59 pm for one that runs to the end of a finished day). */
        val shownEnd: Instant,
        val ongoing: Boolean,
        /** Whole minutes between the shown start and end, so "1:38 am – 9:59 pm" reads 20h 21m. */
        val shownMinutes: Long,
    ) : DayEntry()
}

/** A day's trips and halts in order, and the four figures added up from exactly those entries. */
data class DaySummary(
    val entries: List<DayEntry>,
    val distanceKm: Double,
    val runningMinutes: Double,
    val haltCount: Int,
    val topKmh: Int?,
)

private fun Instant.toMinute(): Instant = truncatedTo(ChronoUnit.MINUTES)

private fun overlapSeconds(aFrom: Instant, aTo: Instant, bFrom: Instant, bTo: Instant): Long {
    val lo = if (aFrom.isAfter(bFrom)) aFrom else bFrom
    val hi = if (aTo.isBefore(bTo)) aTo else bTo
    return maxOf(0L, Duration.between(lo, hi).seconds)
}

/**
 * The day's timeline from its route (oldest first) and stops ([findStops]). The figures are sums
 * over the entries, so the cards above a timeline can never disagree with it.
 * `since` is the day's start (12:00 am IST); `now` measures an ongoing halt.
 */
fun daySummary(route: List<Fix>, stops: List<Stop>, since: Instant?, now: Instant = Instant.now()): DaySummary {
    val measured = stops.map { it.upTo(now) }
    val halts = measured.filter { it.minutes >= TIMELINE_HALT_MIN }
    val shortStops = measured.filter { it.minutes < TIMELINE_HALT_MIN }
    val entries = ArrayList<DayEntry>()
    if (route.size >= 2) {
        var start = route.first().time()
        fun trip(until: Instant) {
            val part = route.filter { !it.time().isBefore(start) && !it.time().isAfter(until) }
            if (part.size < 2) return
            val km = trackDistanceKm(part)
            if (km < TIMELINE_MIN_TRIP_KM) return
            val a = part.first().time()
            val b = part.last().time()
            val stoppedS = shortStops.sumOf { overlapSeconds(a, b, it.from, it.to) }
            val running = maxOf(0L, Duration.between(a, b).seconds - stoppedS) / 60.0
            val carried = since != null && (part.first().speedKmh ?: 0) > 0 &&
                Duration.between(since, a).seconds in 0..CARRIED_OVER_S
            entries += DayEntry.Trip(a, b, km, running, plausibleTopSpeed(part), carried)
        }
        halts.forEach { h ->
            trip(h.from)
            val end = if (h.ongoing) now else h.shownEnd
            entries += DayEntry.Halt(h.from, h.shownEnd, h.ongoing, Duration.between(h.from.toMinute(), end.toMinute()).toMinutes())
            start = h.to
        }
        trip(route.last().time())
    }
    val trips = entries.filterIsInstance<DayEntry.Trip>()
    return DaySummary(
        entries = entries,
        distanceKm = trips.sumOf { it.km },
        runningMinutes = trips.sumOf { it.runningMinutes },
        haltCount = entries.count { it is DayEntry.Halt },
        topKmh = trips.mapNotNull { it.topKmh }.maxOrNull(),
    )
}
