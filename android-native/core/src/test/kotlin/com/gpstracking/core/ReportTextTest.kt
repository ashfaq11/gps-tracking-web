package com.gpstracking.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class ReportTextTest {
    private val trip = DeviceReport(
        deviceId = "A1", distanceKm = 12.345, maxSpeedKmh = 72, runningMinutes = 95.0,
        haltCount = 2, haltMinutes = 40.0,
    )

    @Test
    fun `vehicle report lists distance, halts and the driving score`() {
        val driving = DeviceDriving(
            deviceId = "A1", score = 86, distanceKm = 12.3, drivingMinutes = 95.0,
            overspeedMinutes = 3.0, nightMinutes = 0.0, suddenStops = 1, suddenStarts = 0,
        )
        val text = vehicleReportText("Truck", "Today", trip, driving)
        assertTrue(text.startsWith("Truck — Today\n"), text)
        assertTrue("Distance: 12.3 km" in text || "Distance: 12.35 km" in text, text)
        assertTrue("Halts: 2" in text, text)
        assertTrue("Driving score: 86" in text, text)
    }

    @Test
    fun `a vehicle with no trips says so`() {
        assertEquals("Truck — Today\nNo trips in this period.", vehicleReportText("Truck", "Today", null, null))
    }
}
