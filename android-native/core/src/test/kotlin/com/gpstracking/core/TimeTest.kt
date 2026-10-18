package com.gpstracking.core

import java.time.Instant
import java.time.LocalDate
import kotlin.test.Test
import kotlin.test.assertEquals

class TimeTest {
    @Test
    fun parsesEveryTimestampShapeTheApiSends() {
        val t = Instant.parse("2026-10-11T05:00:00Z")
        assertEquals(t, parseTime("2026-10-11T05:00:00Z"))
        assertEquals(t.plusMillis(123), parseTime("2026-10-11T05:00:00.123Z"))
        assertEquals(t.plusNanos(123_456_000), parseTime("2026-10-11T05:00:00.123456+00:00"))
        assertEquals(t, parseTime("2026-10-11T10:30:00+05:30"))
        assertEquals(t, parseTime("2026-10-11T05:00:00"))
        assertEquals(null, parseTime("not a time"))
        assertEquals(null, parseTime(null))
    }

    @Test
    fun fixTimePrefersTheDeviceClockUnlessItIsPlainlyWrong() {
        val received = "2026-10-11T05:00:00Z"
        val good = Fix(1, "d", 1.0, 1.0, fixedAt = "2026-10-11T04:59:30Z", receivedAt = received)
        val reset = good.copy(fixedAt = "2000-01-01T00:00:00Z")
        val future = good.copy(fixedAt = "2026-10-11T06:00:00Z")
        assertEquals(Instant.parse("2026-10-11T04:59:30Z"), good.time())
        assertEquals(Instant.parse(received), reset.time())
        assertEquals(Instant.parse(received), future.time())
    }

    @Test
    fun parsesTimestampsWithoutAZoneAsUtc() {
        assertEquals(Instant.parse("2026-10-11T05:00:00Z"), parseTime("2026-10-11T05:00:00"))
        assertEquals(Instant.parse("2026-10-11T05:00:00Z"), parseTime("2026-10-11T10:30:00+05:30"))
    }

    @Test
    fun aDayIsIstMidnightToMidnightAndTodayEndsNow() {
        val now = Instant.parse("2026-10-18T06:00:00Z")
        val past = dayWindow(LocalDate.of(2026, 10, 11), now)
        assertEquals(Instant.parse("2026-10-10T18:30:00Z"), past.since)
        assertEquals(Instant.parse("2026-10-11T18:30:00Z"), past.until)
        assertEquals(now, dayWindow(LocalDate.of(2026, 10, 18), now).until)
        assertEquals(LocalDate.of(2026, 10, 18), todayIst(now))
    }

    @Test
    fun durationsAndRelativeTimes() {
        assertEquals("1d 4h 5m", formatDurationMin(1685.0))
        assertEquals("0m", formatDurationMin(0.2))
        val now = Instant.parse("2026-10-18T06:00:00Z")
        assertEquals("5m ago", relativeTime(now.minusSeconds(300), now))
        assertEquals("6d ago", relativeTime(now.minusSeconds(6 * 86_400 + 60), now))
    }
}
