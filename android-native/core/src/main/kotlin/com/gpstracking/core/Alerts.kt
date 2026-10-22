package com.gpstracking.core

import java.time.Duration
import java.time.Instant

/** What kind of alert, for settings and filtering. */
enum class AlertKind { MOTION, IGNITION, OVERSPEED, HARSH, GEOFENCE }

/** Something worth an alert. */
sealed class VehicleEvent {
    abstract val deviceId: String
    abstract val at: Instant
    abstract val kind: AlertKind

    data class Motion(override val deviceId: String, val moving: Boolean, val speedKmh: Int?, override val at: Instant) : VehicleEvent() {
        override val kind get() = AlertKind.MOTION
    }

    data class Ignition(override val deviceId: String, val on: Boolean, override val at: Instant) : VehicleEvent() {
        override val kind get() = AlertKind.IGNITION
    }

    /** Went over the speed limit (announced once per crossing, not per fix). */
    data class Overspeed(override val deviceId: String, val speedKmh: Int, val limitKmh: Int, override val at: Instant) : VehicleEvent() {
        override val kind get() = AlertKind.OVERSPEED
    }

    /** Speed changed by HARSH_DELTA_KMH or more within HARSH_WINDOW -- a sudden stop or start. */
    data class Harsh(override val deviceId: String, val braking: Boolean, val fromKmh: Int, val toKmh: Int, override val at: Instant) : VehicleEvent() {
        override val kind get() = AlertKind.HARSH
    }

    /** Crossed a geofence's edge -- found by the server, so it is a row of the geofence report. */
    data class Geofence(
        override val deviceId: String,
        val entered: Boolean,
        val geofenceId: Long,
        val geofenceName: String,
        override val at: Instant,
    ) : VehicleEvent() {
        override val kind get() = AlertKind.GEOFENCE
    }
}

/** How long at 0 km/h before a moving vehicle counts as stopped (and is announced). */
val STOP_CONFIRM: Duration = Duration.ofMinutes(3)

/** The driving report's own thresholds (api/reports.py), so alerts and the score agree. */
const val HARSH_DELTA_KMH = 40
val HARSH_WINDOW: Duration = Duration.ofSeconds(15)

/**
 * Turns successive looks at the fleet into alerts:
 *
 * - Motion: the latest fix crossing 0 km/h <-> moving. A vehicle seen for
 *   the first time is only remembered, never announced. "Stopped" waits for
 *   [stopConfirm] at 0 km/h -- a traffic light or a jam is not a stop -- and
 *   is confirmed by a later fix or by [dueStops]; moving again before then
 *   cancels it, and no "started" follows a stop never announced. One vehicle
 *   is announced at most once per [quiet].
 * - Ignition: a known on/off value switching. Unknown -> known is not a switch.
 * - Overspeed: crossing above [speedLimitKmh] (with a GPS lock), at most once
 *   per [overspeedQuiet] per vehicle.
 * - Harsh braking / acceleration: speed changing by HARSH_DELTA_KMH or more
 *   between two fixes at most HARSH_WINDOW apart (by fix time).
 *
 * Not thread-safe; call from one coroutine.
 */
class EventDetector(
    private val quiet: Duration = Duration.ofSeconds(60),
    private val overspeedQuiet: Duration = Duration.ofMinutes(5),
    private val stopConfirm: Duration = STOP_CONFIRM,
) {
    /** Changed from Settings at any time; the next fix uses the new value. */
    @Volatile var speedLimitKmh: Int = 80

    private val moving = mutableMapOf<String, Boolean>()
    // Since when a vehicle known to be moving has read 0 km/h, not yet announced.
    private val stoppedSince = mutableMapOf<String, Fix>()
    private val lastAnnounced = mutableMapOf<String, Instant>()
    private val ignition = mutableMapOf<String, Boolean>()
    private val lastFix = mutableMapOf<String, Fix>()
    private val lastOverspeed = mutableMapOf<String, Instant>()

    /** A new latest fix for a vehicle: every alert it causes (usually none). */
    fun onFixAll(fix: Fix, now: Instant = Instant.now()): List<VehicleEvent> {
        val previous = lastFix[fix.deviceId]
        if (previous != null && fix.time().isBefore(previous.time())) return emptyList() // a late, buffered fix
        lastFix[fix.deviceId] = fix
        return listOfNotNull(motion(fix, now), overspeed(fix, previous, now), harsh(fix, previous))
    }

    /** The start/stop alert for this fix only -- kept for callers that want just that. */
    fun onFix(fix: Fix, now: Instant = Instant.now()): VehicleEvent? =
        onFixAll(fix, now).firstOrNull { it is VehicleEvent.Motion }

    private fun motion(fix: Fix, now: Instant): VehicleEvent? {
        val id = fix.deviceId
        val isMoving = (fix.speedKmh ?: 0) > 0
        val was = moving[id]
        if (was == null) {
            moving[id] = isMoving // first look: remembered only
            return null
        }
        if (isMoving) {
            stoppedSince.remove(id) // a pause, not a stop
            if (was) return null
            moving[id] = true
            return announce(VehicleEvent.Motion(id, true, fix.speedKmh, fix.time()), now)
        }
        if (!was) return null
        val since = stoppedSince.getOrPut(id) { fix }
        if (Duration.between(since.time(), fix.time()) < stopConfirm) return null
        return confirmStop(id, now)
    }

    /**
     * Stops that have now lasted [stopConfirm] with no newer fix to say so --
     * a parked tracker may go quiet. Call every half minute or so.
     */
    fun dueStops(now: Instant = Instant.now()): List<VehicleEvent> =
        stoppedSince.filterValues { Duration.between(it.time(), now) >= stopConfirm }.keys.toList()
            .mapNotNull { confirmStop(it, now) }

    private fun confirmStop(id: String, now: Instant): VehicleEvent? {
        val since = stoppedSince.remove(id) ?: return null
        moving[id] = false
        return announce(VehicleEvent.Motion(id, false, 0, since.time()), now)
    }

    private fun announce(event: VehicleEvent.Motion, now: Instant): VehicleEvent? {
        val last = lastAnnounced[event.deviceId]
        if (last != null && Duration.between(last, now) < quiet) return null
        lastAnnounced[event.deviceId] = now
        return event
    }

    private fun overspeed(fix: Fix, previous: Fix?, now: Instant): VehicleEvent? {
        val speed = fix.speedKmh ?: return null
        val limit = speedLimitKmh
        if (previous == null || !fix.hasGpsLock() || speed <= limit || speed > MAX_PLAUSIBLE_SPEED_KMH) return null
        if ((previous.speedKmh ?: 0) > limit) return null // still over: one alert per crossing
        val last = lastOverspeed[fix.deviceId]
        if (last != null && Duration.between(last, now) < overspeedQuiet) return null
        lastOverspeed[fix.deviceId] = now
        return VehicleEvent.Overspeed(fix.deviceId, speed, limit, fix.time())
    }

    private fun harsh(fix: Fix, previous: Fix?): VehicleEvent? {
        if (previous == null || !fix.hasGpsLock() || !previous.hasGpsLock()) return null
        val from = previous.speedKmh ?: return null
        val to = fix.speedKmh ?: return null
        if (from > MAX_PLAUSIBLE_SPEED_KMH || to > MAX_PLAUSIBLE_SPEED_KMH) return null
        val gap = Duration.between(previous.time(), fix.time())
        if (gap.isNegative || gap.isZero || gap > HARSH_WINDOW) return null
        if (kotlin.math.abs(to - from) < HARSH_DELTA_KMH) return null
        return VehicleEvent.Harsh(fix.deviceId, braking = to < from, fromKmh = from, toKmh = to, at = fix.time())
    }

    /** A fresh device list: ignition switches since the last one. */
    fun onDevices(devices: List<Device>): List<VehicleEvent> {
        val events = mutableListOf<VehicleEvent>()
        for (device in devices) {
            val now = device.ignition ?: continue
            val before = ignition.put(device.deviceId, now)
            if (before != null && before != now) {
                events += VehicleEvent.Ignition(device.deviceId, now, parseTime(device.ignitionChangedAt) ?: Instant.now())
            }
        }
        return events
    }

    fun reset() {
        moving.clear()
        stoppedSince.clear()
        lastAnnounced.clear()
        ignition.clear()
        lastFix.clear()
        lastOverspeed.clear()
    }
}

/** Catching up after a gap announces at most this many crossings, the newest. */
const val MAX_GEOFENCE_CATCH_UP = 3

/**
 * The server finds a crossing as it stores the position, so a look for new
 * ones follows a live fix -- at most one per GEOFENCE_GAP_MS however many
 * vehicles move -- and GEOFENCE_POLL_MS is the back-up, should the live
 * socket be down or miss one.
 */
const val GEOFENCE_GAP_MS = 15_000L
const val GEOFENCE_POLL_MS = 60_000L

/**
 * Geofence alerts. The server records every crossing as it stores the
 * position (the check_geofences trigger, the same rows as the geofence
 * report), so this only asks for the crossings newer than the last one it
 * has seen -- [cursor], an event id, null before the first look:
 *
 * - The first look only notes the newest crossing: history is not news.
 * - Only crossings their geofence is set to alert for count (`alerted`).
 * - After a gap -- the phone off, the service stopped -- at most
 *   [MAX_GEOFENCE_CATCH_UP] are announced, the newest: a vehicle in and out
 *   of a fence all night is not a wall of alarms.
 *
 * Not thread-safe; call from one coroutine.
 */
class GeofenceAlerts(
    var cursor: Long? = null,
    private val fetch: suspend (afterId: Long?, limit: Int) -> List<GeofenceEvent>,
) {
    /** The crossings since the last look worth an alert, oldest first. */
    suspend fun check(): List<VehicleEvent.Geofence> {
        val after = cursor
        if (after == null) {
            cursor = fetch(null, 1).maxOfOrNull { it.id } ?: 0
            return emptyList()
        }
        val fresh = fetch(after, PAGE).filter { it.id > after } // newest first, as the API lists them
        if (fresh.isEmpty()) return emptyList()
        cursor = fresh.maxOf { it.id }
        return fresh.filter { it.alerted }.take(MAX_GEOFENCE_CATCH_UP).reversed().mapNotNull { it.toAlert() }
    }

    private fun GeofenceEvent.toAlert(): VehicleEvent.Geofence? {
        val at = parseTime(occurredAt) ?: return null
        return VehicleEvent.Geofence(deviceId, entered = kind == "enter", geofenceId, geofenceName, at)
    }

    private companion object {
        const val PAGE = 50
    }
}
