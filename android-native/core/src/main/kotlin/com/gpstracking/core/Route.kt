package com.gpstracking.core

import java.time.Duration
import kotlin.math.asin
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

/** Metres between two fixes, on a sphere. */
fun haversineMetres(aLat: Double, aLng: Double, bLat: Double, bLng: Double): Double {
    val r = 6_371_000.0
    val dLat = Math.toRadians(bLat - aLat)
    val dLng = Math.toRadians(bLng - aLng)
    val h = sin(dLat / 2).let { it * it } +
        cos(Math.toRadians(aLat)) * cos(Math.toRadians(bLat)) * sin(dLng / 2).let { it * it }
    return 2 * r * asin(min(1.0, sqrt(h)))
}

fun haversineMetres(a: Fix, b: Fix): Double = haversineMetres(a.latitude, a.longitude, b.latitude, b.longitude)

/** Initial bearing from one point to another, degrees, 0 = north. */
fun bearing(aLat: Double, aLng: Double, bLat: Double, bLng: Double): Double {
    val dLng = Math.toRadians(bLng - aLng)
    val y = sin(dLng) * cos(Math.toRadians(bLat))
    val x = cos(Math.toRadians(aLat)) * sin(Math.toRadians(bLat)) -
        sin(Math.toRadians(aLat)) * cos(Math.toRadians(bLat)) * cos(dLng)
    return (Math.toDegrees(atan2(y, x)) + 360) % 360
}

/** The tracker's own lock flag, and never a position from 0 satellites. */
fun Fix.hasGpsLock(): Boolean = gpsFixed != false && satellites != 0

/** Fewest satellites a GPS receiver needs for a 3D position. */
const val MIN_FIX_SATELLITES = 4

/**
 * Whether to warn that the position shown may be old ("No GPS lock"). Only when it really had no
 * lock: a report that counts [MIN_FIX_SATELLITES] or more satellites in use came from a working fix,
 * whatever the tracker's flag says (some trackers clear the flag on a report with 13-15 satellites).
 * An unreported count with the flag cleared, or 0 satellites, still warns. Twin of the web's format.ts.
 */
fun Fix.positionMayBeOld(): Boolean = !hasGpsLock() && !(satellites != null && satellites >= MIN_FIX_SATELLITES)

/** GPS wander a parked or crawling tracker shows without moving at all. */
const val ROUTE_JITTER_M = 40.0
private const val ROUTE_SPEED_SLACK = 1.5
private const val ROUTE_SPIKE_MAX_GAP_S = 300.0

/**
 * The fixes a route is drawn and measured through -- the web app's
 * `cleanRoute`: no-lock and 0,0 fixes dropped, and any "dirty point" farther
 * from both neighbours than their reported speeds allow, while those
 * neighbours agree with each other. `fixes` oldest first; so is the result.
 */
fun cleanRoute(fixes: List<Fix>): List<Fix> {
    val usable = fixes.filter { it.hasGpsLock() && !(it.latitude == 0.0 && it.longitude == 0.0) }
    val kept = ArrayList<Fix>(usable.size)
    for (i in usable.indices) {
        val previous = kept.lastOrNull()
        val next = usable.getOrNull(i + 1)
        if (previous != null && next != null && isRouteSpike(previous, usable[i], next)) continue
        kept += usable[i]
    }
    return kept
}

/** A silence this long, with the vehicle somewhere else afterwards, is missing fixes, not a journey. */
const val GAP_SILENCE_S = 15 * 60
const val GAP_MIN_METRES = 500.0
const val IMPLAUSIBLE_KMH = 150.0
/** Leaving a halt, a tracker's first fix on the move can come this far down the road; nearer is a departure, not a gap. */
const val GAP_PARKED_MIN_METRES = 3000.0

/**
 * Indices where the line should break: the fix at that index is not known to
 * follow on from the one before it -- the tracker was out of signal (a tunnel,
 * no coverage) and its next fix is somewhere else. Needs real movement, so a
 * parked tracker's long silences are not gaps: either it covered more ground
 * than any road vehicle could, or it went quiet for [GAP_SILENCE_S] and turned
 * up at least [GAP_MIN_METRES] away. Same rule as the web's `gapIndices`.
 */
fun gapIndices(fixes: List<Fix>): List<Int> {
    val gaps = ArrayList<Int>()
    for (i in 1 until fixes.size) {
        val metres = haversineMetres(fixes[i - 1], fixes[i])
        if (metres < GAP_MIN_METRES) continue
        val seconds = secondsBetween(fixes[i - 1], fixes[i])
        val impliedKmh = if (seconds > 0) metres / seconds * 3.6 else Double.POSITIVE_INFINITY
        // A silence that starts parked is the halt itself, not missing fixes.
        val parked = (fixes[i - 1].speedKmh ?: 0) == 0 && metres < GAP_PARKED_MIN_METRES
        if (impliedKmh > IMPLAUSIBLE_KMH || (seconds > GAP_SILENCE_S && !parked)) gaps += i
    }
    return gaps
}

/** One gap's two ends, exactly as drawn: how a map finds the road [RoadPathAnswer] gave for it. */
fun gapKey(a: Fix, b: Fix): String = "${a.latitude},${a.longitude}>${b.latitude},${b.longitude}"

/** One gap as `GET /road-paths` takes it: `from_lat,from_lng,to_lat,to_lng,seconds`. */
fun gapQuery(a: Fix, b: Fix): String =
    "${a.latitude},${a.longitude},${b.latitude},${b.longitude},${Math.round(secondsBetween(a, b))}"

/** Drawing-only limits (see [drawingRoute]); the web's format.ts and the server's `?clean=true` use the same numbers. */
const val DRAW_MIN_SATELLITES = 5
const val DRAW_MAX_KMH = 150.0

/** A fix this slow, this close to the last one drawn, is GPS wander at a stop. */
const val DRIFT_MAX_KMH = 3
const val DRIFT_RADIUS_M = 30.0
/** ...but only at a halt: the vehicle stays within [DRIFT_RADIUS_M] this long (the History halt, [HISTORY_HALT_MIN]). */
const val DRIFT_HALT_S = HISTORY_HALT_MIN * 60.0
private const val DRAW_RESYNC_AFTER = 5

/**
 * The route as it is *drawn*: [cleanRoute]'s result without fixes from fewer
 * than [DRAW_MIN_SATELLITES] satellites (an unreported count passes), fixes
 * that would have needed more than [DRAW_MAX_KMH] to reach from the last one
 * drawn (after [DRAW_RESYNC_AFTER] such rejections in a row the next fix is
 * taken), and drift -- a fix at walking pace or less within [DRIFT_RADIUS_M]
 * of the last one drawn, the tangle a parked tracker draws around a halt.
 * Drift counts only at a halt: if the vehicle is more than [DRIFT_RADIUS_M]
 * from that last fix within [DRIFT_HALT_S], it was slowing for a turn, so
 * the slow fix stays on the line.
 *
 * Only the line uses this: distance, replay, stops and the report keep
 * [cleanRoute], the rule the server's trip report shares. The first and last
 * fixes always stay. `route` oldest first; so is the result.
 */
fun drawingRoute(route: List<Fix>): List<Fix> {
    val kept = ArrayList<Fix>(route.size)
    var rejected = 0
    route.forEachIndexed { index, fix ->
        val last = kept.lastOrNull()
        if (last != null && index != route.lastIndex) {
            val satellites = fix.satellites
            if (satellites != null && satellites < DRAW_MIN_SATELLITES) return@forEachIndexed
            val metres = haversineMetres(last, fix)
            val seconds = secondsBetween(last, fix)
            if (rejected < DRAW_RESYNC_AFTER && seconds > 0 && metres / 1000 / (seconds / 3600) > DRAW_MAX_KMH) {
                rejected++
                return@forEachIndexed
            }
            if ((fix.speedKmh ?: 0) <= DRIFT_MAX_KMH && metres <= DRIFT_RADIUS_M && staysPut(route, index, last)) return@forEachIndexed
        }
        kept += fix
        rejected = 0
    }
    return kept
}

/** Whether the vehicle is still within [DRIFT_RADIUS_M] of `anchor` [DRIFT_HALT_S] after it (or for the rest of the day). */
private fun staysPut(route: List<Fix>, from: Int, anchor: Fix): Boolean {
    for (j in from + 1 until route.size) {
        val next = route[j]
        if (secondsBetween(anchor, next) > DRIFT_HALT_S) return true
        val satellites = next.satellites
        if (satellites != null && satellites < DRAW_MIN_SATELLITES) continue
        if (haversineMetres(anchor, next) > DRIFT_RADIUS_M) return false
    }
    return true
}

private fun isRouteSpike(before: Fix, fix: Fix, after: Fix): Boolean {
    val out = secondsBetween(before, fix)
    val back = secondsBetween(fix, after)
    if (out > ROUTE_SPIKE_MAX_GAP_S || back > ROUTE_SPIKE_MAX_GAP_S) return false
    return haversineMetres(before, fix) > reach(before, fix, out) &&
        haversineMetres(fix, after) > reach(fix, after, back) &&
        haversineMetres(before, after) <= reach(before, after, out + back)
}

private fun reach(a: Fix, b: Fix, seconds: Double): Double {
    val metresPerSecond = ((a.speedKmh ?: 0) + (b.speedKmh ?: 0)) / 2.0 / 3.6
    return metresPerSecond * seconds.coerceAtLeast(0.0) * ROUTE_SPEED_SLACK + ROUTE_JITTER_M
}

private fun secondsBetween(a: Fix, b: Fix): Double = Duration.between(a.time(), b.time()).toMillis() / 1000.0

/** Total length of a trail, km. */
fun trackDistanceKm(fixes: List<Fix>): Double {
    var metres = 0.0
    for (i in 1 until fixes.size) metres += haversineMetres(fixes[i - 1], fixes[i])
    return metres / 1000
}

const val MAX_PLAUSIBLE_SPEED_KMH = 200
const val SPIKE_KMH = 50

/** Fastest believable reading (the web app's and API's rule), or null. */
fun plausibleTopSpeed(fixes: List<Fix>): Int? = topSpeedIndex(fixes)?.let { fixes[it].speedKmh }

/**
 * Where the fastest believable reading is in `fixes` (the first, on a tie),
 * or null: so a screen can show the moment and place, not only the number.
 * Ignores readings without a GPS lock, over MAX_PLAUSIBLE_SPEED_KMH, or
 * spiking more than SPIKE_KMH above both neighbours.
 */
fun topSpeedIndex(fixes: List<Fix>): Int? {
    var best: Int? = null
    fixes.forEachIndexed { i, fix ->
        val speed = fix.speedKmh ?: return@forEachIndexed
        if (!fix.hasGpsLock() || speed > MAX_PLAUSIBLE_SPEED_KMH) return@forEachIndexed
        val neighbours = listOfNotNull(fixes.getOrNull(i - 1), fixes.getOrNull(i + 1)).map { it.speedKmh ?: 0 }
        if (neighbours.isNotEmpty() && neighbours.all { speed > it + SPIKE_KMH }) return@forEachIndexed
        if (best == null || speed > fixes[best!!].speedKmh!!) best = i
    }
    return best
}

fun formatDistanceKm(km: Double): String = when {
    km < 1 -> "${Math.round(km * 1000)} m"
    km < 10 -> String.format(java.util.Locale.ENGLISH, "%.2f km", km)
    else -> String.format(java.util.Locale.ENGLISH, "%.1f km", km)
}

fun formatSpeed(kmh: Int?): String = if (kmh == null) "--" else "$kmh km/h"
