package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.ApiClient
import com.gpstracking.core.Geofence
import com.gpstracking.core.ServerAlert
import com.gpstracking.core.fixNear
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
import org.maplibre.android.geometry.LatLng
import javax.inject.Inject

/** What the alert's map dialog reads from the server: heading, a position when the alert has none, the geofence outline. */
data class AlertPlaceState(
    val fence: Geofence? = null,
    val bearing: Double? = null,
    val found: LatLng? = null,
    val looked: Boolean = false,
)

@HiltViewModel
class AlertPlaceViewModel @Inject constructor(private val api: ApiClient) : ViewModel() {
    private val _state = MutableStateFlow(AlertPlaceState())
    val state: StateFlow<AlertPlaceState> = _state.asStateFlow()

    private var aroundJob: Job? = null
    private var fenceJob: Job? = null

    /** An alert carries no heading, and an ignition switch no position: read the positions around it. */
    fun loadAround(alert: ServerAlert) {
        aroundJob?.cancel()
        _state.update { it.copy(bearing = null, found = null, looked = false) }
        aroundJob = viewModelScope.launch {
            val own = alert.latitude?.let { la -> alert.longitude?.let { lo -> LatLng(la, lo) } }
            val at = parseTime(alert.occurredAt)
            if (at == null) {
                _state.update { it.copy(looked = true) }
                return@launch
            }
            try {
                val fixes = api.history(alert.deviceId, at.minusSeconds(600), at.plusSeconds(60))
                _state.update { it.copy(bearing = headingAround(fixes, at)) }
                if (own == null) {
                    val found = fixNear(fixes, at)?.let { LatLng(it.latitude, it.longitude) }
                    _state.update { it.copy(found = found) }
                }
            } catch (c: CancellationException) {
                throw c
            } catch (_: Exception) {
                // the vehicle still shows where it is known, pointing north
            }
            _state.update { it.copy(looked = true) }
        }
    }

    /** The geofence's outline, for a crossing. */
    fun loadFence(geofenceId: Long?) {
        fenceJob?.cancel()
        _state.update { it.copy(fence = null) }
        val id = geofenceId ?: return
        fenceJob = viewModelScope.launch {
            val fence = try {
                api.geofences().firstOrNull { it.id == id }
            } catch (c: CancellationException) {
                throw c
            } catch (_: Exception) {
                null // the spot still shows, without the outline
            }
            _state.update { it.copy(fence = fence) }
        }
    }
}
