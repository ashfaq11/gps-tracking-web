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

    suspend fun load() {
        problemsState.value = try {
            api.ignitionProblems().associate { it.deviceId to it.status }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            emptyMap()
        }
    }
}
