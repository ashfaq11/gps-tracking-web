package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.Device
import com.gpstracking.core.Fix
import com.gpstracking.core.TripReport
import com.gpstracking.nativeapp.data.FleetRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import javax.inject.Inject

/** What Driver mode shows: the fleet's live positions, its devices and the last 24 hours' report. */
data class DriverModeState(
    val latest: Map<String, Fix>,
    val devices: List<Device>,
    val today: TripReport?,
)

@HiltViewModel
class DriverModeViewModel @Inject constructor(private val fleet: FleetRepository) : ViewModel() {
    val state: StateFlow<DriverModeState> = combine(fleet.latest, fleet.devices, fleet.last24h, ::DriverModeState)
        .stateIn(
            viewModelScope,
            SharingStarted.Eagerly,
            DriverModeState(fleet.latest.value, fleet.devices.value, fleet.last24h.value),
        )

    /** Follow this vehicle in real time (null: stop following). */
    fun setFocus(deviceId: String?) = fleet.setFocus(deviceId)

    suspend fun refreshLast24h() = fleet.refreshLast24h()
}
