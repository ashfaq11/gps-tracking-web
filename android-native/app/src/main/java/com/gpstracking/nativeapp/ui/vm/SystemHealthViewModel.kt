package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.ApiClient
import com.gpstracking.core.SlowReport
import com.gpstracking.core.SystemHealth
import com.gpstracking.core.UsageReport
import com.gpstracking.nativeapp.ui.messageFor
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/** Everything the System health screen shows; the screen only renders it. */
data class SystemHealthState(
    val health: SystemHealth? = null,
    val usage: UsageReport? = null,
    val slow: SlowReport? = null,
    val error: String? = null,
)

@HiltViewModel
class SystemHealthViewModel @Inject constructor(private val api: ApiClient) : ViewModel() {
    private val _state = MutableStateFlow(SystemHealthState())
    val state: StateFlow<SystemHealthState> = _state.asStateFlow()

    init { reload() }

    fun reload() {
        viewModelScope.launch {
            _state.update { it.copy(error = null) }
            try {
                val health = api.systemHealth()
                _state.update { it.copy(health = health) }
                val usage = runCatching { api.systemUsage() }.getOrNull()
                // Nice to have: a failure here must not spoil the rest of the page.
                val slow = runCatching { api.systemSlow() }.getOrNull()
                _state.update { it.copy(usage = usage, slow = slow) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(error = messageFor(e)) }
            }
        }
    }
}
