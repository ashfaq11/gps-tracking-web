package com.gpstracking.core

import java.time.Instant

/**
 * Halts close together are drawn as ONE marker, not a pile of overlapping badges (the web app's
 * halt-clusters.ts is the twin). Drawing only: the halts list, the stat tiles and the reports
 * still count every halt.
 */
data class HaltCluster(
    /** Indexes into the day's stops, oldest first. */
    val members: List<Int>,
    /** Where the badge is drawn: the longest member's midpoint. */
    val lat: Double,
    val lng: Double,
    val totalMinutes: Double,
    val from: Instant,
    val to: Instant,
    /** The longest member's index: what tapping the badge opens when it stands for one halt. */
    val longest: Int,
) {
    val count: Int get() = members.size
}

/** Halts this close to a group's first halt join it. */
const val HALT_CLUSTER_NEAR_M = 35.0

/** Zoomed out, badges collide over a wider area, so the circle is wider. */
const val HALT_CLUSTER_FAR_M = 80.0

/** Below this zoom the wider circle applies. */
const val HALT_CLUSTER_ZOOM = 15.0

fun haltClusterRadius(zoom: Double): Double = if (zoom < HALT_CLUSTER_ZOOM) HALT_CLUSTER_FAR_M else HALT_CLUSTER_NEAR_M

/** Greedy grouping in time order: a halt joins the first group whose FIRST halt is within [radiusM]. */
fun clusterHalts(stops: List<Stop>, radiusM: Double = HALT_CLUSTER_NEAR_M): List<HaltCluster> {
    val groups = ArrayList<MutableList<Int>>()
    stops.withIndex().filter { it.value.minutes >= HISTORY_HALT_MIN }.sortedBy { it.value.from }.forEach { (index, stop) ->
        val spot = stop.midpoint
        val group = groups.firstOrNull { g ->
            val first = stops[g[0]].midpoint
            haversineMetres(first.latitude, first.longitude, spot.latitude, spot.longitude) <= radiusM
        }
        if (group != null) group += index else groups += mutableListOf(index)
    }
    return groups.map { members ->
        val longest = members.maxByOrNull { stops[it].minutes }!!
        val place = stops[longest].midpoint
        HaltCluster(
            members = members,
            lat = place.latitude,
            lng = place.longitude,
            totalMinutes = members.sumOf { stops[it].minutes },
            from = members.minOf { stops[it].from },
            to = members.maxOf { stops[it].to },
            longest = longest,
        )
    }
}

/** The caption over a halt's P pin: its duration, or "× 3 · 6h 20m" for a merged group (the pin says P). */
fun haltPinCaption(duration: String, count: Int): String = if (count > 1) "× $count · $duration" else duration

/** The text on a halt's badge: "P · 2h 31m", or "P × 3 · 6h 20m" for a merged group. */
fun haltBadgeText(duration: String, count: Int): String = if (count > 1) "P × $count · $duration" else "P · $duration"
