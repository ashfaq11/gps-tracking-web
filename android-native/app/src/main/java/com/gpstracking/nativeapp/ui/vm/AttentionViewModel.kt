package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.ApiClient
import com.gpstracking.core.ApiException
import com.gpstracking.core.TrackerAttention
import com.gpstracking.nativeapp.data.FleetRepository
import com.gpstracking.nativeapp.ui.messageFor
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/** Trackers needing attention: null rows until the first answer. */
data class AttentionState(
    val rows: List<TrackerAttention>? = null,
    val error: String? = null,
)

@HiltViewModel
class AttentionViewModel @Inject constructor(
    private val api: ApiClient,
    private val fleet: FleetRepository,
) : ViewModel() {
    private val _state = MutableStateFlow(AttentionState())
    val state: StateFlow<AttentionState> = _state.asStateFlow()

    /** The screen opened: start from the skeleton and load. */
    fun open() {
        _state.value = AttentionState()
        load()
    }

    fun load() {
        viewModelScope.launch {
            _state.update { it.copy(error = null) }
            try {
                val rows = api.trackersAttention()
                _state.update { it.copy(rows = rows) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: ApiException) {
                // An older server without the route: an empty list rather than an error.
                if (e.status == 404) _state.update { it.copy(rows = emptyList()) } else _state.update { it.copy(error = messageFor(e)) }
            } catch (e: Exception) {
                _state.update { it.copy(error = messageFor(e)) }
            }
        }
    }

    fun labelFor(deviceId: String): String = fleet.labelFor(deviceId)
}
