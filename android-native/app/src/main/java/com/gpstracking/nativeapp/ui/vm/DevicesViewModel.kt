package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.ApiClient
import com.gpstracking.core.Device
import com.gpstracking.core.DeviceProfileUpdate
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
import java.time.Instant
import javax.inject.Inject

/** Everything the Devices screen shows; the fleet comes from the repository, the rest is this screen's own. */
data class DevicesState(
    val devices: List<Device> = emptyList(),
    val loadedAt: Instant? = null,
    val loading: Boolean = false,
    /** Each vehicle's overspeed limit, the server's: the same one the web shows. */
    val limits: Map<String, Int> = emptyMap(),
    /** The outcome line under each vehicle's editor. */
    val messages: Map<String, String> = emptyMap(),
    /** Vehicles whose Save is running. */
    val saving: Set<String> = emptySet(),
)

@HiltViewModel
class DevicesViewModel @Inject constructor(
    private val api: ApiClient,
    private val fleet: FleetRepository,
) : ViewModel() {
    private data class Own(
        val limits: Map<String, Int> = emptyMap(),
        val messages: Map<String, String> = emptyMap(),
        val saving: Set<String> = emptySet(),
    )

    private val own = MutableStateFlow(Own())

    val state: StateFlow<DevicesState> = combine(fleet.devices, fleet.loadedAt, fleet.loading, own) { devices, loadedAt, loading, o ->
        DevicesState(devices, loadedAt, loading, o.limits, o.messages, o.saving)
    }.stateIn(
        viewModelScope,
        SharingStarted.WhileSubscribed(5_000),
        DevicesState(fleet.devices.value, fleet.loadedAt.value, fleet.loading.value),
    )

    /** The screen opened: the fleet if it is not loaded yet, and each vehicle's speed limit. */
    fun open() {
        own.value = Own()
        viewModelScope.launch {
            if (fleet.loadedAt.value == null) fleet.refresh()
        }
        viewModelScope.launch {
            val limits = try {
                api.speedLimits().associate { it.deviceId to it.limitKmh }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                emptyMap()
            }
            own.update { it.copy(limits = limits) }
        }
    }

    /** Set a vehicle's speed limit at once; [saved] is the translated "Saved". */
    fun setSpeedLimit(deviceId: String, limit: Int, saved: String) {
        viewModelScope.launch {
            val message = try {
                api.setSpeedLimit(deviceId, limit)
                own.update { it.copy(limits = it.limits + (deviceId to limit)) }
                saved
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                messageFor(e)
            }
            own.update { it.copy(messages = it.messages + (deviceId to message)) }
        }
    }

    /** Save a vehicle's name and icon; [saved] is the translated "Saved". */
    fun save(deviceId: String, name: String, icon: String, saved: String) {
        viewModelScope.launch {
            own.update { it.copy(saving = it.saving + deviceId) }
            val message = try {
                // An empty name goes back to showing the IMEI.
                api.updateDevice(deviceId, DeviceProfileUpdate(name = name.trim(), icon = icon))
                fleet.refresh()
                saved
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                messageFor(e)
            }
            own.update { it.copy(messages = it.messages + (deviceId to message), saving = it.saving - deviceId) }
        }
    }
}
