package com.gpstracking.core

import java.time.Duration
import java.time.Instant

/**
 * Where a new fix puts a vehicle. A fix that is not a real position now keeps the position
 * already shown (its time, speed and ignition still count):
 * - no GPS lock (or 0,0): the tracker's old position, not where it is;
 * - a stale repeat: the PT06 Lite resends its halt spot with a fresh time and live speed after
 *   it drives away -- the coordinates of a fix from the last 30 minutes, while moving or with
 *   the same fix time (the API's NOT_STALE_REPEAT_SQL).
 * Without this, Open in Maps, Directions and Share pointed at the old halt.
 * Twin of the web app's core/live-position.ts.
 */
val STALE_LOOKBACK: Duration = Duration.ofMinutes(30)
const val STALE_MIN_KMH = 5

data class SeenPosition(val latitude: Double, val longitude: Double, val at: Instant, val fixedAt: String?)

private fun Fix.isRealPosition(): Boolean = hasGpsLock() && !(latitude == 0.0 && longitude == 0.0)

fun Fix.isStaleRepeat(seen: List<SeenPosition>): Boolean {
    val at = parseTime(receivedAt) ?: return false
    return seen.any { p ->
        p.latitude == latitude && p.longitude == longitude &&
            !p.at.isAfter(at) && !p.at.isBefore(at.minus(STALE_LOOKBACK)) &&
            ((speedKmh ?: 0) >= STALE_MIN_KMH || p.fixedAt == fixedAt)
    }
}

/** True for a real new position: a GPS lock, not 0,0, not a stale repeat of a recent spot. A late (buffered) fix counts. */
fun Fix.isLivePosition(seen: List<SeenPosition>): Boolean = isRealPosition() && !isStaleRepeat(seen)

/** [fix] as it should stand, given the position shown now ([known]) and the vehicle's recent positions. */
fun placeFix(known: Fix?, fix: Fix, seen: List<SeenPosition>): Fix {
    if (known == null || (fix.isRealPosition() && !fix.isStaleRepeat(seen))) return fix
    return fix.copy(latitude = known.latitude, longitude = known.longitude, courseDeg = known.courseDeg)
}

/** [seen] with [fix] added (a real position only), anything older than the look-back dropped. */
fun rememberPosition(seen: List<SeenPosition>, fix: Fix): List<SeenPosition> {
    val at = parseTime(fix.receivedAt) ?: return seen
    val kept = seen.filter { !it.at.isBefore(at.minus(STALE_LOOKBACK)) }
    return if (fix.isRealPosition()) kept + SeenPosition(fix.latitude, fix.longitude, at, fix.fixedAt) else kept
}
