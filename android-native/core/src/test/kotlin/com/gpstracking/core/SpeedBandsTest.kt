package com.gpstracking.core

import kotlin.test.Test
import kotlin.test.assertEquals

class SpeedBandsTest {
    private fun fix(i: Int, lat: Double, lng: Double, speed: Int?) =
        Fix(id = i.toLong(), deviceId = "d", latitude = lat, longitude = lng, speedKmh = speed, receivedAt = "2026-12-12T00:00:00Z")

    @Test
    fun bands() {
        assertEquals(listOf(0, 0, 1, 1, 2), listOf(0, 79, 80, 100, 101).map { SpeedBands.band(it.toDouble()) })
        assertEquals(2, SpeedBands.band(55.0, 50))
        assertEquals(1, SpeedBands.band(85.0, 90))
    }

    @Test
    fun legendDropsEmptyBands() {
        assertEquals(listOf("< 80", "80–100", "> 100"), SpeedBands.legend().map { it.second })
        assertEquals(listOf("< 50", "> 50"), SpeedBands.legend(50).map { it.second })
    }

    @Test
    fun groupsRunsAndThins() {
        val speeds = listOf(70, 70, 70, 120, 120, 120)
        val line = speeds.mapIndexed { i, s -> fix(i, 17.0, 78.0 + i * 0.001, s) }
        val runs = SpeedBands.runs(line)
        assertEquals(listOf(0, 1, 2), runs.map { it.band })
        assertEquals(listOf(0L, 2L, 3L, 5L), SpeedBands.join(runs).map { it.id })
    }

    @Test
    fun keepsCorners() {
        val corner = listOf(fix(0, 17.0, 78.0, 0), fix(1, 17.01, 78.0, 0), fix(2, 17.01, 78.01, 0))
        assertEquals(3, SpeedBands.simplify(corner).size)
    }
}
