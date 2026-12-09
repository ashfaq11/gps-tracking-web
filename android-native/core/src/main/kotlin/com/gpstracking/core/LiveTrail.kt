package com.gpstracking.core

import java.time.Duration

/**
 * The live map's trails: each vehicle's positions while the map is watched, oldest first.
 *
 * `fixes` are real positions only: the map's placed positions (FleetRepository.latest) and the
 * socket's [isLivePosition] fixes, never a raw stale repeat -- a PT06 Lite resends its halt spot
 * with a fresh time and live speed after driving away, and that drew the trail back to the old halt.
 *
 * A fix already held is dropped, a late one (a backlog after lost signal) is sorted in, and each
 * trail keeps its newest [max]. After more than [GAP_SILENCE_S] without a position the trail starts
 * again, unless the vehicle was driving into the silence (lost signal: the line keeps going and the
 * route draws the gap dashed) and it lasted under [TRAIL_KEEP_ACROSS] -- a parked vehicle's old spot,
 * or hours in the background, would otherwise draw a line from a previous halt.
 * Returns the same map when nothing was new. Twin of the web's live-map addFixes.
 */
/** The longest silence a moving vehicle's trail is kept across. */
val TRAIL_KEEP_ACROSS: Duration = Duration.ofHours(1)

private fun startsAgain(last: Fix, fix: Fix): Boolean {
    val silence = Duration.between(last.time(), fix.time())
    if (silence.seconds <= GAP_SILENCE_S) return false
    val driving = (last.speedKmh ?: 0) >= STALE_MIN_KMH
    return !driving || silence > TRAIL_KEEP_ACROSS
}

fun withLiveTrail(trails: Map<String, List<Fix>>, fixes: Collection<Fix>, max: Int): Map<String, List<Fix>> {
    var out: MutableMap<String, List<Fix>>? = null
    for (fix in fixes) {
        val held = (out ?: trails)[fix.deviceId]
        if (held != null && held.any { it.id == fix.id }) continue
        val last = held?.lastOrNull()
        val next = when {
            held == null || last == null -> listOf(fix)
            fix.time().isBefore(last.time()) -> (held + fix).byFixTime()
            startsAgain(last, fix) -> listOf(fix)
            else -> held + fix
        }
        if (out == null) out = trails.toMutableMap()
        out[fix.deviceId] = next.takeLast(max)
    }
    return out ?: trails
}
