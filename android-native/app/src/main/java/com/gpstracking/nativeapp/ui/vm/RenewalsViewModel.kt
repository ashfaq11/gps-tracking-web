package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.ApiClient
import com.gpstracking.core.Device
import com.gpstracking.nativeapp.ui.messageFor
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/** Renewals: the account's vehicles (null until the first answer) and the chosen window in days. */
data class RenewalsState(
    val devices: List<Device>? = null,
    val error: String? = null,
    val window: Int = 30,
)

@HiltViewModel
class RenewalsViewModel @Inject constructor(private val api: ApiClient) : ViewModel() {
    private val _state = MutableStateFlow(RenewalsState())
    val state: StateFlow<RenewalsState> = _state.asStateFlow()

    /** The screen opened: start from the skeleton and load. */
    fun open() {
        _state.value = RenewalsState()
        load()
    }

    fun load() {
        viewModelScope.launch {
            _state.update { it.copy(error = null) }
            try {
                val devices = api.devices()
                _state.update { it.copy(devices = devices) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(error = messageFor(e)) }
            }
        }
    }

    fun setWindow(days: Int) = _state.update { it.copy(window = days) }
}
