package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.ApiClient
import com.gpstracking.core.Device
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

data class ArchiveVehiclesState(
    /** false = the active vehicles (to archive), true = the archived ones (to restore). */
    val showArchived: Boolean = false,
    val active: List<Device>? = null,
    val archived: List<Device>? = null,
    val error: String? = null,
    val query: String = "",
    val selected: Set<String> = emptySet(),
    val working: Boolean = false,
    val progress: Pair<Int, Int>? = null,
    /** (done, failed, first error message) of the last run. */
    val result: Triple<Int, Int, String?>? = null,
)

@HiltViewModel
class ArchiveVehiclesViewModel @Inject constructor(
    private val api: ApiClient,
    private val fleet: FleetRepository,
) : ViewModel() {
    private val _state = MutableStateFlow(ArchiveVehiclesState())
    val state: StateFlow<ArchiveVehiclesState> = _state.asStateFlow()

    /** The screen opened: start from scratch and load. */
    fun open() {
        _state.value = ArchiveVehiclesState()
        load()
    }

    fun load() {
        viewModelScope.launch { loadNow() }
    }

    private suspend fun loadNow() {
        _state.update { it.copy(error = null) }
        try {
            val active = api.devices()
            _state.update { it.copy(active = active) }
            val archived = api.archivedDevices()
            _state.update { it.copy(archived = archived) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _state.update { it.copy(error = messageFor(e)) }
        }
    }

    fun showArchived(archived: Boolean) = _state.update { it.copy(showArchived = archived, selected = emptySet(), result = null) }

    fun setQuery(query: String) = _state.update { it.copy(query = query) }

    fun setAllSelected(ids: List<String>, on: Boolean) =
        _state.update { it.copy(selected = if (on) it.selected + ids else it.selected - ids.toSet()) }

    fun toggle(deviceId: String) =
        _state.update { it.copy(selected = if (deviceId in it.selected) it.selected - deviceId else it.selected + deviceId) }

    /** Archive (or restore) the selected vehicles one after another, then look again. */
    fun run(archive: Boolean) {
        val ids = _state.value.selected.toList()
        viewModelScope.launch {
            _state.update { it.copy(working = true, result = null) }
            var done = 0
            var failed = 0
            var firstError: String? = null
            for ((i, id) in ids.withIndex()) {
                _state.update { it.copy(progress = (i + 1) to ids.size) }
                try {
                    api.setDeviceArchived(id, archive)
                    done++
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    failed++
                    if (firstError == null) firstError = messageFor(e)
                }
            }
            _state.update { it.copy(progress = null, working = false, selected = emptySet(), result = Triple(done, failed, firstError)) }
            loadNow()
            fleet.refresh()
        }
    }
}
