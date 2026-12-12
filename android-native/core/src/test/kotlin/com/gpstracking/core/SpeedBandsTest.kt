package com.gpstracking.core

import kotlin.test.Test
import kotlin.test.assertEquals

class SpeedBandsTest {
    private fun fix(i: Int, lat: Double, lng: Double, speed: Int?) =
        Fix(id = i.toLong(), deviceId = "d", latitude = lat, longitude = lng, speedKmh = speed, receivedAt = "2026-12-12T00:00:00Z")

    @Test
    fun bands() {
        assertEquals(listOf(0, 0, 1, 1, 2, 2, 3), listOf(0, 39, 40, 59, 60, 80, 81).map { SpeedBands.band(it.toDouble()) })
        assertEquals(3, SpeedBands.band(55.0, 50))
        assertEquals(2, SpeedBands.band(90.0, 100))
    }

    @Test
    fun legendDropsEmptyBands() {
        assertEquals(listOf("< 40", "40–50", "> 50"), SpeedBands.legend(50).map { it.second })
    }

    @Test
    fun groupsRunsAndThins() {
        val speeds = listOf(10, 10, 10, 90, 90, 90)
        val line = speeds.mapIndexed { i, s -> fix(i, 17.0, 78.0 + i * 0.001, s) }
        val runs = SpeedBands.runs(line)
        assertEquals(listOf(0, 1, 3), runs.map { it.band })
        assertEquals(listOf(0L, 2L, 3L, 5L), SpeedBands.join(runs).map { it.id })
    }

    @Test
    fun keepsCorners() {
        val corner = listOf(fix(0, 17.0, 78.0, 0), fix(1, 17.01, 78.0, 0), fix(2, 17.01, 78.01, 0))
        assertEquals(3, SpeedBands.simplify(corner).size)
    }
}
