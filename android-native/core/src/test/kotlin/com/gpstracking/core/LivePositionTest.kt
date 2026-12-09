package com.gpstracking.core

import kotlin.test.Test
import kotlin.test.assertEquals

class LivePositionTest {
    @Test
    fun aStaleRepeatOfTheHaltSpotKeepsTheShownPosition() {
        val halt = fix(1, 0, speed = 0)
        val moved = fix(2, 60, 500.0)
        val seen = rememberPosition(rememberPosition(emptyList(), halt), moved)
        val repeat = fix(3, 120, speed = 40)
        val placed = placeFix(moved, repeat, seen)
        assertEquals(moved.latitude, placed.latitude)
        assertEquals(repeat.receivedAt, placed.receivedAt)
    }

    @Test
    fun aFixWithNoLockKeepsTheShownPosition() {
        val shown = fix(1, 0, 500.0)
        assertEquals(shown.latitude, placeFix(shown, fix(2, 60, gpsFixed = false), emptyList()).latitude)
        assertEquals(shown.latitude, placeFix(shown, fix(3, 60, satellites = 0), emptyList()).latitude)
    }

    @Test
    fun aRealMoveAndAParkedReadingAreTaken() {
        val shown = fix(1, 0, speed = 0)
        val seen = rememberPosition(emptyList(), shown)
        assertEquals(fix(2, 60, 500.0).latitude, placeFix(shown, fix(2, 60, 500.0), seen).latitude)
        assertEquals(shown.latitude, placeFix(shown, fix(3, 60, speed = 0), seen).latitude)
    }

    @Test
    fun positionsOlderThanThirtyMinutesAreForgotten() {
        val seen = rememberPosition(rememberPosition(emptyList(), fix(1, 0)), fix(2, 31 * 60L, 500.0))
        assertEquals(1, seen.size)
    }

    @Test
    fun aLateFixIsALivePositionButARepeatIsNot() {
        val halt = fix(1, 0, speed = 0)
        val moved = fix(2, 60, 500.0)
        val seen = rememberPosition(rememberPosition(emptyList(), halt), moved)
        assertEquals(false, fix(3, 120, speed = 40).isLivePosition(seen))
        assertEquals(true, fix(4, 30, 250.0).isLivePosition(seen))
        assertEquals(false, fix(5, 120, 800.0, gpsFixed = false).isLivePosition(seen))
    }
}
