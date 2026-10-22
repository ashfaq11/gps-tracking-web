package com.gpstracking.core

import kotlinx.coroutines.runBlocking
import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNull

class StopsAndAlertsTest {
    @Test
    fun findsEachStopWithItsLength() {
        val fixes = listOf(
            fix(1, 0, speed = 30),
            fix(2, 60, speed = 0), fix(3, 960, speed = 0), // 15 min halt
            fix(4, 1000, speed = 20),
            fix(5, 1100, speed = 0), // single stationary fix mid-day: not a stop
            fix(6, 1200, speed = 10),
        )
        val stops = findStops(fixes, now = Instant.parse("2026-10-12T00:00:00Z"))
        assertEquals(1, stops.size)
        assertEquals(15.0, stops[0].minutes, 0.01)
        assertEquals(true, stops[0].isHalt)
        assertEquals(15.0, haltedMinutesAt(fixes, 2)!!, 0.01)
        assertNull(haltedMinutesAt(fixes, 0))
    }

    @Test
    fun noStopIsMeasuredOutsideTheDayShown() {
        val since = Instant.parse("2026-10-11T00:00:00Z")
        val until = Instant.parse("2026-10-12T00:00:00Z")
        val now = Instant.parse("2026-10-29T12:00:00Z") // 18 days on
        // A past day's last stop: it counts to the end of that day, not to now.
        val parked = listOf(fix(1, 0, speed = 30), fix(2, 82_800, speed = 0), fix(3, 84_000, speed = 0))
        assertEquals(60.0, findStops(parked, now = now, since = since, until = until).single().minutes, 0.01)
        // Parked without a GPS lock: the tracker stamps the last lock's time,
        // 18 days back -- the halt still starts no earlier than the day.
        val stale = fix(4, 3_600, speed = 0).copy(fixedAt = "2026-09-23T00:00:00Z", receivedAt = "2026-10-11T01:00:00Z")
        val run = listOf(stale, fix(5, 7_200, speed = 0), fix(6, 7_300, speed = 20))
        val stop = findStops(run, now = now, since = since, until = until).single()
        assertEquals(true, stop.minutes <= 24 * 60, "halted ${stop.minutes} min")
        assertEquals(true, haltedMinutesAt(run, 1, since)!! <= 24 * 60)
    }

    @Test
    fun announcesMotionOnlyOnACrossingAndNotTwiceWithinAMinute() {
        val detector = EventDetector()
        val t = Instant.parse("2026-10-11T00:00:00Z")
        assertNull(detector.onFix(fix(1, 0, speed = 0), t)) // first look: remembered only
        assertIs<VehicleEvent.Motion>(detector.onFix(fix(2, 10, speed = 25), t.plusSeconds(10))) // parked -> moving
        // Stopped for 3 minutes: announced once confirmed, not before.
        assertNull(detector.onFix(fix(3, 30, speed = 0), t.plusSeconds(30)))
        assertNull(detector.onFix(fix(4, 120, speed = 0), t.plusSeconds(120)))
        val stopped = assertIs<VehicleEvent.Motion>(detector.onFix(fix(5, 220, speed = 0), t.plusSeconds(220)))
        assertEquals(false, stopped.moving)
        assertNull(detector.onFix(fix(6, 240, speed = 25), t.plusSeconds(240))) // within the quiet minute
        assertNull(detector.onFix(fix(7, 300, speed = 0), t.plusSeconds(300)))
        assertIs<VehicleEvent.Motion>(detector.onFix(fix(8, 500, speed = 0), t.plusSeconds(500)))
        // Moving again later is a fresh crossing, and announced.
        assertIs<VehicleEvent.Motion>(detector.onFix(fix(9, 700, speed = 25), t.plusSeconds(700)))
    }

    @Test
    fun aShortPauseWhileRunningIsNotAStop() {
        val detector = EventDetector()
        val t = Instant.parse("2026-10-11T00:00:00Z")
        detector.onFix(fix(1, 0, speed = 40), t)
        assertNull(detector.onFix(fix(2, 30, speed = 0), t.plusSeconds(30))) // a traffic light
        assertNull(detector.onFix(fix(3, 120, speed = 0), t.plusSeconds(120)))
        assertNull(detector.onFix(fix(4, 150, speed = 30), t.plusSeconds(150))) // off again
        assertEquals(0, detector.dueStops(t.plusSeconds(600)).size)
    }

    @Test
    fun aStopWithNoFurtherFixIsConfirmedByTime() {
        val detector = EventDetector()
        val t = Instant.parse("2026-10-11T00:00:00Z")
        detector.onFix(fix(1, 0, speed = 40), t)
        assertNull(detector.onFix(fix(2, 30, speed = 0), t.plusSeconds(30))) // then the tracker goes quiet
        assertEquals(0, detector.dueStops(t.plusSeconds(120)).size)
        val due = detector.dueStops(t.plusSeconds(230))
        assertEquals(false, (due.single() as VehicleEvent.Motion).moving)
        assertEquals(0, detector.dueStops(t.plusSeconds(400)).size) // once
    }

    @Test
    fun announcesIgnitionSwitchesButNotUnknownToKnown() {
        val detector = EventDetector()
        val off = Device("dev-a", ignition = false)
        assertEquals(0, detector.onDevices(listOf(Device("dev-a", ignition = null))).size)
        assertEquals(0, detector.onDevices(listOf(off)).size)
        val events = detector.onDevices(listOf(off.copy(ignition = true)))
        assertEquals(1, events.size)
        assertEquals(true, (events[0] as VehicleEvent.Ignition).on)
    }
}

class DrivingAlertsTest {
    private val t0 = Instant.parse("2026-10-11T00:00:00Z")

    @Test
    fun overspeedIsAnnouncedOncePerCrossing() {
        val detector = EventDetector().apply { speedLimitKmh = 80 }
        assertEquals(0, detector.onFixAll(fix(1, 0, speed = 70), t0).size)
        val over = detector.onFixAll(fix(2, 30, 30.0 * 25, speed = 95), t0.plusSeconds(30))
        assertEquals(1, over.filterIsInstance<VehicleEvent.Overspeed>().size)
        // Still over the limit: no second alert.
        assertEquals(0, detector.onFixAll(fix(3, 60, 1500.0, speed = 100), t0.plusSeconds(60)).filterIsInstance<VehicleEvent.Overspeed>().size)
    }

    @Test
    fun aSpeedDropOf40WithinFifteenSecondsIsHarshBraking() {
        val detector = EventDetector()
        detector.onFixAll(fix(1, 0, speed = 60), t0)
        val events = detector.onFixAll(fix(2, 10, 100.0, speed = 10), t0.plusSeconds(10))
        val harsh = events.filterIsInstance<VehicleEvent.Harsh>().single()
        assertEquals(true, harsh.braking)
        // The same drop over a minute is ordinary slowing down.
        detector.onFixAll(fix(3, 20, 200.0, speed = 60), t0.plusSeconds(20))
        assertEquals(0, detector.onFixAll(fix(4, 80, 300.0, speed = 10), t0.plusSeconds(80)).filterIsInstance<VehicleEvent.Harsh>().size)
    }
}

class GeofenceAlertsTest {
    private fun crossing(id: Long, kind: String = "exit", alerted: Boolean = true) = GeofenceEvent(
        id = id,
        geofenceId = 7,
        geofenceName = "Depot",
        deviceId = "dev-a",
        kind = kind,
        latitude = 12.9,
        longitude = 77.6,
        occurredAt = Instant.parse("2026-10-11T00:00:00Z").plusSeconds(id * 60).toString(),
        alerted = alerted,
    )

    /** A server holding `events`, answering as the API does: newest first, after_id and limit applied. */
    private class Server(var events: List<GeofenceEvent>) {
        val asked = mutableListOf<Pair<Long?, Int>>()

        suspend fun fetch(afterId: Long?, limit: Int): List<GeofenceEvent> {
            asked += afterId to limit
            return events.filter { afterId == null || it.id > afterId }.sortedByDescending { it.id }.take(limit)
        }
    }

    @Test
    fun theFirstLookOnlyNotesTheNewestCrossing() = runBlocking {
        val server = Server(listOf(crossing(1), crossing(2)))
        val alerts = GeofenceAlerts(fetch = server::fetch)
        assertEquals(emptyList(), alerts.check())
        assertEquals(2L, alerts.cursor)
        assertEquals(listOf<Pair<Long?, Int>>(null to 1), server.asked)

        val empty = GeofenceAlerts(fetch = Server(emptyList())::fetch)
        empty.check()
        assertEquals(0L, empty.cursor)
    }

    @Test
    fun announcesNewCrossingsTheGeofenceAlertsForOldestFirst() = runBlocking {
        val server = Server(listOf(crossing(1)))
        val alerts = GeofenceAlerts(fetch = server::fetch)
        alerts.check()
        server.events += listOf(crossing(2, "exit"), crossing(3, "enter", alerted = false), crossing(4, "enter"))

        val announced = alerts.check()
        assertEquals(listOf(crossing(2), crossing(4, "enter")).map { Instant.parse(it.occurredAt) to (it.kind == "enter") }, announced.map { it.at to it.entered })
        assertEquals("Depot", announced[0].geofenceName)
        assertEquals(AlertKind.GEOFENCE, announced[0].kind)
        assertEquals(4L, alerts.cursor)
        assertEquals(1L, server.asked.last().first)
        // Nothing new: nothing announced, and the cursor stays.
        assertEquals(emptyList(), alerts.check())
        assertEquals(4L, alerts.cursor)
    }

    @Test
    fun catchingUpAfterAGapAnnouncesOnlyTheNewestFew() = runBlocking {
        val server = Server((1L..10L).map { crossing(it, if (it % 2 == 0L) "enter" else "exit") })
        val alerts = GeofenceAlerts(cursor = 0, fetch = server::fetch)
        val announced = alerts.check()
        assertEquals(MAX_GEOFENCE_CATCH_UP, announced.size)
        assertEquals((8L..10L).map { Instant.parse(crossing(it).occurredAt) }, announced.map { it.at })
        assertEquals(listOf(true, false, true), announced.map { it.entered })
        assertEquals(10L, alerts.cursor)
    }
}
