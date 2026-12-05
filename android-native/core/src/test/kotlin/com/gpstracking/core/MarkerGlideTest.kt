package com.gpstracking.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class MarkerGlideTest {
    @Test
    fun aVehicleGlidesAtAnEvenPaceOverTheTimeBetweenItsUpdates() {
        val glide = MarkerGlide()
        glide.target("a", 17.0, 78.0, 0.0, 0)
        glide.target("a", 17.001, 78.0, 0.0, 10_000) // first move: quick
        glide.target("a", 17.002, 78.0, 0.0, 20_000) // learnt: 10 s between updates
        assertEquals(17.0015, glide.pose("a", 25_000)!!.lat, 1e-9)
        assertTrue(glide.moving(25_000))
        assertEquals(17.002, glide.pose("a", 30_000)!!.lat, 1e-9)
        assertFalse(glide.moving(30_001))
    }

    @Test
    fun aFixMidGlideStartsFromWhereTheVehicleIs() {
        val glide = MarkerGlide()
        glide.target("a", 17.0, 78.0, null, 0)
        glide.target("a", 17.001, 78.0, null, 500) // 1 s glide
        val mid = glide.pose("a", 1_000)!!.lat
        glide.target("a", 17.003, 78.0, null, 1_000)
        assertEquals(mid, glide.pose("a", 1_000)!!.lat, 1e-12)
    }

    @Test
    fun aSignalGapJumpsAndTheHeadingTurnsTheShortWay() {
        val glide = MarkerGlide()
        glide.target("a", 17.0, 78.0, 350.0, 0)
        glide.target("a", 17.5, 78.0, 10.0, 10_000) // ~55 km away
        val p = glide.pose("a", 10_000)!!
        assertEquals(17.5, p.lat, 1e-9)
        assertEquals(350.0, p.bearing!!, 1e-9)
        val half = glide.pose("a", 10_400)!!.bearing!!
        assertEquals(0.0, half, 1e-9) // through north, not round by the south
    }
}
