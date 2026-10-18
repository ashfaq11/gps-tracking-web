package com.gpstracking.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class RouteTest {
    @Test
    fun dropsNoLockAndZeroZeroFixes() {
        val fixes = listOf(
            fix(1, 0),
            fix(2, 10, 80.0, gpsFixed = false),
            fix(3, 20, 160.0, satellites = 0),
            fix(4, 30, 240.0).copy(latitude = 0.0, longitude = 0.0),
            fix(5, 40, 320.0),
        )
        assertEquals(listOf(1L, 5L), cleanRoute(fixes).map { it.id })
    }

    @Test
    fun dropsAPointFartherThanTheSpeedsAllowButKeepsRealDriving() {
        // 30 km/h ~ 8 m/s: 10 s apart allows ~125 m plus jitter. One fix
        // bounces 400 m out and back; its neighbours agree with each other.
        val fixes = listOf(fix(1, 0, 0.0), fix(2, 10, 400.0), fix(3, 20, 160.0), fix(4, 30, 240.0))
        assertEquals(listOf(1L, 3L, 4L), cleanRoute(fixes).map { it.id })
    }

    @Test
    fun neverJudgesFixesMinutesApart() {
        val fixes = listOf(fix(1, 0, 0.0), fix(2, 600, 5000.0), fix(3, 1200, 100.0))
        assertEquals(3, cleanRoute(fixes).size)
    }

    @Test
    fun topSpeedIgnoresSpikesAndJunk() {
        val fixes = listOf(fix(1, 0, speed = 40), fix(2, 10, speed = 240), fix(3, 20, speed = 45), fix(4, 30, speed = 120), fix(5, 40, speed = 60))
        // 240 is over the plausible cap; 120 is more than 50 above both its neighbours.
        assertEquals(60, plausibleTopSpeed(fixes))
    }

    @Test
    fun topSpeedIndexPointsAtTheFirstFastestBelievableFix() {
        val fixes = listOf(
            fix(1, 0, speed = 40),
            fix(2, 10, speed = 72),
            fix(3, 20, speed = 65, gpsFixed = false, satellites = 0), // no lock: never counts
            fix(4, 30, speed = 72), // a tie keeps the first
            fix(5, 40, speed = 30),
        )
        assertEquals(1, topSpeedIndex(fixes))
        assertEquals(null, topSpeedIndex(listOf(fix(1, 0, speed = null))))
        assertEquals(null, topSpeedIndex(emptyList()))
    }

    @Test
    fun distanceAddsUpSegments() {
        val km = trackDistanceKm(listOf(fix(1, 0, 0.0), fix(2, 10, 500.0), fix(3, 20, 1000.0)))
        assertTrue(km in 0.99..1.01, "was $km")
    }
}
