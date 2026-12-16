package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.ApiClient
import com.gpstracking.core.Geofence
import com.gpstracking.core.GeofenceEvent
import com.gpstracking.core.headingAround
import com.gpstracking.core.parseTime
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
 * What one crossing's map dialog adds to the event itself. [bearingFor] and [fenceFor]
 * say which event / geofence the values belong to, so a dialog never shows another's.
 */
data class CrossingState(
    val bearingFor: Long? = null,
    val bearing: Double? = null,
    val fenceFor: Long? = null,
    val fence: Geofence? = null,
)

@HiltViewModel
class CrossingViewModel @Inject constructor(private val api: ApiClient) : ViewModel() {
    private val _state = MutableStateFlow(CrossingState())
    val state: StateFlow<CrossingState> = _state.asStateFlow()

    private var bearingJob: Job? = null
    private var fenceJob: Job? = null

    /** The way it was heading as it crossed: the positions around the crossing. */
    fun loadBearing(e: GeofenceEvent) {
        bearingJob?.cancel()
        _state.update { it.copy(bearingFor = null, bearing = null) }
        bearingJob = viewModelScope.launch {
            val at = parseTime(e.occurredAt) ?: return@launch
            val bearing = try {
                headingAround(api.history(e.deviceId, at.minusSeconds(600), at.plusSeconds(60)), at)
            } catch (c: CancellationException) {
                throw c
            } catch (_: Exception) {
                null // the vehicle still shows, pointing north
            }
            _state.update { it.copy(bearingFor = e.id, bearing = bearing) }
        }
    }

    fun loadFence(geofenceId: Long) {
        fenceJob?.cancel()
        _state.update { it.copy(fenceFor = null, fence = null) }
        fenceJob = viewModelScope.launch {
            val fence = try {
                api.geofences().firstOrNull { it.id == geofenceId }
            } catch (c: CancellationException) {
                throw c
            } catch (_: Exception) {
                null // the crossing still shows, without the outline
            }
            _state.update { it.copy(fenceFor = geofenceId, fence = fence) }
        }
    }
}
