package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.Fix
import com.gpstracking.core.Stop
import com.gpstracking.core.dayWindow
import com.gpstracking.core.findStops
import com.gpstracking.nativeapp.data.FleetRepository
import com.gpstracking.nativeapp.ui.messageFor
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.LocalDate
import javax.inject.Inject

/** One vehicle's halts for a day: null [stops] while loading. */
data class HaltsState(
    val stops: List<Stop>? = null,
    val error: String? = null,
    val dayFixes: List<Fix> = emptyList(),
)

@HiltViewModel
class HaltsViewModel @Inject constructor(private val fleet: FleetRepository) : ViewModel() {
    private val _state = MutableStateFlow(HaltsState())
    val state: StateFlow<HaltsState> = _state.asStateFlow()

    private var job: Job? = null

    /** Finds the halts of [deviceId]'s [day] from the day's positions; null device: nothing to load. */
    fun load(deviceId: String?, day: LocalDate) {
        job?.cancel()
        _state.update { it.copy(stops = null, error = null) }
        val id = deviceId ?: return
        job = viewModelScope.launch {
            try {
                val loaded = fleet.day(id, day)
                _state.update { it.copy(dayFixes = loaded) }
                val stops = withContext(Dispatchers.Default) {
                    val w = dayWindow(day)
                    findStops(loaded, since = w.since, until = w.until)
                }
                _state.update { it.copy(stops = stops) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(error = messageFor(e)) }
            }
        }
    }
}
