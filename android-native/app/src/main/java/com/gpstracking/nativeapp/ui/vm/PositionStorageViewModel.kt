package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.ApiClient
import com.gpstracking.core.DailyPositionReport
import com.gpstracking.core.Device
import com.gpstracking.core.todayIst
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

data class PositionStorageState(
    val days: Int = 7,
    val report: DailyPositionReport? = null,
    val names: Map<String, String> = emptyMap(),
    val error: String? = null,
)

@HiltViewModel
class PositionStorageViewModel @Inject constructor(private val api: ApiClient) : ViewModel() {
    private val _state = MutableStateFlow(PositionStorageState())
    val state: StateFlow<PositionStorageState> = _state.asStateFlow()
    private var job: Job? = null

    init { load() }

    fun setDays(days: Int) {
        if (days == _state.value.days) return
        _state.update { it.copy(days = days, report = null) }
        load()
    }

    fun load() {
        job?.cancel()
        job = viewModelScope.launch {
            _state.update { it.copy(error = null) }
            try {
                val days = _state.value.days
                val until = todayIst()
                val report = api.dailyPositions(until.minusDays(days - 1L), until)
                _state.update { it.copy(report = report) }
                // Archived trackers count too, so their names come from both lists (best effort).
                if (_state.value.names.isEmpty()) {
                    val all: List<Device> = runCatching { api.devices() }.getOrDefault(emptyList()) +
                        runCatching { api.archivedDevices() }.getOrDefault(emptyList())
                    val names = all.associate { it.deviceId to it.label }
                    _state.update { it.copy(names = names) }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(error = messageFor(e)) }
            }
        }
    }
}
