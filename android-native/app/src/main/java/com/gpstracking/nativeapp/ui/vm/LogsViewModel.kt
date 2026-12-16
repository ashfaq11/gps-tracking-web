package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.ApiClient
import com.gpstracking.core.LogFile
import com.gpstracking.core.LogPage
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

private const val LOG_PAGE_SIZE = 50

data class LogsState(
    val files: List<LogFile>? = null,
    val file: String? = null,
    val level: String? = null,
    /** The search text last submitted (the text being typed stays in the screen). */
    val applied: String = "",
    val page: Int = 1,
    val data: LogPage? = null,
    val serverLevel: String? = null,
    val error: String? = null,
    val loading: Boolean = false,
    /** Counts finished page reads; the screen scrolls back to the top on each. */
    val loadedCount: Int = 0,
)

@HiltViewModel
class LogsViewModel @Inject constructor(private val api: ApiClient) : ViewModel() {
    private val _state = MutableStateFlow(LogsState())
    val state: StateFlow<LogsState> = _state.asStateFlow()
    private var metaJob: Job? = null
    private var entriesJob: Job? = null
    private var seq = 0

    init { refresh() }

    /** Reads the file list and the server level again, and the page shown. */
    fun refresh() {
        loadMeta()
        loadEntries()
    }

    fun pickFile(name: String?) {
        _state.update { it.copy(file = name, page = 1) }
        loadEntries()
    }

    fun setLevel(level: String?) {
        _state.update { it.copy(level = level, page = 1) }
        loadEntries()
    }

    fun applySearch(text: String) {
        _state.update { it.copy(applied = text, page = 1) }
        loadEntries()
    }

    fun newer() {
        _state.update { it.copy(page = it.page - 1) }
        loadEntries()
    }

    fun older() {
        _state.update { it.copy(page = it.page + 1) }
        loadEntries()
    }

    fun setServerLevel(value: String) {
        viewModelScope.launch {
            runCatching { api.setLogLevel(value) }
                .onSuccess { r -> _state.update { it.copy(serverLevel = r.level) } }
                .onFailure { e -> _state.update { it.copy(error = messageFor(e)) } }
        }
    }

    private fun loadMeta() {
        metaJob?.cancel()
        metaJob = viewModelScope.launch {
            try {
                val list = api.logFiles()
                val before = _state.value.file
                // The latest week by default -- and again if the one shown is gone.
                val file = if (before == null || list.none { it.name == before }) {
                    list.firstOrNull { !it.packets }?.name ?: list.firstOrNull()?.name
                } else {
                    before
                }
                _state.update { it.copy(files = list, file = file) }
                if (file != before) loadEntries()
                val level = api.logLevel().level
                _state.update { it.copy(serverLevel = level, error = null) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(error = messageFor(e)) }
            }
        }
    }

    private fun loadEntries() {
        entriesJob?.cancel()
        val name = _state.value.file ?: return
        val my = ++seq
        entriesJob = viewModelScope.launch {
            _state.update { it.copy(loading = true) }
            try {
                val s = _state.value
                val data = api.logEntries(name, s.page, LOG_PAGE_SIZE, s.level, s.applied)
                _state.update { it.copy(data = data, error = null, loadedCount = it.loadedCount + 1) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(error = messageFor(e)) }
            } finally {
                if (my == seq) _state.update { it.copy(loading = false) }
            }
        }
    }
}
