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
    fun theShownPositionKeepsItsLockSoOneNoLockReportDoesNotMarkItOld() {
        val shown = fix(1, 0, 500.0)
        val next = fix(2, 60, gpsFixed = false, satellites = 0)
        val placed = placeFix(shown, next, emptyList())
        assertEquals(true, placed.gpsFixed)
        assertEquals(8, placed.satellites)
        assertEquals(next.receivedAt, placed.receivedAt)
        assertEquals(false, placed.positionMayBeOld())
    }

    @Test
    fun aShownPositionWithNoLockStillHasNoLock() {
        val shown = fix(1, 0, gpsFixed = false, satellites = 0)
        assertEquals(true, placeFix(shown, fix(2, 60, gpsFixed = false, satellites = 0), emptyList()).positionMayBeOld())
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

    @Test
    fun aParkedRepeatOfThePreviousHaltKeepsTheNewHalt() {
        // Halted at P, drove to Q (2 km), parked; the tracker then sends P again at 0 km/h.
        val p = fix(1, 0, speed = 0)
        val q = fix(2, 600, 2_000.0, speed = 0)
        val seen = rememberPosition(rememberPosition(emptyList(), p), q)
        val repeat = fix(3, 900, speed = 0)
        assertEquals(q.latitude, placeFix(q, repeat, seen).latitude)
        assertEquals(false, repeat.isLivePosition(seen))
        // And it stays a repeat while it keeps coming.
        val seen2 = rememberPosition(seen, repeat)
        assertEquals(q.latitude, placeFix(q, fix(4, 920, speed = 0), seen2).latitude)
    }

    @Test
    fun driftWhileParkedIsNotLeavingTheSpot() {
        val a = fix(1, 0, speed = 0)
        val drift = fix(2, 60, 8.0, speed = 0)
        val seen = rememberPosition(rememberPosition(emptyList(), a), drift)
        assertEquals(a.latitude, placeFix(drift, fix(3, 120, speed = 0), seen).latitude)
    }

    @Test
    fun theServersRepeatOfALeftSpotDoesNotMoveTheVehicleBack() {
        val p = fix(1, 0, speed = 0)
        val q = fix(2, 600, 2_000.0, speed = 0)
        val seen = rememberPosition(rememberPosition(emptyList(), p), q)
        assertEquals(q.latitude, placeServerFix(q, fix(3, 900, speed = 0), seen).latitude)
        // The server returning the reading the socket already brought stands.
        assertEquals(q.latitude, placeServerFix(p, q, seen).latitude)
        // Nothing seen yet (a cold start): the server's answer stands.
        assertEquals(p.latitude, placeServerFix(q, fix(3, 900, speed = 0), emptyList()).latitude)
    }

    @Test
    fun aNoLockServerReportKeepsTheGoodShownPositionAndItsLock() {
        val shown = fix(1, 0, 500.0, speed = 0)
        val noLock = fix(2, 1_200, 510.0, speed = 0, gpsFixed = false, satellites = null)
        val placed = placeServerFix(shown, noLock, emptyList())
        assertEquals(shown.latitude, placed.latitude)
        assertEquals(true, placed.gpsFixed)
        assertEquals(noLock.receivedAt, placed.receivedAt)
        assertEquals(false, placed.positionMayBeOld())
        // Hours later at the same spot: parked under cover.
        assertEquals(true, placeServerFix(shown, fix(3, 18_000, 500.0, speed = 0, satellites = 0), emptyList()).gpsFixed)
    }

    @Test
    fun anOldShownPositionSomewhereElseGivesWayToTheServer() {
        val shown = fix(1, 0, 500.0, speed = 0)
        val elsewhere = fix(2, LOCK_CARRY.seconds + 60, 5_000.0, speed = 0, gpsFixed = false)
        assertEquals(elsewhere.latitude, placeServerFix(shown, elsewhere, emptyList()).latitude)
    }
}
