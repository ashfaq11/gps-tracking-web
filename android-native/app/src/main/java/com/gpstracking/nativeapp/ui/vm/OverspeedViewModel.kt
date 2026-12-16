package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.ApiClient
import com.gpstracking.core.DrivingEvent
import com.gpstracking.nativeapp.ui.OverspeedPlace
import com.gpstracking.nativeapp.ui.loadOverspeedPlace
import com.gpstracking.nativeapp.ui.messageFor
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/** The overspeed stretch's positions once read, or the reason there are none. */
data class OverspeedState(
    val place: OverspeedPlace? = null,
    val error: String? = null,
)

@HiltViewModel
class OverspeedViewModel @Inject constructor(private val api: ApiClient) : ViewModel() {
    private val _state = MutableStateFlow(OverspeedState())
    val state: StateFlow<OverspeedState> = _state.asStateFlow()

    private var job: Job? = null

    /** Reads the stretch's positions; [noPositions] is the message when there are none. */
    fun load(deviceId: String, event: DrivingEvent, noPositions: String) {
        job?.cancel()
        job = viewModelScope.launch {
            try {
                val place = loadOverspeedPlace(api, deviceId, event)
                _state.update { it.copy(place = place) }
                if (place == null) _state.update { it.copy(error = noPositions) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(error = messageFor(e)) }
            }
        }
    }
}
