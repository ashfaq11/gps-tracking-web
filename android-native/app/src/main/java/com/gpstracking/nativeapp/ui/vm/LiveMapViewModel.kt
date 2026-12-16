package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import com.gpstracking.core.Fix
import com.gpstracking.core.todayIst
import com.gpstracking.core.withLiveTrail
import com.gpstracking.nativeapp.App
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import javax.inject.Inject

/** What the live map keeps beyond the fleet's own state; the screen draws it. */
data class LiveMapState(
    /**
     * Every vehicle's positions since this screen opened, so a line follows each one that moves --
     * not only the tapped one. Kept per vehicle and capped; arrivals are appended (a late one is
     * sorted in), duplicates dropped.
     */
    val trails: Map<String, List<Fix>> = emptyMap(),
)

@HiltViewModel
class LiveMapViewModel @Inject constructor(private val app: App) : ViewModel() {
    private val _state = MutableStateFlow(LiveMapState())
    val state: StateFlow<LiveMapState> = _state.asStateFlow()

    val devices get() = app.fleet.devices
    val latest get() = app.fleet.latest
    val saving get() = app.saver.active
    val last24h get() = app.fleet.last24h
    val loadedAt get() = app.fleet.loadedAt
    val loading get() = app.fleet.loading

    /** The map left the screen: coming back starts the trails again. */
    fun reset() {
        _state.value = LiveMapState()
    }

    /** Full screen hides the system bars. */
    fun setImmersive(on: Boolean) {
        app.immersive.value = on
    }

    /** Fresh positions while the app is in front; call from a STARTED-scoped block. */
    suspend fun keepFresh() = app.fleet.keepFresh()

    /** The server sends the tapped vehicle in real time and the rest every 30 s. */
    fun setFocus(deviceId: String?) = app.fleet.setFocus(deviceId)

    /** The vehicle just tapped: its History for today, ready before the button is. */
    suspend fun prefetchToday(deviceId: String) = app.fleet.prefetchTodayOf(deviceId)

    /**
     * Keeps a tapped vehicle's last 24 hours recent: today's distance grows as it drives, and a failed
     * load is tried again instead of showing dashes until the next tap. Never returns; call it from a
     * STARTED-scoped block so it asks only while the app is in front.
     */
    suspend fun keepLast24hFresh() {
        var misses = 0
        while (true) {
            // Offline, asking only fails: wait for the network, then ask at once.
            if (!app.network.online.value) {
                app.network.online.first { it }
                misses = 0
            }
            app.fleet.refreshLast24h()
            val loaded = app.fleet.todayReport() != null
            misses = if (loaded) 0 else misses + 1
            // A failed load is tried again after 10 s, then 20, 40, and at most every minute.
            delay(if (loaded) 60_000L else minOf(60_000L, 10_000L shl (misses - 1).coerceAtMost(3)))
        }
    }

    /**
     * The server sends no halted_since for a tracker that goes quiet while parked: work it out from
     * today's fixes (the halt still going on). Null when there is none or the lookup fails.
     */
    suspend fun ongoingHaltFrom(deviceId: String): String? =
        runCatching { app.fleet.dayView(deviceId, todayIst()) }.getOrNull()
            ?.stops?.lastOrNull { it.ongoing }?.from?.toString()

    /**
     * The vehicles' shown positions make their trails: every refresh and every live batch (core/LiveTrail.kt).
     * Last session's saved positions (shown until the first refresh) are not where watching began.
     */
    fun onLatest(latest: Collection<Fix>) {
        val at = app.fleet.loadedAt.value ?: return
        if (java.time.Duration.between(at, java.time.Instant.now()) > SAVED_POSITIONS_OLD) return
        _state.update { it.copy(trails = withLiveTrail(it.trails, latest, MAX_TRAIL_POINTS)) }
    }

    /** Every real position the socket sends, late ones from a backlog included, so the line misses none. */
    suspend fun collectLivePositions() {
        app.fleet.livePositions.collect { fix ->
            _state.update { it.copy(trails = withLiveTrail(it.trails, listOf(fix), MAX_TRAIL_POINTS)) }
        }
    }
}

private const val MAX_TRAIL_POINTS = 400

/** Fleet positions loaded longer ago than this (a saved snapshot) do not seed the trails. */
private val SAVED_POSITIONS_OLD: java.time.Duration = java.time.Duration.ofMinutes(10)
