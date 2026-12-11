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

/** A stop this long or longer is a halt, everywhere: the API's HALT_THRESHOLD (api/reports.py). */
const val TIMELINE_HALT_MIN = 10.0

/** A single stationary fix counts as a stop once seen standing this long (a halt needs [TIMELINE_HALT_MIN]). */
const val HISTORY_HALT_MIN = 1

/**
 * A tracker that needs a look: battery very low or lower (level 2 or less), or mobile signal very weak or none
 * (level 1 or less) in a heartbeat from the last day -- older values may long since have changed.
 */
fun Device.needsAttention(now: Instant = Instant.now()): Boolean {
    val at = parseTime(signalAt) ?: return false
    if (Duration.between(at, now).toHours() >= 24) return false
    return (batteryBars ?: 6) <= 2 || (gsmLevel ?: 4) <= 1
}

/**
 * How a vehicle battery's voltage reads: over 13.3 V the alternator is charging it (engine on); 12.3-13.3 V a
 * healthy battery at rest; 11.8-12.3 V low; under that weak. A 24 V truck battery reads double, so anything over
 * 18 V is judged at half. Keep in step with batteryVoltsState in the web app's core/format.ts.
 */
fun batteryVoltsState(volts: Double): String {
    val v = if (volts > 18) volts / 2 else volts
    return when {
        v >= 13.3 -> "charging"
        v >= 12.3 -> "good"
        v >= 11.8 -> "low"
        else -> "weak"
    }
}

/**
 * The battery as 0-6 steps for icons and warnings: from the vehicle battery's voltage when the tracker reports it
 * (PT06 / PT06 Lite), else the heartbeat's level. Null when neither is known.
 */
val Device.batteryBars: Int?
    get() = powerVolts?.let {
        when (batteryVoltsState(it)) {
            "charging" -> 6
            "good" -> 5
            "low" -> 3
            else -> 1
        }
    } ?: batteryLevel

/**
 * Whether the tracker's signal and battery reading is recent enough to show as current: a heartbeat in the last hour.
 * A vehicle that has been offline for days still has its last reading stored, and showing it as if live would mislead.
 */
fun Device.signalIsFresh(now: Instant = Instant.now(), maxMinutes: Long = 60): Boolean {
    val at = parseTime(signalAt) ?: return false
    return Duration.between(at, now).toMinutes() < maxMinutes
}
