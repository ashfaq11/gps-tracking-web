package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.AllowedTracker
import com.gpstracking.core.ApiClient
import com.gpstracking.core.Device
import com.gpstracking.core.LoginAttempt
import com.gpstracking.core.TrackerSettings
import com.gpstracking.nativeapp.data.FleetRepository
import com.gpstracking.nativeapp.ui.messageFor
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

data class TrackersState(
    val allowed: List<AllowedTracker>? = null,
    val waiting: List<LoginAttempt> = emptyList(),
    val settings: TrackerSettings? = null,
    val devices: List<Device> = emptyList(),
    val error: String? = null,
)

@HiltViewModel
class TrackersViewModel @Inject constructor(
    private val api: ApiClient,
    fleet: FleetRepository,
) : ViewModel() {
    private val core = MutableStateFlow(TrackersState())
    val state: StateFlow<TrackersState> = combine(core, fleet.devices) { s, d -> s.copy(devices = d) }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), TrackersState(devices = fleet.devices.value))

    init { viewModelScope.launch { load() } }

    private suspend fun load() {
        try {
            val allowed = api.allowedTrackers()
            core.update { it.copy(allowed = allowed) }
            val waiting = api.loginAttempts()
            core.update { it.copy(waiting = waiting) }
            val settings = api.trackerSettings()
            core.update { it.copy(settings = settings, error = null) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            core.update { it.copy(error = messageFor(e)) }
        }
    }

    private fun act(block: suspend () -> Unit) {
        viewModelScope.launch {
            runCatching { block() }.onFailure { e -> core.update { it.copy(error = messageFor(e)) } }
            load()
        }
    }

    fun setAutoApprove(on: Boolean) = act { api.setTrackerSettings(on) }

    fun allow(deviceId: String) = act { api.allowTracker(deviceId) }

    /** Adds a tracker typed in; [onAdded] runs once the server took it. */
    fun add(imei: String, onAdded: () -> Unit) = act {
        api.allowTracker(imei)
        onAdded()
    }

    fun dismiss(deviceId: String) = act { api.dismissAttempt(deviceId) }

    fun remove(deviceId: String) = act { api.removeTracker(deviceId) }
}
