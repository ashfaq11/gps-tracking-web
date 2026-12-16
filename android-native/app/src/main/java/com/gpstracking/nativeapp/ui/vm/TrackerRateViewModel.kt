package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.ApiClient
import com.gpstracking.core.TrackerIntervalRow
import com.gpstracking.nativeapp.ui.messageFor
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/** How often the list is read again while some tracker still has a request waiting. */
private const val POLL_MS = 15_000L

data class TrackerRateState(
    val rows: List<TrackerIntervalRow>? = null,
    val error: String? = null,
    /** How many trackers the last Apply queued; the text is built where it is shown. */
    val queued: Int? = null,
    val selected: Set<String> = emptySet(),
    val working: Boolean = false,
)

@HiltViewModel
class TrackerRateViewModel @Inject constructor(private val api: ApiClient) : ViewModel() {
    private val _state = MutableStateFlow(TrackerRateState())
    val state: StateFlow<TrackerRateState> = _state.asStateFlow()
    private var pollJob: Job? = null

    init { viewModelScope.launch { look() } }

    private suspend fun look() {
        _state.update { it.copy(error = null) }
        try {
            val rows = api.trackerIntervals()
            _state.update { it.copy(rows = rows) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _state.update { it.copy(error = messageFor(e)) }
        }
        poll()
    }

    /** While any tracker has a request waiting, look again; ends by itself when none does. */
    private fun poll() {
        pollJob?.cancel()
        pollJob = viewModelScope.launch {
            if (_state.value.rows?.any { it.pending != null } == true) {
                delay(POLL_MS)
                look()
            }
        }
    }

    fun toggle(deviceId: String) {
        _state.update { it.copy(selected = if (deviceId in it.selected) it.selected - deviceId else it.selected + deviceId) }
    }

    fun selectAll(ids: List<String>, on: Boolean) {
        _state.update { it.copy(selected = if (on) it.selected + ids else it.selected - ids.toSet()) }
    }

    fun apply(moving: Int) {
        val ids = _state.value.selected.toList()
        viewModelScope.launch {
            _state.update { it.copy(working = true, queued = null, error = null) }
            try {
                val done = api.setTrackerIntervals(ids, moving)
                _state.update { it.copy(selected = emptySet(), queued = done.queued) }
                delay(1500)
                look()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(error = messageFor(e)) }
            } finally {
                _state.update { it.copy(working = false) }
            }
        }
    }
}
