package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.ApiClient
import com.gpstracking.core.LocateResult
import com.gpstracking.nativeapp.data.FleetRepository
import com.gpstracking.nativeapp.ui.messageFor
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/** Everything the "Where is my vehicle?" card shows; the card only renders it. */
data class LocateState(
    val deviceId: String? = null,
    val result: LocateResult? = null,
    val error: String? = null,
    val sending: Boolean = false,
    val showMap: Boolean = false,
    /** Bumped after a send, so the poll starts again. */
    val asked: Int = 0,
)

@HiltViewModel
class LocateViewModel @Inject constructor(
    private val api: ApiClient,
    private val fleet: FleetRepository,
) : ViewModel() {
    private val _state = MutableStateFlow(LocateState())
    val state: StateFlow<LocateState> = _state.asStateFlow()
    private var sendJob: Job? = null

    /** The card is for this vehicle: a different one starts from nothing. */
    fun bind(deviceId: String) {
        if (_state.value.deviceId != deviceId) {
            sendJob?.cancel()
            _state.value = LocateState(deviceId = deviceId)
        }
    }

    /** The card left the screen: the next one starts empty. */
    fun reset() {
        sendJob?.cancel()
        _state.value = LocateState()
    }

    fun showMap() = _state.update { it.copy(showMap = true) }

    fun hideMap() = _state.update { it.copy(showMap = false) }

    /**
     * While on its way, look for the answer every 3 s, as long as the API waits (5 minutes).
     * Runs in the caller's coroutine (restarted when the vehicle or [LocateState.asked] changes).
     */
    suspend fun poll(deviceId: String) {
        val until = System.currentTimeMillis() + 5 * 60_000
        var wasWaiting = _state.value.result?.waiting == true
        do {
            runCatching { api.locateResult(deviceId) }
                .onSuccess { r ->
                    _state.update { it.copy(result = r, error = null) }
                    // The answer has just come in: show it on the map, and refresh the fleet so the vehicle moves there.
                    if (wasWaiting && !r.waiting && r.position != null) {
                        _state.update { it.copy(showMap = true) }
                        runCatching { fleet.refresh() }
                    }
                    wasWaiting = r.waiting
                }
                .onFailure { e -> if (_state.value.asked > 0) _state.update { it.copy(error = messageFor(e)) } }
            if (_state.value.result?.waiting != true) break
            delay(3_000)
        } while (System.currentTimeMillis() < until)
    }

    /** Sends the WHERE# request. */
    fun send(deviceId: String) {
        _state.update { it.copy(sending = true, error = null) }
        sendJob = viewModelScope.launch {
            runCatching { api.locate(deviceId) }
                .onSuccess { c -> _state.update { it.copy(result = LocateResult(command = c), asked = it.asked + 1) } }
                .onFailure { e -> _state.update { it.copy(error = messageFor(e)) } }
            _state.update { it.copy(sending = false) }
        }
    }
}
