package com.gpstracking.core

import java.time.Duration
import java.time.Instant

/**
 * A run of consecutive 0 km/h fixes, from [from] to [to]. In a day's view a
 * stop is clipped to the day: one that runs on from the night before starts
 * at 12:00 am (not at the day's first fix), and one that runs on past the end
 * of a finished day ends there ([atDayEnd]) -- shown as 11:59 pm.
 */
data class Stop(val fixes: List<Fix>, val from: Instant, val to: Instant, val atDayEnd: Boolean = false) {
    val minutes: Double get() = maxOf(0L, Duration.between(from, to).toMillis()) / 60_000.0
    val midpoint: Fix get() = fixes[fixes.size / 2]
    val isHalt: Boolean get() = minutes >= HISTORY_HALT_MIN

    /** When to say it ended: a stop to the end of the day ends at 11:59 pm, not at the next 12:00 am. */
    val shownEnd: Instant get() = if (atDayEnd) to.minusSeconds(1) else to
}

/**
 * The way a vehicle was heading around [at], for the icon in a popup: the
 * moving fix nearest in time (a vehicle that stopped faces the way it arrived),
 * or failing that the nearest fix with any heading. Null if none has one.
 */
fun headingAround(fixes: List<Fix>, at: Instant): Double? {
    val withCourse = fixes.filter { it.courseDeg != null }
    val pool = withCourse.filter { (it.speedKmh ?: 0) > 0 }.ifEmpty { withCourse }
    return pool.minByOrNull { Math.abs(Duration.between(it.time(), at).toMillis()) }?.courseDeg?.toDouble()
}

/**
 * Where a vehicle was around [at], for an alert that carries no position of its
 * own (an ignition switch): the fix nearest in time with a GPS lock and not
 * 0,0. Null if there is none.
 */
fun fixNear(fixes: List<Fix>, at: Instant): Fix? =
    fixes.filter { it.hasGpsLock() && !(it.latitude == 0.0 && it.longitude == 0.0) }
        .minByOrNull { Math.abs(Duration.between(it.time(), at).toMillis()) }

/** How close the fix after a stop must be for the vehicle to count as having stood until then (as the trip report's parked radius). */
const val STOP_ENDS_WITHIN_M = 200.0

/** A fix under this speed and within [PARKED_JITTER_M] of a stop's first fix is parking jitter, not a departure. */
const val PARKED_JITTER_KMH = 5
const val PARKED_JITTER_M = 20.0

/**
 * Every stop in a day, the vehicle page's rule: two or more stationary fixes
 * in a row, or one if it is the newest fix (a stop still going on, measured
 * to `now`) or if the vehicle was seen leaving it a minute or more later. A
 * stop lasts until that next fix. `fixes` oldest first.
 *
 * `since`/`until` are the day shown (see dayWindow), and no stop is measured
 * outside them -- a stop there from the first fix starts at `since`, and one
 * still going at the last fix of a finished day runs to `until`. Without that,
 * the day's last stop on a past day counted on to this very minute, and a
 * tracker parked without a GPS lock -- which keeps stamping its fixes with the
 * last lock's time, days old -- started a halt weeks back: "halted 18 days".
 */
fun findStops(
    fixes: List<Fix>,
    latestId: Long? = fixes.lastOrNull()?.id,
    now: Instant = Instant.now(),
    since: Instant? = null,
    until: Instant? = null,
): List<Stop> {
    val stops = mutableListOf<Stop>()
    var run = mutableListOf<Fix>()
    val end = if (until != null && until.isBefore(now)) until else now
    // `next` is the fix that ended the run (the vehicle moving again), if any.
    fun flush(trailing: Boolean, next: Fix? = null) {
        val ongoing = trailing && run.isNotEmpty() && run.last().id == latestId
        if (run.isNotEmpty()) {
            // The stop lasts until the vehicle was seen leaving, not just to its last
            // stationary fix: a parked tracker reports every few minutes (or once as
            // the engine goes off), so a stop of ten minutes can hold a single fix.
            // Only when the next fix is still close by -- if it is far, the vehicle
            // moved during the gap and nothing says how long it stood.
            val departure = next?.takeIf { haversineMetres(run.last(), it) <= STOP_ENDS_WITHIN_M }
            // A stop that is there from the day's first fix began before it:
            // the day shows it from 12:00 am.
            val leading = since != null && run.first().id == fixes.first().id
            val first = if (leading && since != null) since else run.first().time().let { if (since != null && it.isBefore(since)) since else it }
            val last = (if (ongoing) end else (departure ?: run.last()).time()).let { if (it.isAfter(end)) end else it }
            val atDayEnd = ongoing && until != null && until.isBefore(now)
            val stop = Stop(run, first, maxOf(first, last), atDayEnd)
            // One stationary fix is a stop only if it was seen standing for a minute or more.
            if (run.size >= 2 || ongoing || (departure != null && stop.minutes >= HISTORY_HALT_MIN)) stops += stop
        }
        run = mutableListOf()
    }
    for (fix in fixes) {
        // A parked tracker reads a jittery 1-4 km/h as often as 0: still within
        // PARKED_JITTER_M of where the stop began, it is the same stop.
        val speed = fix.speedKmh ?: 0
        val jitter = speed < PARKED_JITTER_KMH && run.isNotEmpty() && haversineMetres(run.first(), fix) <= PARKED_JITTER_M
        if (speed == 0 || jitter) run += fix else flush(false, fix)
    }
    flush(true)
    return addSameSpotStops(fixes, stops, latestId, now, since, until)
}

/**
 * For trackers whose speed and ignition cannot be trusted (an ignition wire not
 * connected): this many fixes in a row inside [PARKED_JITTER_M] of the first,
 * over a minute or more, are a stop whatever speed they report.
 */
const val SAME_SPOT_MIN_FIXES = 3

/** A tracker silent this long since its newest fix is shown parked there. */
const val QUIET_PARKED_MIN = 10.0

/**
 * Stops the speed rule misses, for trackers that report a speed while parked:
 * a run of [SAME_SPOT_MIN_FIXES] or more fixes that never leaves
 * [PARKED_JITTER_M] of its first, lasting [HISTORY_HALT_MIN] or more, and the
 * newest position once the tracker has been silent [QUIET_PARKED_MIN].
 * Fixes already in a stop are left alone, so speed-0 stops read as before.
 */
private fun addSameSpotStops(
    fixes: List<Fix>,
    stops: List<Stop>,
    latestId: Long?,
    now: Instant,
    since: Instant?,
    until: Instant?,
): List<Stop> {
    val taken = stops.flatMapTo(HashSet()) { stop -> stop.fixes.map { it.id } }
    val end = if (until != null && until.isBefore(now)) until else now
    val added = mutableListOf<Stop>()
    var cluster = mutableListOf<Fix>()
    fun flush(trailing: Boolean) {
        val lastFix = cluster.lastOrNull()
        if (lastFix != null) {
            val ongoing = trailing && lastFix.id == latestId
            val quiet = ongoing && end == now && Duration.between(lastFix.time(), now).toMillis() / 60_000.0 >= QUIET_PARKED_MIN
            val first = cluster.first().time().let { if (since != null && it.isBefore(since)) since else it }
            val last = (if (ongoing) end else lastFix.time()).let { if (it.isAfter(end)) end else it }
            val stop = Stop(cluster, first, maxOf(first, last), ongoing && until != null && until.isBefore(now))
            if ((cluster.size >= SAME_SPOT_MIN_FIXES && stop.minutes >= HISTORY_HALT_MIN) || quiet) added += stop
        }
        cluster = mutableListOf()
    }
    for (fix in fixes) {
        when {
            fix.id in taken -> flush(false)
            cluster.isNotEmpty() && haversineMetres(cluster.first(), fix) <= PARKED_JITTER_M -> cluster += fix
            else -> {
                flush(false)
                cluster = mutableListOf(fix)
            }
        }
    }
    flush(true)
    return if (added.isEmpty()) stops else (stops + added).sortedBy { it.from }
}

/**
 * Minutes the fix at `index` has read 0 km/h, walking back through its stop;
 * null if moving. Counted from `since` at the earliest (the day shown).
 */
fun haltedMinutesAt(fixes: List<Fix>, index: Int, since: Instant? = null): Double? {
    val fix = fixes.getOrNull(index) ?: return null
    if ((fix.speedKmh ?: 0) != 0) return null
    var start = index
    while (start > 0 && (fixes[start - 1].speedKmh ?: 0) == 0) start--
    val from = fixes[start].time().let { if (since != null && it.isBefore(since)) since else it }
    return maxOf(0L, Duration.between(from, fix.time()).toMillis()) / 60_000.0
}
