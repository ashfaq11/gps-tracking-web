package com.gpstracking.core

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/** Never quicker than this, so a burst of fixes still reads as travel. */
const val GLIDE_MIN_MS = 1_000L

/** Never slower: a tracker that went quiet for minutes should not crawl. */
const val GLIDE_MAX_MS = 30_000L

/** Farther than this in one update is a signal gap or a fix far off, not a drive: jump. */
const val GLIDE_JUMP_M = 3_000.0

/** How long a turn to a new heading takes. */
private const val TURN_MS = 800L

/**
 * Vehicles that glide to each new position on a live map instead of jumping.
 *
 * A glide that settles in a second and then waits for the next fix (ten,
 * thirty seconds later) still reads as a hop: the vehicle darts, then sits.
 * Each vehicle here moves at an even pace over about the time between its
 * own updates, so it keeps travelling the whole way, the way ride-hailing
 * apps draw a car. The price is that the marker trails the newest fix by up
 * to one update. A fix landing mid-glide starts the next glide from wherever
 * the vehicle has got to; the heading turns the short way round, quickly.
 *
 * The same rule as the web map's shared/map/marker-glide.ts; keep them in step.
 * Times are wall-clock milliseconds from any monotonic clock.
 */
class MarkerGlide {
    data class Pose(val lat: Double, val lng: Double, val bearing: Double?)

    private class Track(
        var fromLat: Double,
        var fromLng: Double,
        var toLat: Double,
        var toLng: Double,
        var fromBearing: Double?,
        var toBearing: Double?,
        var startMs: Long,
        var durationMs: Long,
        var turnStartMs: Long,
        var lastMoveMs: Long,
        var intervalMs: Long?,
    )

    private val tracks = HashMap<String, Track>()

    /** `id` is now reported at (lat, lng) heading `bearing`, as of `nowMs`. */
    fun target(id: String, lat: Double, lng: Double, bearing: Double?, nowMs: Long) {
        val track = tracks[id]
        if (track == null) {
            tracks[id] = Track(lat, lng, lat, lng, bearing, bearing, nowMs, 0, nowMs, nowMs, null)
            return
        }
        val here = pose(track, nowMs)
        if (bearing != track.toBearing) {
            track.fromBearing = here.bearing
            track.toBearing = bearing
            track.turnStartMs = nowMs
        }
        if (lat == track.toLat && lng == track.toLng) return

        val gap = max(0L, nowMs - track.lastMoveMs)
        track.lastMoveMs = nowMs
        val previous = track.intervalMs
        // A first move after a long stop would otherwise teach it a crawl:
        // one long gap counts for at most twice the pace it had.
        val next = if (previous == null) gap else (previous + min(gap, previous * 2)) / 2
        val interval = next.coerceIn(GLIDE_MIN_MS, GLIDE_MAX_MS)
        track.intervalMs = interval
        val far = haversineMetres(here.lat, here.lng, lat, lng) > GLIDE_JUMP_M
        track.fromLat = here.lat
        track.fromLng = here.lng
        track.toLat = lat
        track.toLng = lng
        track.startMs = nowMs
        track.durationMs = if (far) 0 else if (previous == null) GLIDE_MIN_MS else interval
    }

    /** Where to draw `id` at `nowMs`; null for a vehicle never targeted. */
    fun pose(id: String, nowMs: Long): Pose? = tracks[id]?.let { pose(it, nowMs) }

    /** Whether any vehicle is still on its way (or turning) at `nowMs`. */
    fun moving(nowMs: Long): Boolean = tracks.values.any {
        nowMs < it.startMs + it.durationMs || (it.fromBearing != it.toBearing && nowMs < it.turnStartMs + TURN_MS)
    }

    /** Forget every vehicle not in `ids`. */
    fun retain(ids: Set<String>) {
        tracks.keys.retainAll(ids)
    }

    private fun pose(t: Track, nowMs: Long): Pose {
        val f = if (t.durationMs <= 0) 1.0 else ((nowMs - t.startMs).toDouble() / t.durationMs).coerceIn(0.0, 1.0)
        val from = t.fromBearing
        val to = t.toBearing
        val bearing = if (from == null || to == null) {
            to
        } else {
            val g = ((nowMs - t.turnStartMs).toDouble() / TURN_MS).coerceIn(0.0, 1.0)
            normalise(from + shortestTurn(from, to) * g)
        }
        return Pose(t.fromLat + (t.toLat - t.fromLat) * f, t.fromLng + (t.toLng - t.fromLng) * f, bearing)
    }

    private fun shortestTurn(from: Double, to: Double): Double {
        val d = ((to - from) % 360 + 540) % 360 - 180
        return if (abs(d) == 180.0) 180.0 else d
    }

    private fun normalise(degrees: Double): Double = ((degrees % 360) + 360) % 360
}
