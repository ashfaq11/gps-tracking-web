package com.gpstracking.core

import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals

class HaltClustersTest {
    private val base = Instant.parse("2026-10-11T00:00:00Z")

    /** A halt of [minutes] starting [startMin] minutes in, [metresNorth] from the fixed spot. */
    private fun halt(startMin: Long, minutes: Long, metresNorth: Double): Stop {
        val f = fix(startMin, startMin * 60, metresNorth, speed = 0)
        return Stop(listOf(f), base.plusSeconds(startMin * 60), base.plusSeconds((startMin + minutes) * 60))
    }

    @Test
    fun nearbyHaltsMergeIntoOneWithTheTotalAndTheSpan() {
        val stops = listOf(halt(0, 151, 0.0), halt(200, 77, 10.0), halt(300, 152, 20.0))
        val clusters = clusterHalts(stops)
        assertEquals(1, clusters.size)
        assertEquals(3, clusters[0].count)
        assertEquals(380.0, clusters[0].totalMinutes, 0.001)
        assertEquals(2, clusters[0].longest)
        assertEquals(listOf(0, 1, 2), clusters[0].members)
        assertEquals(stops[0].from, clusters[0].from)
        assertEquals(stops[2].to, clusters[0].to)
    }

    @Test
    fun haltsFurtherApartStaySeparate() {
        assertEquals(2, clusterHalts(listOf(halt(0, 30, 0.0), halt(60, 30, 120.0))).size)
    }

    @Test
    fun aChainDoesNotCreepAwayFromTheFirstHalt() {
        // 27 m steps: the 2nd is within 35 m of the 1st, the 3rd (54 m) is not.
        val clusters = clusterHalts(listOf(halt(0, 20, 0.0), halt(30, 20, 27.0), halt(60, 20, 54.0)))
        assertEquals(listOf(2, 1), clusters.map { it.count })
    }

    @Test
    fun theWiderCircleJoinsHaltsTheNarrowOneKeepsApart() {
        val stops = listOf(halt(0, 20, 0.0), halt(30, 20, 55.0))
        assertEquals(2, clusterHalts(stops, haltClusterRadius(16.0)).size)
        assertEquals(1, clusterHalts(stops, haltClusterRadius(14.0)).size)
    }

    @Test
    fun shortStopsAreNotHalts() {
        assertEquals(0, clusterHalts(listOf(halt(0, 0, 0.0))).size)
    }

    @Test
    fun aStopOfAMinuteGetsAMarkShorterOnesDoNot() {
        val minute = Stop(listOf(fix(0, 0, 0.0, speed = 0)), base, base.plusSeconds(60))
        val half = Stop(listOf(fix(5, 300, 500.0, speed = 0)), base.plusSeconds(300), base.plusSeconds(330))
        assertEquals(1, clusterHalts(listOf(minute, half)).size)
    }

    @Test
    fun pinCaption() {
        assertEquals("2h 31m", haltPinCaption("2h 31m", 1))
        assertEquals("× 3 · 6h 20m", haltPinCaption("6h 20m", 3))
    }

    @Test
    fun badgeText() {
        assertEquals("P · 2h 31m", haltBadgeText("2h 31m", 1))
        assertEquals("P × 3 · 6h 20m", haltBadgeText("6h 20m", 3))
    }
}
