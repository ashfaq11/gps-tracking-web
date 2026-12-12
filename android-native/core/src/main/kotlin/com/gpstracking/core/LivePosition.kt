package com.gpstracking.core

import java.time.Duration
import java.time.Instant

/**
 * Where a new fix puts a vehicle. A fix that is not a real position now keeps the position
 * already shown (its time, speed and ignition still count):
 * - no GPS lock (or 0,0): the tracker's old position, not where it is;
 * - a stale repeat: the PT06 Lite resends its halt spot with a fresh time and live speed after
 *   it drives away -- the coordinates of a fix from the last 30 minutes, while moving or with
 *   the same fix time (the API's NOT_STALE_REPEAT_SQL);
 * - a repeat of a spot it has since left: parked at a new halt, the tracker can still send an
 *   earlier spot (the previous halt) at 0 km/h with a fresh time. A real fix never lands on the
 *   exact coordinates of a place the vehicle drove away from, so the exact coordinates of a fix
 *   from the last 30 minutes, with a real position over [LEFT_SPOT_M] away seen after it, are
 *   not where the vehicle is. Nor is the same spot again while those repeats keep coming.
 * Without this, Open in Maps, Directions and Share pointed at the old halt.
 * Twin of the web app's core/live-position.ts.
 */
val STALE_LOOKBACK: Duration = Duration.ofMinutes(30)
const val STALE_MIN_KMH = 5

/** Farther than this from a spot, a real position means the vehicle left it (GPS drift while parked is far less). */
const val LEFT_SPOT_M = 100.0

/** A position seen in the last 30 minutes; [stale] when it was itself a stale repeat. */
data class SeenPosition(val latitude: Double, val longitude: Double, val at: Instant, val fixedAt: String?, val stale: Boolean = false)

private fun Fix.isRealPosition(): Boolean = hasGpsLock() && !(latitude == 0.0 && longitude == 0.0)

fun Fix.isStaleRepeat(seen: List<SeenPosition>): Boolean {
    val at = parseTime(receivedAt) ?: return false
    val recent = seen.filter { !it.at.isAfter(at) && !it.at.isBefore(at.minus(STALE_LOOKBACK)) }
    return recent.any { p ->
        p.latitude == latitude && p.longitude == longitude &&
            ((speedKmh ?: 0) >= STALE_MIN_KMH || p.fixedAt == fixedAt || p.stale || leftSince(p, recent))
    }
}

/** A real position far from [p], seen after it: the vehicle drove away from that spot. */
private fun leftSince(p: SeenPosition, recent: List<SeenPosition>): Boolean = recent.any { q ->
    !q.stale && q.at.isAfter(p.at) && haversineMetres(q.latitude, q.longitude, p.latitude, p.longitude) > LEFT_SPOT_M
}

/** True for a real new position: a GPS lock, not 0,0, not a stale repeat of a recent spot. A late (buffered) fix counts. */
fun Fix.isLivePosition(seen: List<SeenPosition>): Boolean = isRealPosition() && !isStaleRepeat(seen)

/** [fix] as it should stand, given the position shown now ([known]) and the vehicle's recent positions. */
fun placeFix(known: Fix?, fix: Fix, seen: List<SeenPosition>): Fix {
    if (known == null || (fix.isRealPosition() && !fix.isStaleRepeat(seen))) return fix
    // The position stays the shown one, so its lock does too: one report without a lock must not
    // mark a good position as "No GPS lock - may be old".
    return fix.withPositionOf(known)
}

/** This fix (its time, speed, ignition) at [from]'s position, with [from]'s lock. */
private fun Fix.withPositionOf(from: Fix): Fix = copy(
    latitude = from.latitude,
    longitude = from.longitude,
    courseDeg = from.courseDeg,
    gpsFixed = from.gpsFixed,
    satellites = from.satellites,
)

/** How long a shown position stays the vehicle's position through reports with no lock. */
val LOCK_CARRY: Duration = Duration.ofMinutes(60)

/**
 * Whether a no-lock [fix] from the server should keep the locked position shown now ([known]). A
 * vehicle parked indoors or under cover keeps reporting with no lock; the server's latest is then a
 * no-lock report (it only looks at the last 15 minutes of arrivals), and showing it put "No GPS lock -
 * may be old" on a good position at every refresh. Kept when the shown position is the same spot
 * (within [LEFT_SPOT_M]), or when it is current -- this phone followed the vehicle up to [LOCK_CARRY]
 * before the report. Otherwise (the app opened hours later, the vehicle elsewhere) the server's
 * answer stands. Twin of the web app's keepsShownPosition.
 */
private fun keepsShownPosition(known: Fix, fix: Fix): Boolean {
    if (!known.isRealPosition() || fix.isRealPosition()) return false
    val shownAt = parseTime(known.receivedAt) ?: Instant.EPOCH
    val at = parseTime(fix.receivedAt) ?: Instant.EPOCH
    return !at.isAfter(shownAt.plus(LOCK_CARRY)) || haversineMetres(known, fix) <= LEFT_SPOT_M
}

/**
 * Where the server's latest puts a vehicle already shown at [known]. The server's answer stands,
 * except a no-lock report while a good position is shown (see keepsShownPosition) and a stale repeat by what this phone saw (a repeat of a spot the vehicle has left): the
 * server only looks back 15 minutes, so a long halt's repeats of the previous halt can win there.
 */
fun placeServerFix(known: Fix?, fix: Fix, seen: List<SeenPosition>): Fix {
    if (known != null && keepsShownPosition(known, fix)) return fix.withPositionOf(known)
    if (known == null || !known.isRealPosition() || !fix.isRealPosition()) return fix
    // The same reading may already have come over the socket: it is not a repeat of itself.
    val at = parseTime(fix.receivedAt)
    val others = seen.filterNot { it.at == at && it.fixedAt == fix.fixedAt && it.latitude == fix.latitude && it.longitude == fix.longitude }
    return if (fix.isStaleRepeat(others)) fix.copy(latitude = known.latitude, longitude = known.longitude, courseDeg = known.courseDeg) else fix
}

/** [seen] with [fix] added (a real position only, marked when a stale repeat), anything older than the look-back dropped. */
fun rememberPosition(seen: List<SeenPosition>, fix: Fix): List<SeenPosition> {
    val at = parseTime(fix.receivedAt) ?: return seen
    val kept = seen.filter { !it.at.isBefore(at.minus(STALE_LOOKBACK)) }
    return if (fix.isRealPosition()) kept + SeenPosition(fix.latitude, fix.longitude, at, fix.fixedAt, fix.isStaleRepeat(kept)) else kept
}
