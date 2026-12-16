package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.DeviceProfileUpdate
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.ui.messageFor
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/** What the Settings screen shows that is not a plain app preference. */
data class SettingsState(
    /** The report of a crash on the last run, if any. */
    val crash: String? = null,
    /** The last failure of changing a vehicle's icon. */
    val iconError: String? = null,
)

@HiltViewModel
class SettingsViewModel @Inject constructor(private val app: App) : ViewModel() {
    private val _state = MutableStateFlow(SettingsState(crash = app.crashes.read()))
    val state: StateFlow<SettingsState> = _state.asStateFlow()

    fun clearCrash() {
        app.crashes.clear()
        _state.update { it.copy(crash = null) }
    }

    fun setIcon(deviceId: String, icon: String) {
        viewModelScope.launch {
            val error = try {
                app.api.updateDevice(deviceId, DeviceProfileUpdate(icon = icon))
                app.fleet.refresh()
                null
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                messageFor(e)
            }
            _state.update { it.copy(iconError = error) }
        }
    }
}
