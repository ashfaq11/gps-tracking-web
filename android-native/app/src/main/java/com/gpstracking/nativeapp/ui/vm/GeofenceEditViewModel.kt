package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.ApiClient
import com.gpstracking.core.Geofence
import com.gpstracking.core.GeofenceIn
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

/**
 * The geofence being edited, as fetched ([fetched] once the request is over, [fence] null if it
 * failed or is gone), and the save in flight. The form fields themselves stay with the map UI.
 */
data class GeofenceEditState(
    val forId: Long? = null,
    val fetched: Boolean = false,
    val fence: Geofence? = null,
    val saving: Boolean = false,
    val error: String? = null,
)

@HiltViewModel
class GeofenceEditViewModel @Inject constructor(private val api: ApiClient) : ViewModel() {
    private val _state = MutableStateFlow(GeofenceEditState())
    val state: StateFlow<GeofenceEditState> = _state.asStateFlow()

    private var loadJob: Job? = null

    fun load(fenceId: Long?) {
        loadJob?.cancel()
        _state.value = GeofenceEditState(forId = fenceId)
        if (fenceId == null) return
        loadJob = viewModelScope.launch {
            val fence = runCatching { api.geofences().firstOrNull { it.id == fenceId } }
                .onFailure { if (it is CancellationException) throw it }
                .getOrNull()
            _state.update { it.copy(fetched = true, fence = fence) }
        }
    }

    fun save(fenceId: Long?, body: GeofenceIn, onDone: () -> Unit) {
        _state.update { it.copy(saving = true) }
        viewModelScope.launch {
            try {
                if (fenceId == null) api.createGeofence(body) else api.updateGeofence(fenceId, body)
                onDone()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(error = messageFor(e)) }
            } finally {
                _state.update { it.copy(saving = false) }
            }
        }
    }
}
