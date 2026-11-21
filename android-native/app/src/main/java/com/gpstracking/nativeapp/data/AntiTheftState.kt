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

    suspend fun load() {
        try {
            armedState.value = api.antiTheftIds().toSet()
            availableState.value = true
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            availableState.value = false
        }
    }

    /** Whether the vehicle's ignition wire looks connected; "ok" when the server cannot say (an older one). */
    suspend fun ignitionHealth(deviceId: String): String = try {
        api.ignitionHealth(deviceId)
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        "ok"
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
