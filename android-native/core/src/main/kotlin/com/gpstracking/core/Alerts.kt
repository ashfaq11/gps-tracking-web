package com.gpstracking.core

import java.time.Duration
import java.time.Instant

/** Something worth an alert, as the web app announces it. */
sealed class VehicleEvent {
    abstract val deviceId: String
    abstract val at: Instant

    data class Motion(override val deviceId: String, val moving: Boolean, val speedKmh: Int?, override val at: Instant) : VehicleEvent()
    data class Ignition(override val deviceId: String, val on: Boolean, override val at: Instant) : VehicleEvent()
}

/**
 * Turns successive looks at the fleet into alerts -- the web app's
 * TrackingStore rules:
 *
 * - Motion: a vehicle's latest fix crossing 0 km/h <-> moving. A vehicle
 *   seen for the first time is only remembered, never announced, and one
 *   vehicle is announced at most once per [quiet] (a speed reading dithers
 *   around zero in traffic).
 * - Ignition: a known on/off value switching. Unknown -> known is not a switch.
 *
 * Not thread-safe; call from one coroutine.
 */
class EventDetector(private val quiet: Duration = Duration.ofSeconds(60)) {
    private val moving = mutableMapOf<String, Boolean>()
    private val lastAnnounced = mutableMapOf<String, Instant>()
    private val ignition = mutableMapOf<String, Boolean>()

    /** A new latest fix for a vehicle (live socket or a refresh). */
    fun onFix(fix: Fix, now: Instant = Instant.now()): VehicleEvent? {
        val isMoving = (fix.speedKmh ?: 0) > 0
        val was = moving.put(fix.deviceId, isMoving) ?: return null
        if (was == isMoving) return null
        val last = lastAnnounced[fix.deviceId]
        if (last != null && Duration.between(last, now) < quiet) return null
        lastAnnounced[fix.deviceId] = now
        return VehicleEvent.Motion(fix.deviceId, isMoving, fix.speedKmh, fix.time())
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
        lastAnnounced.clear()
        ignition.clear()
    }
}
