package com.gpstracking.core

import java.time.Duration

/**
 * The live map's trails: each vehicle's positions while the map is watched, oldest first.
 *
 * `fixes` must be the positions the map shows (FleetRepository.latest, already placed by
 * core/LivePosition.kt), never the socket's raw fixes: a PT06 Lite resends its halt spot with a
 * fresh time and live speed after driving away, and a raw repeat drew the trail back to that old halt.
 *
 * A fix already held is dropped, a late one is sorted in, and each trail keeps its newest [max].
 * A position that comes after more than [GAP_SILENCE_S] without one starts the trail again: what
 * happened in the silence (an app left in the background, last session's saved position) is
 * History's, and joining it drew a line from the previous halt to where the vehicle is now.
 * Returns the same map when nothing was new. Twin of the web's live-map addFixes.
 */
fun withLiveTrail(trails: Map<String, List<Fix>>, fixes: Collection<Fix>, max: Int): Map<String, List<Fix>> {
    var out: MutableMap<String, List<Fix>>? = null
    for (fix in fixes) {
        val held = (out ?: trails)[fix.deviceId]
        if (held != null && held.any { it.id == fix.id }) continue
        val last = held?.lastOrNull()
        val next = when {
            held == null || last == null -> listOf(fix)
            fix.time().isBefore(last.time()) -> (held + fix).byFixTime()
            Duration.between(last.time(), fix.time()).seconds > GAP_SILENCE_S -> listOf(fix)
            else -> held + fix
        }
        if (out == null) out = trails.toMutableMap()
        out[fix.deviceId] = next.takeLast(max)
    }
    return out ?: trails
}
