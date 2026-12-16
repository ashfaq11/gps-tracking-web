package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.ApiClient
import com.gpstracking.core.Device
import com.gpstracking.core.User
import com.gpstracking.core.UserCreate
import com.gpstracking.core.UserUpdate
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.data.FleetRepository
import com.gpstracking.nativeapp.ui.messageFor
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

data class UsersState(
    val users: List<User>? = null,
    val devices: List<Device> = emptyList(),
    val error: String? = null,
    val saving: Boolean = false,
    val saveError: String? = null,
    /** Counts successful saves; the screen closes its form on each. */
    val savedCount: Int = 0,
)

@HiltViewModel
class UsersViewModel @Inject constructor(
    private val app: App,
    private val api: ApiClient,
    fleet: FleetRepository,
) : ViewModel() {
    private val core = MutableStateFlow(UsersState())
    val state: StateFlow<UsersState> = combine(core, fleet.devices) { s, d -> s.copy(devices = d) }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), UsersState(devices = fleet.devices.value))

    init { load() }

    private fun load() {
        viewModelScope.launch {
            val users = runCatching { api.users() }.onFailure { e -> core.update { it.copy(error = messageFor(e)) } }.getOrNull()
            core.update { it.copy(users = users ?: it.users) }
        }
    }

    /** A form opens or switches to another account: forget the last refusal. */
    fun resetForm() = core.update { it.copy(saving = false, saveError = null) }

    fun clearError() = core.update { it.copy(error = null) }

    fun createUser(body: UserCreate) = save { api.createUser(body) }

    fun updateUser(id: Long, body: UserUpdate) = save { api.updateUser(id, body) }

    private fun save(call: suspend () -> Unit) {
        core.update { it.copy(saving = true, saveError = null) }
        viewModelScope.launch {
            try {
                call()
                core.update { it.copy(error = null, savedCount = it.savedCount + 1) }
                load()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                core.update { it.copy(saveError = messageFor(e)) }
            } finally {
                core.update { it.copy(saving = false) }
            }
        }
    }

    /** Support: see the app as this account sees it, read-only, for 30 minutes. */
    fun viewAs(userId: Long, onViewing: () -> Unit) {
        viewModelScope.launch {
            runCatching { api.viewAs(userId) }
                .onSuccess {
                    app.startView(it)
                    onViewing()
                }
                .onFailure { e -> core.update { it.copy(error = messageFor(e)) } }
        }
    }
}
