package com.gpstracking.core

import java.time.Duration
import java.time.Instant

/** How fresh a vehicle's last report is -- the web app's thresholds. */
enum class DeviceStatus(val label: String) {
    LIVE("Online"),
    IDLE("Recently seen"),
    STALE("Not seen today"),
    OFFLINE("Offline"),
}

fun statusOf(lastSeen: String?, now: Instant = Instant.now()): DeviceStatus {
    val seen = parseTime(lastSeen) ?: return DeviceStatus.OFFLINE
    val minutes = Duration.between(seen, now).toMinutes()
    return when {
        minutes <= 5 -> DeviceStatus.LIVE
        minutes <= 60 -> DeviceStatus.IDLE
        minutes <= 24 * 60 -> DeviceStatus.STALE
        else -> DeviceStatus.OFFLINE
    }
}

/** A vehicle still reporting but stopped this many minutes is "Halted" (its live badge). */
const val HALTED_THRESHOLD_MIN = 10

/** On a day's history a stop of this many minutes or more is a halt: marked on the map, counted and listed. */
const val HISTORY_HALT_MIN = 1
