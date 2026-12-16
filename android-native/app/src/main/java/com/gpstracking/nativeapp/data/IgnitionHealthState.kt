package com.gpstracking.nativeapp.data

import com.gpstracking.core.ApiClient
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The vehicles whose tracker's ignition wire looks wrong (never reported / always off though it drives / on
 * for days), shared by the vehicle list's and the vehicle screens' chips. Healthy vehicles are not in it. An
 * older server (404) or any failure leaves it empty: no chips, nothing broken.
 */
class IgnitionHealthState(private val api: ApiClient) {
    private val problemsState = MutableStateFlow<Map<String, String>>(emptyMap())
    val problems: StateFlow<Map<String, String>> = problemsState.asStateFlow()

    private var loadedAt = 0L

    /** Forget what was read, so the next [load] asks again (sign-out, or switching to another account's view). */
    fun invalidate() {
        loadedAt = 0L
        problemsState.value = emptyMap()
    }

    /** Reads the list, but at most once every five minutes unless [force]: every vehicle sheet asks for it. */
    suspend fun load(force: Boolean = false) {
        val now = android.os.SystemClock.elapsedRealtime()
        if (!force && loadedAt != 0L && now - loadedAt < 5 * 60_000L) return
        // A failure is not remembered: the next ask tries again.
        loadedAt = 0L
        problemsState.value = try {
            api.ignitionProblems().associate { it.deviceId to it.status }.also { loadedAt = now }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            emptyMap()
        }
    }
}
