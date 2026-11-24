package com.gpstracking.core

import kotlinx.serialization.json.Json
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class PacketLogTest {
    private val json = Json { ignoreUnknownKeys = true }

    @Test
    fun aCaptureAnswerDecodesWithItsPackets() {
        val body = """{"capturing":true,"until":"2026-11-24T05:42:00Z","packets":[
            {"id":7,"direction":"in","at":"2026-11-24T05:12:03Z","name":"HEARTBEAT","serial":12,
             "summary":"ignition OFF","hex":"1305f0047f02","crc_ok":true,"extra":1},
            {"id":6,"direction":"out","at":"2026-11-24T05:12:03Z","name":"ACK","serial":null,
             "summary":"to 0x13","hex":"787805130001","crc_ok":false}]}"""
        val log = json.decodeFromString(PacketLog.serializer(), body)
        assertTrue(log.capturing)
        assertEquals("2026-11-24T05:42:00Z", log.until)
        assertEquals(listOf(7L, 6L), log.packets.map { it.id })
        assertEquals(12, log.packets[0].serial)
        assertNull(log.packets[1].serial)
        assertEquals(false, log.packets[1].crcOk)
    }

    @Test
    fun theStartAndStopAnswersCarryNoPackets() {
        val started = json.decodeFromString(PacketLog.serializer(), """{"capturing":true,"until":"2026-11-24T05:42:00Z"}""")
        assertTrue(started.capturing)
        assertTrue(started.packets.isEmpty())
        val stopped = json.decodeFromString(PacketLog.serializer(), """{"capturing":false,"until":null}""")
        assertEquals(false, stopped.capturing)
        assertNull(stopped.until)
    }
}
