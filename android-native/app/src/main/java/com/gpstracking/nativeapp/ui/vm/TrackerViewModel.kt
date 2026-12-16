package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.ApiClient
import com.gpstracking.core.TrackerState
import com.gpstracking.nativeapp.ui.messageFor
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/** The tracker reporting section of the details page (admin). */
data class TrackerUiState(
    val tracker: TrackerState? = null,
    val error: String? = null,
)

@HiltViewModel
class TrackerViewModel @Inject constructor(private val api: ApiClient) : ViewModel() {
    private val _state = MutableStateFlow(TrackerUiState())
    val state: StateFlow<TrackerUiState> = _state.asStateFlow()

    /** Opens the section for a vehicle: starts clean and reads the tracker. */
    fun load(deviceId: String) {
        _state.value = TrackerUiState()
        viewModelScope.launch { read(deviceId) }
    }

    private suspend fun read(deviceId: String) {
        val tracker = try {
            api.tracker(deviceId)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _state.update { it.copy(error = messageFor(e)) }
            null
        }
        _state.update { it.copy(tracker = tracker) }
    }

    private suspend fun attempt(block: suspend () -> Unit) {
        try {
            block()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _state.update { it.copy(error = messageFor(e)) }
        }
    }

    fun sendInterval(deviceId: String, moving: Int, parked: Int) {
        viewModelScope.launch {
            attempt { api.setTrackerInterval(deviceId, moving, parked) }
            read(deviceId)
        }
    }

    fun readSettings(deviceId: String) {
        viewModelScope.launch {
            attempt { api.readTrackerParams(deviceId) }
            read(deviceId)
        }
    }

    fun setCenter(deviceId: String, number: String?) {
        viewModelScope.launch {
            attempt { api.setTrackerCenter(deviceId, number) }
            read(deviceId)
        }
    }
}
