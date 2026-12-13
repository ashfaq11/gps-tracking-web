package com.gpstracking.core

import kotlinx.serialization.json.Json
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class LocateTest {
    private val json = Json { ignoreUnknownKeys = true; explicitNulls = false }

    @Test
    fun anAnsweredWhereDecodesWithItsPosition() {
        val body = """{"device_id":"dev1","command":{"id":7,"device_id":"dev1","action":"locate","command":"WHERE#",
            "status":"confirmed","requested_at":"2026-12-13T05:28:00Z","expires_at":"2026-12-13T05:33:00Z",
            "completed_at":"2026-12-13T05:28:09Z","reply":"Lat:N16.3,Lon:E80.4","error":null},
            "position":{"latitude":16.3,"longitude":80.4,"speed_kmh":0,"course_deg":0,"fixed_at":null,"gps_fixed":false}}"""
        val result = json.decodeFromString(LocateResult.serializer(), body)
        assertFalse(result.waiting)
        assertEquals(16.3, result.position?.latitude)
        assertEquals(0, result.position?.courseDeg)
        assertNull(result.position?.fixedAt)
        assertEquals(false, result.position?.gpsFixed)
    }

    @Test
    fun nothingSentAndWaiting() {
        val none = json.decodeFromString(LocateResult.serializer(), """{"device_id":"dev1","command":null,"position":null}""")
        assertNull(none.command)
        assertFalse(none.waiting)
        val sent = json.decodeFromString(LocateResult.serializer(), """{"device_id":"dev1","command":{"id":7,"action":"locate",
            "command":"WHERE#","status":"sent","requested_at":"2026-12-13T05:28:00Z"},"position":null}""")
        assertTrue(sent.waiting)
    }
}
