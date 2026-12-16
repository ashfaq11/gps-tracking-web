package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.ApiClient
import com.gpstracking.core.Geofence
import com.gpstracking.core.GeofenceEvent
import com.gpstracking.nativeapp.ui.ReportSpan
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

/** Everything the Geofences list and its alerts show; the screen only renders it. */
data class GeofencesState(
    val fences: List<Geofence>? = null,
    val error: String? = null,
    val armedDelete: Long? = null,
    val events: List<GeofenceEvent>? = null,
    val eventsError: String? = null,
    val shown: Int = PAGE,
) {
    companion object {
        const val PAGE = 20
    }
}

@HiltViewModel
class GeofencesViewModel @Inject constructor(private val api: ApiClient) : ViewModel() {
    private val _state = MutableStateFlow(GeofencesState())
    val state: StateFlow<GeofencesState> = _state.asStateFlow()

    private var eventsJob: Job? = null

    /** A fresh look at the geofences each time the screen opens. */
    fun open() {
        _state.update { it.copy(fences = null, error = null, armedDelete = null) }
        load()
    }

    private fun load() {
        viewModelScope.launch {
            try {
                val list = api.geofences()
                _state.update { it.copy(fences = list, error = null) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(error = messageFor(e)) }
            }
        }
    }

    /** The first tap arms a delete; the second one deletes. */
    fun onDeleteTap(id: Long) {
        if (_state.value.armedDelete == id) {
            viewModelScope.launch {
                runCatching { api.deleteGeofence(id) }.onFailure { e -> _state.update { it.copy(error = messageFor(e)) } }
                _state.update { it.copy(armedDelete = null) }
                load()
            }
        } else {
            _state.update { it.copy(armedDelete = id) }
        }
    }

    /** The crossings of the span, up to [limit]. */
    fun loadEvents(span: ReportSpan, limit: Int) {
        eventsJob?.cancel()
        _state.update { it.copy(events = null, eventsError = null, shown = GeofencesState.PAGE) }
        eventsJob = viewModelScope.launch {
            val (since, until) = span.window()
            try {
                val list = api.geofenceEvents(since, until, limit)
                _state.update { it.copy(events = list) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(eventsError = messageFor(e)) }
            }
        }
    }

    fun showMore() {
        _state.update { it.copy(shown = it.shown + GeofencesState.PAGE) }
    }
}
