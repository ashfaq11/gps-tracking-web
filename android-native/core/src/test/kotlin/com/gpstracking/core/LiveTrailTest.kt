package com.gpstracking.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertSame

class LiveTrailTest {
    @Test
    fun positionsJoinInTimeOrder() {
        var t = withLiveTrail(emptyMap(), listOf(fix(1, 0)), 10)
        t = withLiveTrail(t, listOf(fix(3, 60, 300.0)), 10)
        t = withLiveTrail(t, listOf(fix(2, 30, 150.0)), 10)
        assertEquals(listOf(1L, 2L, 3L), t.getValue("dev-a").map { it.id })
    }

    @Test
    fun aFixAlreadyHeldChangesNothing() {
        val t = withLiveTrail(emptyMap(), listOf(fix(1, 0)), 10)
        assertSame(t, withLiveTrail(t, listOf(fix(1, 0)), 10))
    }

    @Test
    fun aPositionAfterALongSilenceStartsAgainWithoutTheOldHalt() {
        // Last session's saved position (yesterday's halt), then today's.
        val oldHalt = fix(1, 0, speed = 0)
        val now = fix(2, GAP_SILENCE_S + 60L, 5000.0, speed = 0)
        val t = withLiveTrail(withLiveTrail(emptyMap(), listOf(oldHalt), 10), listOf(now), 10)
        assertEquals(listOf(2L), t.getValue("dev-a").map { it.id })
    }

    @Test
    fun eachTrailKeepsItsNewest() {
        var t: Map<String, List<Fix>> = emptyMap()
        (1L..5L).forEach { t = withLiveTrail(t, listOf(fix(it, it * 10, it * 50.0)), 3) }
        assertEquals(listOf(3L, 4L, 5L), t.getValue("dev-a").map { it.id })
    }
}
