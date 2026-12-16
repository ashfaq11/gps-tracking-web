package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.SupportTicketDetail
import com.gpstracking.nativeapp.App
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

/** What one support ticket's thread shows besides the reply being typed. */
data class SupportThreadState(
    val isAdmin: Boolean = false,
    val thread: SupportTicketDetail? = null,
    val error: String? = null,
    val busy: Boolean = false,
)

@HiltViewModel
class SupportThreadViewModel @Inject constructor(private val app: App) : ViewModel() {
    private val _state = MutableStateFlow(SupportThreadState(isAdmin = app.session.user.value?.isAdmin == true))
    val state: StateFlow<SupportThreadState> = _state.asStateFlow()

    private var id: Long = 0L
    private var loadJob: Job? = null

    init {
        viewModelScope.launch {
            app.session.user.collect { user -> _state.update { it.copy(isAdmin = user?.isAdmin == true) } }
        }
    }

    /** Loads ticket [id]; called again (and so reloads) whenever the id changes. */
    fun load(id: Long) {
        this.id = id
        loadJob?.cancel()
        loadJob = viewModelScope.launch { load() }
    }

    private suspend fun load() {
        _state.update { it.copy(error = null) }
        try {
            val thread = app.api.supportTicket(id)
            _state.update { it.copy(thread = thread) }
            app.support.refresh() // reading clears the mark
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _state.update { it.copy(error = messageFor(e)) }
        }
    }

    fun retry() {
        viewModelScope.launch { load() }
    }

    fun toggleStatus() {
        val status = _state.value.thread?.status ?: return
        val toggleTo = if (status == "open") "closed" else "open"
        _state.update { it.copy(busy = true) }
        viewModelScope.launch {
            try {
                val thread = app.api.setSupportStatus(id, toggleTo)
                _state.update { it.copy(thread = thread) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(error = messageFor(e)) }
            }
            _state.update { it.copy(busy = false) }
        }
    }

    /** Sends [text]; [onSent] runs once the server has it, before the thread is reloaded. */
    fun reply(text: String, onSent: () -> Unit) {
        _state.update { it.copy(busy = true) }
        viewModelScope.launch {
            try {
                app.api.replySupport(id, text)
                onSent()
                load()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(error = messageFor(e)) }
            }
            _state.update { it.copy(busy = false) }
        }
    }
}
