package com.gpstracking.core

import java.time.Duration
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

/** Playback speeds offered, as multiples of real time. */
val REPLAY_SPEEDS = listOf(16, 60, 300, 1200, 3600)

/** Two fixes this close are the same parking spot, not travel. */
const val PARKED_RADIUS_M = 20.0

/** The longest a replay dwells on one halt, however many fixes it holds. */
const val PARKED_DWELL_MS = 5_000.0

/** Where the replay head is drawn: between two fixes, heading along the segment. */
data class ReplayPoint(val lat: Double, val lng: Double, val bearing: Double?, val fixIndex: Int)

/**
 * Trip replay over one day's route -- the vehicle page's rules:
 *
 * - The head is a *fractional* position along the fixes, so the marker
 *   slides along the line between fixes instead of hopping.
 * - Each segment costs the typical gap between fixes divided by the speed;
 *   a parked stretch is squeezed to at most PARKED_DWELL_MS in total, and a
 *   halt at either end of the day costs nothing (skipped in one frame).
 *
 * `fixes` oldest first, already cleaned (see cleanRoute).
 */
class Replay(val fixes: List<Fix>, speed: Int) {
    val end: Double = max(0, fixes.size - 1).toDouble()
    private val costs: DoubleArray = segmentCosts(fixes, medianGapMs(fixes) / speed)

    /** Seconds the whole replay takes at this speed. */
    val durationSeconds: Long get() = Math.round(costs.sum() / 1000)

    /** The head after `elapsedMs` of wall-clock time from `at`; `end` when finished. */
    fun advance(at: Double, elapsedMs: Double): Double {
        if (costs.isEmpty()) return end
        var position = at.coerceIn(0.0, end)
        var budget = elapsedMs
        while (budget > 0 && position < end) {
            val index = min(floor(position).toInt(), costs.size - 1)
            val cost = costs[index]
            if (cost == 0.0) {
                position = (index + 1).toDouble()
                continue
            }
            val left = (index + 1) - position
            val needed = left * cost
            if (budget >= needed) {
                budget -= needed
                position = (index + 1).toDouble()
            } else {
                position += budget / cost
                budget = 0.0
            }
        }
        return min(position, end)
    }

    fun point(at: Double): ReplayPoint? {
        if (fixes.isEmpty()) return null
        val clamped = at.coerceIn(0.0, end)
        val index = floor(clamped).toInt()
        val a = fixes[index]
        val b = fixes.getOrNull(index + 1) ?: return ReplayPoint(a.latitude, a.longitude, a.courseDeg?.toDouble(), index)
        val t = clamped - index
        val heading = if (haversineMetres(a, b) > 1) bearing(a.latitude, a.longitude, b.latitude, b.longitude) else a.courseDeg?.toDouble()
        return ReplayPoint(
            a.latitude + (b.latitude - a.latitude) * t,
            a.longitude + (b.longitude - a.longitude) * t,
            heading,
            index,
        )
    }

    companion object {
        /** Typical milliseconds between fixes, clamped to 1 s..5 min. */
        fun medianGapMs(fixes: List<Fix>): Double {
            val gaps = (1 until fixes.size)
                .map { Duration.between(fixes[it - 1].time(), fixes[it].time()).toMillis() }
                .filter { it > 0 }
                .sorted()
            if (gaps.isEmpty()) return 10_000.0
            return gaps[gaps.size / 2].toDouble().coerceIn(1_000.0, 5 * 60_000.0)
        }

        fun segmentCosts(fixes: List<Fix>, natural: Double): DoubleArray {
            val costs = DoubleArray(max(0, fixes.size - 1)) { natural }
            var runStart: Int? = null
            fun closeRun(end: Int) {
                val start = runStart ?: return
                val length = end - start
                val atEdge = start == 0 || end == costs.size
                val per = if (atEdge) 0.0 else min(natural * length, PARKED_DWELL_MS) / length
                for (i in start until end) costs[i] = per
                runStart = null
            }
            for (i in costs.indices) {
                if (haversineMetres(fixes[i], fixes[i + 1]) <= PARKED_RADIUS_M) {
                    if (runStart == null) runStart = i
                } else {
                    closeRun(i)
                }
            }
            closeRun(costs.size)
            return costs
        }
    }
}
