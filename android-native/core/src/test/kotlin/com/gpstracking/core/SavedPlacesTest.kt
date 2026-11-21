package com.gpstracking.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class SavedPlacesTest {
    private fun place(id: Long, name: String, lat: Double, lng: Double, radius: Int = 150) =
        SavedPlace(id = id, name = name, latitude = lat, longitude = lng, radiusM = radius)

    @Test
    fun aPositionInsideThePlacesRadiusIsAtThePlace() {
        val home = place(1, "Home", 12.97, 77.59)
        assertEquals("Home", nearestSavedPlace(listOf(home), 12.9705, 77.59)?.name) // about 55 m
        assertNull(nearestSavedPlace(listOf(home), 12.972, 77.59)) // about 220 m, outside 150 m
    }

    @Test
    fun eachPlaceUsesItsOwnRadiusAndTheNearestWins() {
        val yard = place(1, "Yard", 12.97, 77.59, 500)
        val gate = place(2, "Gate", 12.9702, 77.59, 50)
        assertEquals("Gate", nearestSavedPlace(listOf(yard, gate), 12.9702, 77.59)?.name)
        assertEquals("Yard", nearestSavedPlace(listOf(yard, gate), 12.973, 77.59)?.name)
    }

    @Test
    fun noPlacesMeansNoMatch() {
        assertNull(nearestSavedPlace(emptyList(), 12.9, 77.6))
    }
}
