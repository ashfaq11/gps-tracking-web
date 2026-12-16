package com.gpstracking.nativeapp.data

import com.gpstracking.core.ApiClient
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The vehicles in anti-theft mode (it alerts when one moves with its ignition off), shared by the
 * vehicle list's chip and the details sheet's switch. An older server has no such route: `available`
 * stays false and both hide themselves.
 */
class AntiTheftState(private val api: ApiClient) {
    private val armedState = MutableStateFlow<Set<String>>(emptySet())
    private val availableState = MutableStateFlow(false)
    val armed: StateFlow<Set<String>> = armedState.asStateFlow()
    val available: StateFlow<Boolean> = availableState.asStateFlow()

    private var loadedAt = 0L

    /** Forget what was read, so the next [load] asks again (sign-out, or switching to another account's view). */
    fun invalidate() {
        loadedAt = 0L
        armedState.value = emptySet()
    }

    /** Reads the list, at most once every five minutes unless [force]; the switch in [set] keeps it current. */
    suspend fun load(force: Boolean = false) {
        val now = android.os.SystemClock.elapsedRealtime()
        if (!force && loadedAt != 0L && now - loadedAt < 5 * 60_000L) return
        loadedAt = 0L
        try {
            armedState.value = api.antiTheftIds().toSet()
            availableState.value = true
            loadedAt = now
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            availableState.value = false
        }
    }

    /** True when the server accepted the change. */
    suspend fun set(deviceId: String, enabled: Boolean): Boolean = try {
        api.setAntiTheft(deviceId, enabled)
        armedState.value = if (enabled) armedState.value + deviceId else armedState.value - deviceId
        true
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        false
    }
}
