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

    @Test
    fun `geofence report lists each geofence, its vehicles and the crossings`() {
        val report = GeofenceReport(
            since = "2026-10-21T18:30:00Z",
            until = "2026-10-22T18:30:00Z",
            totals = GeofenceReportTotals(
                geofences = 1, entries = 2, exits = 1, alerts = 1, vehicles = 1,
                timeInsideMinutes = 95.0, timeOutsideMinutes = 0.0,
            ),
            geofences = listOf(
                GeofenceReportRow(
                    geofenceId = 7, name = "Depot", entries = 2, exits = 1, alerts = 1,
                    timeInsideMinutes = 95.0, timeOutsideMinutes = 0.0,
                    vehicles = listOf(GeofenceReportVehicle("A1", entries = 2, exits = 1, timeInsideMinutes = 95.0)),
                ),
                // A quiet geofence is left out of the text.
                GeofenceReportRow(geofenceId = 8, name = "Quiet", entries = 0, exits = 0, alerts = 0, timeInsideMinutes = 0.0, timeOutsideMinutes = 0.0),
            ),
        )
        val crossing = GeofenceEvent(
            id = 1, geofenceId = 7, geofenceName = "Depot", deviceId = "A1", kind = "enter",
            latitude = 12.97, longitude = 77.59, occurredAt = "2026-10-22T04:30:00Z",
        )
        val text = geofenceReportText("Today", report, listOf(crossing)) { if (it == "A1") "Truck" else it }
        assertTrue(text.startsWith("Geofence report — Today\n3 crossing(s): 2 in · 1 out"), text)
        assertTrue("Depot\nIn: 2 · Out: 1" in text, text)
        assertTrue("  Truck: 2 in · 1 out" in text, text)
        assertTrue("Truck entered Depot" in text, text)
        assertTrue("Quiet" !in text, text)
    }

    @Test
    fun aVehicleReportCarriesItsEngineHours() {
        val engine = DeviceEngineHours("1", engineHours = 2.5, sessions = 2, longestSessionHours = 1.5)
        val text = vehicleReportText("JCB", "Today", null, null, engine)
        assertTrue(text.contains("Engine hours: 2h 30m · Sessions: 2"))
        assertTrue(!text.contains("No trips"))
    }
}
