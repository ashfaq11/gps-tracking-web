package com.gpstracking.core

import java.time.Duration
import java.time.Instant

/** A run of consecutive 0 km/h fixes. */
data class Stop(val fixes: List<Fix>, val minutes: Double) {
    val midpoint: Fix get() = fixes[fixes.size / 2]
    val isHalt: Boolean get() = minutes >= HALTED_THRESHOLD_MIN
}

/**
 * Every stop in a day, the vehicle page's rule: two or more stationary fixes
 * in a row, or one if it is the newest fix (a stop still going on, measured
 * to `now`). `fixes` oldest first.
 *
 * `since`/`until` are the day shown (see dayWindow), and no stop is measured
 * outside them. Without that, the day's last stop on a past day counted on to
 * this very minute, and a tracker parked without a GPS lock -- which keeps
 * stamping its fixes with the last lock's time, days old -- started a halt
 * weeks back: "halted 18 days".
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
    fun flush(trailing: Boolean) {
        val ongoing = trailing && run.isNotEmpty() && run.last().id == latestId
        if (run.size >= 2 || (ongoing && run.isNotEmpty())) {
            val first = run.first().time().let { if (since != null && it.isBefore(since)) since else it }
            val last = (if (ongoing) end else run.last().time()).let { if (it.isAfter(end)) end else it }
            stops += Stop(run, maxOf(0L, Duration.between(first, last).toMillis()) / 60_000.0)
        }
        run = mutableListOf()
    }
    for (fix in fixes) {
        if ((fix.speedKmh ?: 0) == 0) run += fix else flush(false)
    }
    flush(true)
    return stops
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
