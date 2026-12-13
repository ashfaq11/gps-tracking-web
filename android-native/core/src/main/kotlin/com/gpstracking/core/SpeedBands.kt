package com.gpstracking.core

import kotlin.math.PI
import kotlin.math.cos

/**
 * Speed-coloured history tracks, as the web draws them (speed-bands.ts): blue under 80 km/h, light red
 * 80-100, full red above 100 -- or above the vehicle's overspeed limit when it is known.
 * Consecutive edges in the same band are one run, and each run is thinned with Douglas-Peucker so
 * a 500 km day stays smooth to pan.
 */
object SpeedBands {
    /** blue, light red, full red (ARGB). */
    val COLORS = intArrayOf(0xFF1A73E8.toInt(), 0xFFF28B82.toInt(), 0xFFD93025.toInt())
    val HEX = listOf("#1A73E8", "#F28B82", "#D93025")
    /** Light red from the first, full red above the second. */
    private val LIMITS = intArrayOf(80, 100)

    /** Douglas-Peucker tolerance, metres: well under a lane's width. */
    const val SIMPLIFY_M = 4.0

    fun band(kmh: Double, limitKmh: Int? = null): Int {
        val redAbove = if (limitKmh != null && limitKmh > 0) limitKmh else LIMITS[1]
        return when {
            kmh > redAbove -> 2
            kmh >= LIMITS[0] -> 1
            else -> 0
        }
    }

    /** Legend rows: band index and its range in km/h; a low limit drops the light-red band it empties. */
    fun legend(limitKmh: Int? = null): List<Pair<Int, String>> {
        val red = if (limitKmh != null && limitKmh > 0) limitKmh else LIMITS[1]
        val a = LIMITS[0]
        return listOfNotNull(
            0 to "< ${minOf(a, red)}",
            if (red > a) 1 to "$a–$red" else null,
            2 to "> $red",
        )
    }

    data class Run(val fixes: List<Fix>, val band: Int)

    /**
     * One continuous stretch as coloured runs. An edge takes the mean of its two ends' known
     * speeds; an edge with neither known keeps the band before it. Runs share their boundary fix.
     */
    fun runs(stretch: List<Fix>, limitKmh: Int? = null, toleranceM: Double = SIMPLIFY_M): List<Run> {
        if (stretch.size < 2) return emptyList()
        val out = ArrayList<Run>()
        var band = 0
        var runBand = -1
        var start = 0
        for (i in 1 until stretch.size) {
            val known = listOfNotNull(stretch[i - 1].speedKmh, stretch[i].speedKmh).filter { it >= 0 }
            if (known.isNotEmpty()) band = band(known.average(), limitKmh)
            if (runBand < 0) {
                runBand = band
            } else if (band != runBand) {
                out += Run(simplify(stretch.subList(start, i), toleranceM), runBand)
                start = i - 1
                runBand = band
            }
        }
        out += Run(simplify(stretch.subList(start, stretch.size), toleranceM), maxOf(runBand, 0))
        return out
    }

    /** Douglas-Peucker on lat/lng with a tolerance in metres; the ends always stay. */
    fun simplify(points: List<Fix>, toleranceM: Double = SIMPLIFY_M): List<Fix> {
        val n = points.size
        if (n < 3 || toleranceM <= 0) return points.toList()
        val kx = 111_320.0 * cos(points[0].latitude * PI / 180)
        val ky = 110_540.0
        val x = DoubleArray(n) { points[it].longitude * kx }
        val y = DoubleArray(n) { points[it].latitude * ky }
        val keep = BooleanArray(n)
        keep[0] = true
        keep[n - 1] = true
        val tol2 = toleranceM * toleranceM
        val stack = ArrayDeque<IntArray>()
        stack.addLast(intArrayOf(0, n - 1))
        while (stack.isNotEmpty()) {
            val (a, b) = stack.removeLast()
            val dx = x[b] - x[a]
            val dy = y[b] - y[a]
            val len2 = dx * dx + dy * dy
            var worst = -1
            var worstD = tol2
            for (i in a + 1 until b) {
                var px = x[i] - x[a]
                var py = y[i] - y[a]
                if (len2 > 0) {
                    val t = ((px * dx + py * dy) / len2).coerceIn(0.0, 1.0)
                    px -= t * dx
                    py -= t * dy
                }
                val d = px * px + py * py
                if (d > worstD) {
                    worstD = d
                    worst = i
                }
            }
            if (worst > 0) {
                keep[worst] = true
                stack.addLast(intArrayOf(a, worst))
                stack.addLast(intArrayOf(worst, b))
            }
        }
        return points.filterIndexed { i, _ -> keep[i] }
    }

    /** A stretch's runs back as one line. */
    fun join(runs: List<Run>): List<Fix> = runs.flatMapIndexed { i, r -> if (i == 0) r.fixes else r.fixes.drop(1) }
}
