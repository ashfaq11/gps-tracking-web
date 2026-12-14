package com.gpstracking.core

import kotlinx.coroutines.runBlocking
import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class StopsAndAlertsTest {
    @Test
    fun findsEachStopWithItsLength() {
        val fixes = listOf(
            fix(1, 0, speed = 30),
            fix(2, 60, speed = 0), fix(3, 960, speed = 0), // 15 min halt, until it was seen leaving at 1000
            fix(4, 1000, speed = 20),
            fix(5, 1100, speed = 0), // one stationary fix, seen standing until the next at 1200: 100 s
            fix(6, 1200, speed = 10),
        )
        // A minute after the last fix: not yet quiet long enough to count as parked.
        val stops = findStops(fixes, now = Instant.parse("2026-10-11T00:21:00Z"))
        assertEquals(2, stops.size)
        assertEquals(940.0 / 60, stops[0].minutes, 0.01)
        assertEquals(true, stops[0].isHalt)
        assertEquals(100.0 / 60, stops[1].minutes, 0.01)
        assertEquals(15.0, haltedMinutesAt(fixes, 2)!!, 0.01)
        assertNull(haltedMinutesAt(fixes, 0))
    }

    @Test
    fun aStopFromTheNightBeforeStartsAtMidnightAndOneRunningOnEndsAt1159() {
        // IST day of 12 Oct: 00:00 to 24:00 IST is 18:30Z on the 11th to 18:30Z on the 12th.
        val day = dayWindow(java.time.LocalDate.parse("2026-10-12"), now = Instant.parse("2026-10-20T00:00:00Z"))
        val midnight = day.since
        fun at(seconds: Long, speed: Int, id: Long, north: Double = 0.0) = fix(id, 0, metresNorth = north, speed = speed).copy(
            fixedAt = midnight.plusSeconds(seconds).toString(), receivedAt = midnight.plusSeconds(seconds).toString(),
        )
        // Parked overnight: the first fix of the day is 06:00 and stationary; it drives off at 07:00,
        // and the last stop of the day goes on past the last fix at 22:00.
        val fixes = listOf(
            at(6 * 3600, 0, 1), at(6 * 3600 + 600, 0, 2), at(7 * 3600, 30, 3, north = 150.0), at(7 * 3600 + 60, 30, 6, north = 5000.0),
            at(22 * 3600, 0, 4), at(22 * 3600 + 600, 0, 5),
        )
        val stops = findStops(fixes, now = Instant.parse("2026-10-20T00:00:00Z"), since = day.since, until = day.until)
        assertEquals(2, stops.size)
        val first = stops[0]
        assertEquals(midnight, first.from) // 12:00 am, not 06:00
        assertEquals(420.0, first.minutes, 0.01) // 12:00 am until it was seen driving off, 07:00
        assertEquals(false, first.atDayEnd)
        val last = stops[1]
        assertEquals(midnight.plusSeconds(22 * 3600), last.from)
        assertEquals(day.until, last.to) // runs to the end of the day
        assertEquals(true, last.atDayEnd)
        assertEquals(day.until.minusSeconds(1), last.shownEnd) // said as 11:59 pm
        // Mid-day stops are untouched, and without a day nothing is clipped.
        assertEquals(fixes[0].time(), findStops(fixes, now = Instant.parse("2026-10-20T00:00:00Z"))[0].from)
    }

    @Test
    fun noStopIsMeasuredOutsideTheDayShown() {
        val since = Instant.parse("2026-10-11T00:00:00Z")
        val until = Instant.parse("2026-10-12T00:00:00Z")
        val now = Instant.parse("2026-10-29T12:00:00Z") // 18 days on
        // A past day's last stop: it counts to the end of that day, not to now.
        val parked = listOf(fix(1, 0, metresNorth = 5000.0, speed = 30), fix(2, 82_800, speed = 0), fix(3, 84_000, speed = 0))
        assertEquals(60.0, findStops(parked, now = now, since = since, until = until).single().minutes, 0.01)
        // Parked without a GPS lock: the tracker stamps the last lock's time,
        // 18 days back -- the halt still starts no earlier than the day.
        val stale = fix(4, 3_600, speed = 0).copy(fixedAt = "2026-09-23T00:00:00Z", receivedAt = "2026-10-11T01:00:00Z")
        val run = listOf(stale, fix(5, 7_200, speed = 0), fix(6, 7_300, speed = 20))
        val stop = findStops(run, now = now, since = since, until = until).single()
        assertEquals(true, stop.minutes <= 24 * 60, "halted ${stop.minutes} min")
        assertEquals(true, haltedMinutesAt(run, 1, since)!! <= 24 * 60)
    }
}

class SparseReporterStopTest {
    // A minute after the last fix below: not yet quiet long enough to count as parked.
    private val now = Instant.parse("2026-10-11T00:12:00Z")

    @Test
    fun aParkedTrackerThatReportsOnceIsStillAStop() {
        // Drives, sends one stationary fix as the engine goes off, silence, then drives off ten minutes later.
        val fixes = listOf(fix(1, 0, speed = 30), fix(2, 60, speed = 0), fix(3, 660, speed = 25))
        val stop = findStops(fixes, now = now).single()
        assertEquals(10.0, stop.minutes, 0.01)
        assertEquals(true, stop.isHalt)
    }

    @Test
    fun aBriefPauseIsNotAStop() {
        val fixes = listOf(fix(1, 0, speed = 30), fix(2, 10, speed = 0), fix(3, 20, metresNorth = 150.0, speed = 25))
        assertEquals(0, findStops(fixes, now = Instant.parse("2026-10-11T00:01:00Z")).size)
    }

    @Test
    fun aStationaryFixFollowedByAFarFixIsNotMeasuredAcrossTheGap() {
        // Stationary, then seen 5 km away ten minutes later: it moved in between, so nothing says how long it stood.
        val fixes = listOf(fix(1, 0, speed = 30), fix(2, 60, speed = 0), fix(3, 660, metresNorth = 5000.0, speed = 25))
        assertEquals(0, findStops(fixes, now = now).size)
    }
}

class GapStopTest {
    @Test
    fun aTrackerSilentOnArrivalIsParkedForTheWholeGap() {
        // 28212: arrives at 11 km/h, silent 3 hours, then two stationary fixes and it drives off.
        val back = 60L + 3 * 3600
        val fixes = listOf(
            fix(1, 0, metresNorth = 0.0), fix(2, 60, metresNorth = 500.0, speed = 11),
            fix(3, back, metresNorth = 500.0, speed = 0), fix(4, back + 20, metresNorth = 500.0, speed = 1),
            fix(5, back + 50, metresNorth = 1200.0),
        )
        val stop = findStops(fixes, now = Instant.parse("2026-10-11T03:03:00Z")).single()
        assertEquals(listOf(2L, 3L, 4L), stop.fixes.map { it.id })
        assertEquals(180.0 + 20.0 / 60, stop.minutes, 0.01)
    }

    @Test
    fun aFrozenLastPositionStillMakesTheGapAStop() {
        // 28212 today: last fix 12:02 at a frozen position, silent 3 h 22 min, first fix after 650 m on.
        val fixes = listOf(fix(1, 0, metresNorth = 0.0), fix(2, 60, metresNorth = 500.0, speed = 17),
            fix(3, 60 + 202 * 60, metresNorth = 1150.0, speed = 7), fix(4, 60 + 202 * 60 + 5, metresNorth = 1173.0, speed = 21))
        val stop = findStops(fixes, now = Instant.parse("2026-10-11T03:25:00Z")).single()
        assertEquals(listOf(2L, 3L), stop.fixes.map { it.id })
        assertEquals(3L, stop.midpoint.id)
        assertEquals(202.0, stop.minutes, 0.01)
    }

    @Test
    fun aGapThatEndsFarAwayIsNotAStop() {
        val fixes = listOf(fix(1, 0), fix(2, 60, metresNorth = 500.0), fix(3, 1260, metresNorth = 5000.0), fix(4, 1320, metresNorth = 5500.0))
        assertEquals(0, findStops(fixes, now = Instant.parse("2026-10-11T00:23:00Z")).size)
    }

    @Test
    fun drivingWithARepeatedPositionIsNotAStop() {
        // 28212 repeats one position for a couple of minutes while driving at 50 km/h.
        val fixes = listOf(
            fix(1, 0, speed = 48), fix(2, 20, speed = 50), fix(3, 40, speed = 46),
            fix(4, 80, speed = 49), fix(5, 120, speed = 45), fix(6, 140, metresNorth = 1600.0, speed = 52),
        )
        assertEquals(0, findStops(fixes, now = Instant.parse("2026-10-11T00:03:00Z")).size)
    }

    @Test
    fun aTrackerQuietTenMinutesIsParkedAtItsLastSpot() {
        val fixes = listOf(fix(1, 0, metresNorth = 0.0), fix(2, 60, metresNorth = 500.0, speed = 25))
        assertEquals(0, findStops(fixes, now = Instant.parse("2026-10-11T00:10:00Z")).size) // 9 min quiet
        val stop = findStops(fixes, now = Instant.parse("2026-10-11T00:31:00Z")).single() // 30 min quiet
        assertEquals(2L, stop.fixes.single().id)
        assertEquals(30.0, stop.minutes, 0.01)
    }
}

class AlertFeedTest {
    private fun alert(id: Long, kind: String = "stopped") = ServerAlert(
        id = id,
        deviceId = "dev-a",
        kind = kind,
        occurredAt = Instant.parse("2026-10-11T00:00:00Z").plusSeconds(id * 60).toString(),
        speedKmh = 18,
        fromKmh = 96,
        limitKmh = 80,
        geofenceId = 7,
        geofenceName = "Depot",
    )

    /** A server holding `alerts`, answering as the API does: newest first, after_id and limit applied. */
    private class Server(var alerts: List<ServerAlert>) {
        val asked = mutableListOf<Pair<Long?, Int>>()

        suspend fun fetch(afterId: Long?, limit: Int): List<ServerAlert> {
            asked += afterId to limit
            return alerts.filter { afterId == null || it.id > afterId }.sortedByDescending { it.id }.take(limit)
        }
    }

    @Test
    fun theFirstLookOnlyNotesTheNewestAlert() = runBlocking {
        val server = Server(listOf(alert(1), alert(2)))
        val feed = AlertFeed(fetch = server::fetch)
        assertEquals(emptyList(), feed.check())
        assertEquals(2L, feed.cursor)
        assertEquals(listOf<Pair<Long?, Int>>(null to 1), server.asked)

        val empty = AlertFeed(fetch = Server(emptyList())::fetch)
        empty.check()
        assertEquals(0L, empty.cursor)
    }

    @Test
    fun announcesNewAlertsOldestFirstAndOnlyOnce() = runBlocking {
        val server = Server(listOf(alert(1)))
        val feed = AlertFeed(fetch = server::fetch)
        feed.check()
        server.alerts += listOf(alert(2), alert(3, "overspeed"))

        assertEquals(listOf(2L, 3L), feed.check().map { it.id })
        assertEquals(3L, feed.cursor)
        assertEquals(1L, server.asked.last().first)
        // Nothing new: nothing announced, and the cursor stays.
        assertEquals(emptyList(), feed.check())
        assertEquals(3L, feed.cursor)
    }

    @Test
    fun catchingUpAfterAGapAnnouncesOnlyTheNewestFew() = runBlocking {
        val server = Server((1L..10L).map { alert(it) })
        val feed = AlertFeed(cursor = 0, fetch = server::fetch)
        val announced = feed.check()
        assertEquals(MAX_ALERT_CATCH_UP, announced.size)
        assertEquals(listOf(8L, 9L, 10L), announced.map { it.id })
        assertEquals(10L, feed.cursor)
    }

    @Test
    fun everyServerKindBecomesTheEventTheNotifierWords() {
        assertEquals(VehicleEvent.Motion("dev-a", true, 18, Instant.parse("2026-10-11T00:01:00Z")), alert(1, "moving").toEvent())
        assertEquals(false, (alert(1, "stopped").toEvent() as VehicleEvent.Motion).moving)
        assertEquals(true, (alert(1, "ignition_on").toEvent() as VehicleEvent.Ignition).on)
        assertEquals(false, (alert(1, "ignition_off").toEvent() as VehicleEvent.Ignition).on)
        val over = alert(1, "overspeed").toEvent() as VehicleEvent.Overspeed
        assertEquals(18 to 80, over.speedKmh to over.limitKmh)
        val harsh = alert(1, "harsh_braking").toEvent() as VehicleEvent.Harsh
        assertEquals(Triple(true, 96, 18), Triple(harsh.braking, harsh.fromKmh, harsh.toKmh))
        assertEquals(false, (alert(1, "harsh_acceleration").toEvent() as VehicleEvent.Harsh).braking)
        val fence = alert(1, "geofence_exit").toEvent() as VehicleEvent.Geofence
        assertEquals(Triple(false, 7L, "Depot"), Triple(fence.entered, fence.geofenceId, fence.geofenceName))
        assertEquals(true, (alert(1, "sim_expiring").toEvent() as VehicleEvent.Renewal).sim)
        assertEquals(AlertKind.POWER, alert(1, "subscription_expiring").toEvent()?.kind)
        assertNull(alert(1, "something_new").toEvent())
    }

    @Test
    fun eachServerKindBelongsToOneSwitch() {
        val all = AlertKind.entries.flatMap { it.serverKinds }
        assertEquals(17, all.size)
        assertEquals(all.size, all.toSet().size)
        assertEquals(AlertKind.HARSH, AlertKind.of("harsh_acceleration"))
        assertNull(AlertKind.of("something_new"))
    }

    @Test
    fun anOngoingHaltRunsOnToNow() {
        // Arrived at 00:05, still parked: found at 00:21, it must not stay frozen there.
        val fixes = listOf(fix(1, 0, 0.0), fix(2, 300, 100.0, speed = 0), fix(3, 900, 100.0, speed = 0))
        val stop = findStops(fixes, now = Instant.parse("2026-10-11T00:21:00Z")).single()
        kotlin.test.assertTrue(stop.ongoing)
        val later = stop.upTo(Instant.parse("2026-10-11T18:00:00Z"))
        assertEquals(Instant.parse("2026-10-11T18:00:00Z"), later.to)
        assertEquals(1075.0, later.minutes)
    }

    @Test
    fun aHaltTheVehicleLeftIsNotOngoing() {
        val fixes = listOf(fix(1, 0, 0.0), fix(2, 300, 100.0, speed = 0), fix(3, 900, 100.0, speed = 0), fix(4, 960, 300.0))
        val stop = findStops(fixes, now = Instant.parse("2026-10-11T00:21:00Z")).single()
        kotlin.test.assertFalse(stop.ongoing)
        assertEquals(stop, stop.upTo(Instant.parse("2026-10-11T18:00:00Z")))
    }
}
