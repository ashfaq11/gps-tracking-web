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
 */
fun findStops(fixes: List<Fix>, latestId: Long? = fixes.lastOrNull()?.id, now: Instant = Instant.now()): List<Stop> {
    val stops = mutableListOf<Stop>()
    var run = mutableListOf<Fix>()
    fun flush(trailing: Boolean) {
        val ongoing = trailing && run.isNotEmpty() && run.last().id == latestId
        if (run.size >= 2 || (ongoing && run.isNotEmpty())) {
            val first = run.first().time()
            val last = if (ongoing) now else run.last().time()
            stops += Stop(run, Duration.between(first, last).toMillis() / 60_000.0)
        }
        run = mutableListOf()
    }
    for (fix in fixes) {
        if ((fix.speedKmh ?: 0) == 0) run += fix else flush(false)
    }
    flush(true)
    return stops
}

/** Minutes the fix at `index` has read 0 km/h, walking back through its stop; null if moving. */
fun haltedMinutesAt(fixes: List<Fix>, index: Int): Double? {
    val fix = fixes.getOrNull(index) ?: return null
    if ((fix.speedKmh ?: 0) != 0) return null
    var start = index
    while (start > 0 && (fixes[start - 1].speedKmh ?: 0) == 0) start--
    return Duration.between(fixes[start].time(), fix.time()).toMillis() / 60_000.0
}
