package com.gpstracking.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class ReplayTest {
    private val driving = (0L until 10L).map { fix(it, it * 10, it * 100.0) }

    @Test
    fun theHeadSlidesBetweenFixesAtTheChosenSpeed() {
        val replay = Replay(driving, speed = 10) // 10 s gaps -> 1 s per segment
        assertEquals(0.5, replay.advance(0.0, 500.0), 1e-9)
        val p = replay.point(0.5)!!
        assertTrue(p.lat > driving[0].latitude && p.lat < driving[1].latitude)
        assertEquals(0.0, p.bearing!!, 1.0) // heading north
        assertEquals(9.0, replay.advance(0.0, 60_000.0))
    }

    @Test
    fun aLongMidDayHaltIsSqueezedAndEndHaltsAreSkipped() {
        val parkedAtStart = (0L until 5L).map { fix(it, it * 10, 0.0, speed = 0) }
        val drive = (5L until 10L).map { fix(it, it * 10, (it - 4) * 100.0) }
        val parkedMid = (10L until 400L).map { fix(it, it * 10, 600.0, speed = 0) }
        val drive2 = (400L until 405L).map { fix(it, it * 10, 600.0 + (it - 399) * 100.0) }
        val replay = Replay(parkedAtStart + drive + parkedMid + drive2, speed = 10)
        // The opening halt costs nothing: a tiny step jumps straight past it.
        assertTrue(replay.advance(0.0, 1.0) >= 4.0)
        // 390 parked fixes in the middle take at most PARKED_DWELL_MS, not 390 s.
        assertTrue(replay.durationSeconds < 20, "took ${replay.durationSeconds}s")
    }
}
