package com.gpstracking.core

import java.time.Instant

/** What kind of alert, for settings and filtering -- several server kinds go under each. */
enum class AlertKind(val serverKinds: List<String>) {
    MOTION(listOf("moving", "stopped")),
    IGNITION(listOf("ignition_on", "ignition_off", "idle")),
    OVERSPEED(listOf("overspeed")),
    HARSH(listOf("harsh_braking", "harsh_acceleration")),
    GEOFENCE(listOf("geofence_enter", "geofence_exit")),
    POWER(listOf("power_cut", "sos", "tamper", "low_battery", "anti_theft", "subscription_expiring", "sim_expiring")),
    ;

    companion object {
        /** The switch a server alert kind belongs to. */
        fun of(serverKind: String): AlertKind? = entries.firstOrNull { serverKind in it.serverKinds }
    }
}

/** Something worth an alert. */
sealed class VehicleEvent {
    abstract val deviceId: String
    abstract val at: Instant
    abstract val kind: AlertKind

    /** Where it happened, when the server's alert row says (set by [toEvent]); kept out of the data classes' equality. */
    var latitude: Double? = null
    var longitude: Double? = null

    data class Motion(override val deviceId: String, val moving: Boolean, val speedKmh: Int?, override val at: Instant) : VehicleEvent() {
        override val kind get() = AlertKind.MOTION
    }

    data class Ignition(override val deviceId: String, val on: Boolean, override val at: Instant) : VehicleEvent() {
        override val kind get() = AlertKind.IGNITION
    }

    /** Engine on for 10 minutes without moving -- found by the server's clock. */
    data class Idle(override val deviceId: String, override val at: Instant) : VehicleEvent() {
        override val kind get() = AlertKind.IGNITION
    }

    /** Went over the vehicle's speed limit (announced once per crossing, not per fix). */
    data class Overspeed(override val deviceId: String, val speedKmh: Int, val limitKmh: Int, override val at: Instant) : VehicleEvent() {
        override val kind get() = AlertKind.OVERSPEED
    }

    /** Speed changed by 50 km/h or more within 10 s -- a sudden stop or start. */
    data class Harsh(override val deviceId: String, val braking: Boolean, val fromKmh: Int, val toKmh: Int, override val at: Instant) : VehicleEvent() {
        override val kind get() = AlertKind.HARSH
    }

    /** Crossed a geofence's edge -- found by the server, so it is a row of the geofence report. */
    /**
     * An alarm from the tracker itself: "power_cut" (its power was disconnected --
     * often the first step of a theft), "sos" (its SOS button) or "tamper" (the
     * parked vehicle was shaken or moved).
     */
    data class TrackerAlarm(override val deviceId: String, val alarm: String, override val at: Instant) : VehicleEvent() {
        override val kind get() = AlertKind.POWER
    }

    /** A subscription ([sim] false) or SIM plan ending within 30 days: the server's renewal reminder. */
    data class Renewal(override val deviceId: String, val sim: Boolean, override val at: Instant) : VehicleEvent() {
        override val kind get() = AlertKind.POWER
    }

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

/**
 * A server alert as the event the notifier words, or null for a kind this
 * app does not know (a newer server's) -- it is in the history all the same.
 */
fun ServerAlert.toEvent(): VehicleEvent? {
    val at = parseTime(occurredAt) ?: return null
    val lat = latitude
    val lng = longitude
    return when (kind) {
        "moving" -> VehicleEvent.Motion(deviceId, true, speedKmh, at)
        "stopped" -> VehicleEvent.Motion(deviceId, false, speedKmh, at)
        "ignition_on" -> VehicleEvent.Ignition(deviceId, true, at)
        "ignition_off" -> VehicleEvent.Ignition(deviceId, false, at)
        "idle" -> VehicleEvent.Idle(deviceId, at)
        "overspeed" -> VehicleEvent.Overspeed(deviceId, speedKmh ?: 0, limitKmh ?: 0, at)
        "harsh_braking" -> VehicleEvent.Harsh(deviceId, true, fromKmh ?: 0, speedKmh ?: 0, at)
        "harsh_acceleration" -> VehicleEvent.Harsh(deviceId, false, fromKmh ?: 0, speedKmh ?: 0, at)
        "power_cut", "sos", "tamper", "low_battery", "anti_theft" -> VehicleEvent.TrackerAlarm(deviceId, kind, at)
        "subscription_expiring", "sim_expiring" -> VehicleEvent.Renewal(deviceId, kind == "sim_expiring", at)
        "geofence_enter", "geofence_exit" ->
            VehicleEvent.Geofence(deviceId, kind == "geofence_enter", geofenceId ?: 0, geofenceName.orEmpty(), at)
        else -> null
    }?.also {
        it.latitude = lat
        it.longitude = lng
    }
}

/** Catching up after a gap announces at most this many alerts, the newest -- the rest are in the history. */
const val MAX_ALERT_CATCH_UP = 3

/**
 * The server finds every alert as it stores the position, so a look for new
 * ones follows a live fix -- at most one per ALERT_GAP_MS however many
 * vehicles move. ALERT_POLL_MS is the longest between looks otherwise: a
 * stop is announced by the server's clock, with no fix to follow, three
 * minutes after the vehicle last moved -- the look should find it soon after.
 */
const val ALERT_GAP_MS = 15_000L
const val ALERT_POLL_MS = 30_000L

/**
 * How long to wait for a live fix before looking anyway, given how many looks in
 * a row found nothing and no fix prompted: 30 s at first, a minute after one
 * quiet look, two minutes after three -- and five minutes from midnight to 5 am
 * IST, when almost nothing happens. A live fix (a vehicle moving) or a new alert
 * starts it over, so a busy fleet is looked at as often as before. The cost is a
 * stop being announced up to the wait late, not missed.
 */
fun alertPollMs(quietLooks: Int, now: java.time.Instant = java.time.Instant.now()): Long {
    val base = when {
        quietLooks >= 3 -> 120_000L
        quietLooks >= 1 -> 60_000L
        else -> ALERT_POLL_MS
    }
    return if (now.atZone(IST).hour < 5) maxOf(base, 300_000L) else base
}

/**
 * New alerts from the server's history (the same rows the History screen
 * lists, so what is announced and what is kept can never differ). Asks for
 * the alerts newer than the last one it has seen -- [cursor], an alert id,
 * null before the first look:
 *
 * - The first look only notes the newest alert: history is not news.
 * - After a gap -- the phone off, the service stopped -- at most
 *   [MAX_ALERT_CATCH_UP] are announced, the newest.
 *
 * Which kinds are switched on is the notifier's business; this returns all.
 * Not thread-safe; call from one coroutine.
 */
class AlertFeed(
    var cursor: Long? = null,
    private val fetch: suspend (afterId: Long?, limit: Int) -> List<ServerAlert>,
) {
    /** The alerts since the last look, oldest first. */
    suspend fun check(): List<ServerAlert> {
        val after = cursor
        if (after == null) {
            cursor = fetch(null, 1).maxOfOrNull { it.id } ?: 0
            return emptyList()
        }
        val fresh = fetch(after, PAGE).filter { it.id > after } // newest first, as the API lists them
        if (fresh.isEmpty()) return emptyList()
        cursor = fresh.maxOf { it.id }
        return fresh.take(MAX_ALERT_CATCH_UP).reversed()
    }

    private companion object {
        const val PAGE = 50
    }
}

