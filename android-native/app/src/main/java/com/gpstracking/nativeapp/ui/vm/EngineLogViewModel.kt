package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.ApiClient
import com.gpstracking.core.DeviceCommand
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

private const val ENGINE_LOG_PAGE = 50

data class EngineLogState(
    val filter: String = "all",
    val entries: List<DeviceCommand> = emptyList(),
    val total: Int = 0,
    val page: Int = 0,
    val loading: Boolean = true,
    val error: String? = null,
)

@HiltViewModel
class EngineLogViewModel @Inject constructor(private val api: ApiClient) : ViewModel() {
    private val _state = MutableStateFlow(EngineLogState())
    val state: StateFlow<EngineLogState> = _state.asStateFlow()
    private var job: Job? = null

    init { loadPage(1, replace = true) }

    fun setFilter(filter: String) {
        if (filter == _state.value.filter) return
        _state.update { it.copy(filter = filter) }
        loadPage(1, replace = true)
    }

    fun loadMore() = loadPage(_state.value.page + 1, replace = false)

    private fun loadPage(next: Int, replace: Boolean) {
        // A new filter replaces any read still in flight, as the screen's keyed effect did.
        if (replace) job?.cancel()
        val launched = viewModelScope.launch {
            _state.update { it.copy(loading = true) }
            try {
                val filter = _state.value.filter
                val result = api.engineAudit(next, ENGINE_LOG_PAGE, filter.takeIf { it != "all" })
                _state.update {
                    it.copy(
                        entries = if (replace) result.entries else it.entries + result.entries,
                        total = result.total,
                        page = next,
                        error = null,
                    )
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(error = messageFor(e)) }
            } finally {
                _state.update { it.copy(loading = false) }
            }
        }
        if (replace) job = launched
    }
}
