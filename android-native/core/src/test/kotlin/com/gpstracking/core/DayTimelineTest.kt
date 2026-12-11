package com.gpstracking.core

import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class DayTimelineTest {
    private val since = Instant.parse("2026-10-11T00:00:00Z")

    /** Fixes every 60 s moving north at `speed`, `step` metres apart, from `id`/`t0`/`m0`. */
    private fun drive(id: Long, t0: Long, m0: Double, count: Int, step: Double = 1000.0, speed: Int = 60) =
        (0 until count).map { fix(id + it, t0 + it * 60L, m0 + it * step, speed = speed) }

    private fun parked(id: Long, t0: Long, m: Double, count: Int, every: Long = 60) =
        (0 until count).map { fix(id + it, t0 + it * every, m, speed = 0) }

    private fun summary(fixes: List<Fix>, now: Instant) =
        daySummary(cleanRoute(fixes), findStops(fixes, now = now, since = since, until = now), since, now)

    @Test
    fun figuresAreTheSumOfTheTimeline() {
        val fixes = drive(1, 0, 0.0, 11) +            // 0-10 min, 10 km
            parked(100, 660, 10_000.0, 20) +           // ~20 min halt
            drive(200, 1920, 10_000.0, 6)              // 5 min, 5 km
        val s = summary(fixes, Instant.parse("2026-10-11T02:00:00Z"))
        val trips = s.entries.filterIsInstance<DayEntry.Trip>()
        val halts = s.entries.filterIsInstance<DayEntry.Halt>()
        assertEquals(trips.sumOf { it.km }, s.distanceKm, 1e-9)
        assertEquals(trips.sumOf { it.runningMinutes }, s.runningMinutes, 1e-9)
        assertEquals(halts.size, s.haltCount)
        assertEquals(trips.mapNotNull { it.topKmh }.max(), s.topKmh)
    }

    @Test
    fun aStopUnderTenMinutesIsNotAHaltAndNotRunningTime() {
        // 10 min drive, 7 min stop at a signal, 10 min drive: one trip, no halt (the API's 10-min rule).
        val fixes = drive(1, 0, 0.0, 11) + parked(100, 660, 10_000.0, 7) + drive(200, 1080, 10_000.0, 11)
        // Five minutes after the last fix: not yet quiet long enough to be parked.
        val s = summary(fixes, fixes.last().time().plusSeconds(300))
        assertEquals(0, s.haltCount)
        assertEquals(1, s.entries.count { it is DayEntry.Trip })
        assertTrue(s.runningMinutes < 27.0, "the 7-min stop is not running time: ${s.runningMinutes}")
        assertTrue(s.runningMinutes >= 19.0, "both drives count: ${s.runningMinutes}")
    }

    @Test
    fun aHaltOfTenMinutesOrMoreSplitsTheTrips() {
        val fixes = drive(1, 0, 0.0, 11) + parked(100, 660, 10_000.0, 15) + drive(200, 1560, 10_000.0, 11)
        val s = summary(fixes, fixes.last().time().plusSeconds(300))
        assertEquals(1, s.haltCount)
        assertEquals(listOf(true, false, true), s.entries.map { it is DayEntry.Trip })
    }

    @Test
    fun haltLengthMatchesTheClockTimesShown() {
        // 1:38:50 to 9:59:10 reads "1:38 am – 9:59 pm": 20h 21m, not a rounded 20h 22m.
        val a = since.plusSeconds(1 * 3600 + 38 * 60 + 50)
        val b = since.plusSeconds(21 * 3600 + 59 * 60 + 10)
        val stop = Stop(listOf(fix(1, 0, speed = 0)), a, b)
        val route = listOf(fix(1, 0, 0.0), fix(2, 60, 1000.0), fix(3, 21L * 3600 + 59 * 60 + 70, 1000.0, speed = 20))
        val s = daySummary(route, listOf(stop), since, since.plusSeconds(23 * 3600))
        val halt = s.entries.filterIsInstance<DayEntry.Halt>().single()
        assertEquals(20 * 60 + 21L, halt.shownMinutes)
    }

    @Test
    fun anOngoingHaltRunsToNow() {
        val now = Instant.parse("2026-10-11T05:00:00Z")
        val fixes = drive(1, 0, 0.0, 11) + parked(100, 660, 10_000.0, 3)
        val halt = summary(fixes, now).entries.filterIsInstance<DayEntry.Halt>().single()
        assertTrue(halt.ongoing)
        assertEquals(java.time.Duration.between(since.plusSeconds(660), now).toMinutes(), halt.shownMinutes)
    }

    @Test
    fun aTripMovingAtMidnightIsMarkedFromThePreviousDay() {
        val s = summary(drive(1, 0, 0.0, 11), Instant.parse("2026-10-11T01:00:00Z"))
        assertTrue((s.entries.first() as DayEntry.Trip).fromPreviousDay)
        val later = summary(drive(1, 3600, 0.0, 11), Instant.parse("2026-10-11T03:00:00Z"))
        assertFalse((later.entries.first() as DayEntry.Trip).fromPreviousDay)
    }

    @Test
    fun driftUnderTwoHundredMetresIsNoTripAndNotCounted() {
        val fixes = drive(1, 0, 0.0, 4, step = 30.0, speed = 6)
        val s = summary(fixes, Instant.parse("2026-10-11T01:00:00Z"))
        assertEquals(0.0, s.distanceKm)
        assertEquals(0.0, s.runningMinutes)
        assertTrue(s.entries.none { it is DayEntry.Trip })
    }

    @Test
    fun noPositionsMeansNoEntriesAndZeroFigures() {
        val s = daySummary(emptyList(), emptyList(), since, since.plusSeconds(3600))
        assertTrue(s.entries.isEmpty())
        assertEquals(0, s.haltCount)
        assertEquals(null, s.topKmh)
    }
}
