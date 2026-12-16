package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.ApiClient
import com.gpstracking.core.ApiException
import com.gpstracking.core.RelayState
import com.gpstracking.nativeapp.ui.messageFor
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/** The engine cut-off section of the details page (admin). */
data class EngineState(
    val relay: RelayState? = null,
    val error: String? = null,
    /** "cut" or "restore" while waiting for a yes, else null. */
    val confirm: String? = null,
    /** A cut asks for the admin's own password, every time. */
    val password: String = "",
)

@HiltViewModel
class EngineViewModel @Inject constructor(private val api: ApiClient) : ViewModel() {
    private val _state = MutableStateFlow(EngineState())
    val state: StateFlow<EngineState> = _state.asStateFlow()

    /** Opens the section for a vehicle: starts clean and reads the relay. */
    fun load(deviceId: String) {
        _state.value = EngineState()
        viewModelScope.launch { read(deviceId) }
    }

    private suspend fun read(deviceId: String) {
        val relay = try {
            api.relay(deviceId)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _state.update { it.copy(error = messageFor(e)) }
            null
        }
        _state.update { it.copy(relay = relay) }
    }

    fun setEnabled(deviceId: String, on: Boolean) {
        viewModelScope.launch {
            runCatching { api.setRelayEnabled(deviceId, on) }
                .onSuccess { r -> _state.update { it.copy(relay = r) } }
                .onFailure { e -> _state.update { it.copy(error = messageFor(e)) } }
        }
    }

    fun askCut() { _state.update { it.copy(password = "", error = null, confirm = "cut") } }

    fun askRestore() { _state.update { it.copy(confirm = "restore") } }

    fun cancelConfirm() { _state.update { it.copy(confirm = null) } }

    fun setPassword(value: String) { _state.update { it.copy(password = value) } }

    fun confirm(deviceId: String, action: String, passwordNeeded: String) {
        if (action == "cut" && _state.value.password.isEmpty()) {
            _state.update { it.copy(error = passwordNeeded) }
            return
        }
        val typed = _state.value.password
        viewModelScope.launch {
            val sent = runCatching { api.sendRelay(deviceId, action, typed.takeIf { action == "cut" }) }
            // A wrong password leaves the prompt open to try again; anything else closes it.
            val wrongPassword = action == "cut" && (sent.exceptionOrNull() as? ApiException)?.status == 403
            sent.onFailure { e -> _state.update { it.copy(error = messageFor(e)) } }.onSuccess { _state.update { it.copy(error = null) } }
            if (!wrongPassword) _state.update { it.copy(confirm = null, password = "") }
            read(deviceId)
        }
    }
}
