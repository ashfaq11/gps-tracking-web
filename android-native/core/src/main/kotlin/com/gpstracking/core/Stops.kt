package com.gpstracking.core

import java.time.Duration
import java.time.Instant

/**
 * A run of consecutive 0 km/h fixes, from [from] to [to]. In a day's view a
 * stop is clipped to the day: one that runs on from the night before starts
 * at 12:00 am (not at the day's first fix), and one that runs on past the end
 * of a finished day ends there ([atDayEnd]) -- shown as 11:59 pm.
 */
data class Stop(
    val fixes: List<Fix>,
    val from: Instant,
    val to: Instant,
    val atDayEnd: Boolean = false,
    /** Still going on today: the vehicle has not been seen leaving, so it runs on to now ([upTo]). */
    val ongoing: Boolean = false,
) {
    val minutes: Double get() = maxOf(0L, Duration.between(from, to).toMillis()) / 60_000.0
    val midpoint: Fix get() = fixes[fixes.size / 2]
    /** A halt everywhere in the app (History, replay, reports): [TIMELINE_HALT_MIN], the API's threshold. */
    val isHalt: Boolean get() = minutes >= TIMELINE_HALT_MIN

    /** When to say it ended: a stop to the end of the day ends at 11:59 pm, not at the next 12:00 am. */
    val shownEnd: Instant get() = if (atDayEnd) to.minusSeconds(1) else to

    /** An ongoing stop measured to [now]: a stop found minutes ago must not stay frozen at that moment. */
    fun upTo(now: Instant): Stop = if (ongoing && now.isAfter(to)) copy(to = now) else this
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
            val stop = Stop(run, first, maxOf(first, last), atDayEnd, ongoing = ongoing && !atDayEnd)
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
    return addGapStops(fixes, stops, latestId, now, since, until)
}

/**
 * A tracker that goes silent while parked (no ignition wire) leaves a gap of
 * this many minutes or more that starts and ends within [STOP_ENDS_WITHIN_M]:
 * it stood there for the whole gap. The same silence after the newest fix
 * (today only) shows it parked at its last spot.
 */
const val QUIET_PARKED_MIN = 10.0

/** A silence that ends farther than [STOP_ENDS_WITHIN_M] still counts as a stop up
 * to this far, if covering it would have averaged [GAP_STOP_MAX_KMH] or less. */
const val GAP_STOP_MAX_M = 2000.0
const val GAP_STOP_MAX_KMH = 3.0

/**
 * Whether a silence of [minutes] that ends [metres] from where it began was spent
 * standing: within [STOP_ENDS_WITHIN_M], or a short way off at a crawl (28212
 * parked 3 h 22 min and its first fix after was 650 m from its frozen last one).
 */
fun stoodThroughGap(metres: Double, minutes: Double): Boolean =
    metres <= STOP_ENDS_WITHIN_M || (metres <= GAP_STOP_MAX_M && metres / 1000 / (minutes / 60) <= GAP_STOP_MAX_KMH)

/**
 * Stops the speed rule misses, for trackers that go silent while parked: a gap
 * of [QUIET_PARKED_MIN] or more that ends within [STOP_ENDS_WITHIN_M] of where
 * it began is a stop from the fix before the gap to the fix after it (joined to
 * a stop that starts at that fix), and the newest fix is a stop once the
 * tracker has been silent [QUIET_PARKED_MIN] today. Speed-0 stops are left as they were.
 */
private fun addGapStops(
    fixes: List<Fix>,
    stops: List<Stop>,
    latestId: Long?,
    now: Instant,
    since: Instant?,
    until: Instant?,
): List<Stop> {
    val result = stops.toMutableList()
    val inStop = HashMap<Long, Stop>()
    stops.forEach { stop -> stop.fixes.forEach { inStop[it.id] = stop } }
    fun clip(at: Instant) = if (since != null && at.isBefore(since)) since else at
    for (i in 1 until fixes.size) {
        val before = fixes[i - 1]
        val after = fixes[i]
        val gapMin = Duration.between(before.time(), after.time()).toMillis() / 60_000.0
        if (gapMin < QUIET_PARKED_MIN || !stoodThroughGap(haversineMetres(before, after), gapMin) || before.id in inStop) continue
        val next = inStop[after.id]
        val stop = if (next != null && next.fixes.first().id == after.id) {
            // Silent on arrival, seen again only once stationary: the stop began at the gap.
            next.copy(fixes = listOf(before) + next.fixes, from = clip(before.time())).also { result[result.indexOf(next)] = it }
        } else {
            // The P goes on the first fix after the gap (the midpoint of two): a tracker like
            // 28212 repeats a frozen position just before it falls silent, and the fix after is fresh.
            val from = clip(before.time())
            Stop(listOf(before, after), from, maxOf(from, after.time())).also { result += it }
        }
        stop.fixes.forEach { inStop[it.id] = stop }
    }
    val last = fixes.lastOrNull()
    val today = until == null || !until.isBefore(now)
    if (last != null && last.id == latestId && today && last.id !in inStop &&
        Duration.between(last.time(), now).toMillis() / 60_000.0 >= QUIET_PARKED_MIN
    ) {
        val from = clip(last.time())
        result += Stop(listOf(last), from, maxOf(from, now), ongoing = true)
    }
    return result.sortedBy { it.from }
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
