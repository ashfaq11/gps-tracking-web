package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.ApiException
import com.gpstracking.core.SupportTicket
import com.gpstracking.core.SupportTicketIn
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.BuildConfig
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

/** What the Support list shows, and the state of its two dialogs (support numbers, new ticket). */
data class SupportState(
    val isAdmin: Boolean = false,
    /** Null until the first answer. */
    val tickets: List<SupportTicket>? = null,
    val error: String? = null,
    val unavailable: Boolean = false,
    /** "open", "closed" or null for all. */
    val filter: String? = null,
    val phones: List<String> = emptyList(),
    /** A dialog's request is in flight. */
    val dialogBusy: Boolean = false,
    val dialogError: String? = null,
)

@HiltViewModel
class SupportViewModel @Inject constructor(private val app: App) : ViewModel() {
    private val _state = MutableStateFlow(SupportState(isAdmin = app.session.user.value?.isAdmin == true))
    val state: StateFlow<SupportState> = _state.asStateFlow()

    private var loadJob: Job? = null

    init {
        viewModelScope.launch {
            app.session.user.collect { user -> _state.update { it.copy(isAdmin = user?.isAdmin == true) } }
        }
        // No numbers set (or an older server): nothing to show to a customer.
        viewModelScope.launch {
            val phones = try {
                app.api.supportContact().phones
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                emptyList()
            }
            _state.update { it.copy(phones = phones) }
        }
        loadJob = viewModelScope.launch { load() }
    }

    private suspend fun load() {
        _state.update { it.copy(error = null) }
        try {
            val tickets = app.api.supportTickets(_state.value.filter)
            _state.update { it.copy(tickets = tickets) }
            app.support.refresh()
        } catch (e: CancellationException) {
            throw e
        } catch (e: ApiException) {
            if (e.status == 404) {
                _state.update { it.copy(unavailable = true, tickets = emptyList()) }
            } else {
                _state.update { it.copy(error = messageFor(e)) }
            }
        } catch (e: Exception) {
            _state.update { it.copy(error = messageFor(e)) }
        }
    }

    fun setFilter(filter: String?) {
        if (_state.value.filter == filter) return
        _state.update { it.copy(filter = filter) }
        loadJob?.cancel()
        loadJob = viewModelScope.launch { load() }
    }

    fun refresh() {
        viewModelScope.launch { load() }
    }

    /** A dialog was closed: its next opening starts clean. */
    fun resetDialog() {
        _state.update { it.copy(dialogBusy = false, dialogError = null) }
    }

    fun savePhones(numbers: List<String>, onSaved: (List<String>) -> Unit) {
        _state.update { it.copy(dialogBusy = true, dialogError = null) }
        viewModelScope.launch {
            try {
                val saved = app.api.setSupportContact(numbers)
                _state.update { it.copy(dialogBusy = false, phones = saved.phones) }
                onSaved(saved.phones)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(dialogBusy = false, dialogError = messageFor(e)) }
            }
        }
    }

    fun openTicket(subject: String, message: String, deviceId: String?, onCreated: (Long) -> Unit) {
        _state.update { it.copy(dialogBusy = true, dialogError = null) }
        viewModelScope.launch {
            try {
                val t = app.api.openSupportTicket(SupportTicketIn(subject.trim(), message.trim(), deviceId, BuildConfig.VERSION_NAME))
                _state.update { it.copy(dialogBusy = false) }
                onCreated(t.id)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(dialogBusy = false, dialogError = messageFor(e)) }
            }
        }
    }
}
