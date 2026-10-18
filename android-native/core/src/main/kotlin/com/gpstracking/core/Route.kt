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
