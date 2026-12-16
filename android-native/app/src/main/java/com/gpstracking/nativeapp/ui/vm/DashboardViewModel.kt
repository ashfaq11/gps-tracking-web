package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.Device
import com.gpstracking.core.Fix
import com.gpstracking.core.TripReport
import com.gpstracking.core.User
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.data.FleetRepository
import com.gpstracking.nativeapp.data.Session
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.time.Instant
import javax.inject.Inject

/** Everything the Dashboard shows: the fleet at a glance and the last 24 hours. */
data class DashboardState(
    val devices: List<Device> = emptyList(),
    val latest: Map<String, Fix> = emptyMap(),
    val loadedAt: Instant? = null,
    val report: TripReport? = null,
    val error: String? = null,
    val online: Boolean = true,
    val user: User? = null,
    val askAiEnabled: Boolean = false,
)

@HiltViewModel
class DashboardViewModel @Inject constructor(
    private val app: App,
    private val fleet: FleetRepository,
    session: Session,
) : ViewModel() {
    private val askAiEnabled = MutableStateFlow(false)

    // Asked again when the network comes back until one answer arrives: a failed first ask (opened
    // offline) used to hide the GPS AI card until the next launch.
    private var askAiKnown = false

    private val fleetState = combine(fleet.devices, fleet.latest, fleet.loadedAt, fleet.last24h, fleet.error) { devices, latest, loadedAt, report, error ->
        DashboardState(devices, latest, loadedAt, report, error)
    }

    val state: StateFlow<DashboardState> = combine(
        fleetState,
        app.network.online,
        session.user,
        askAiEnabled,
    ) { fleetPart, online, user, askAi ->
        fleetPart.copy(online = online, user = user, askAiEnabled = askAi)
    }.stateIn(
        viewModelScope,
        SharingStarted.WhileSubscribed(5_000),
        DashboardState(
            fleet.devices.value, fleet.latest.value, fleet.loadedAt.value, fleet.last24h.value, fleet.error.value,
            app.network.online.value, session.user.value, askAiEnabled.value,
        ),
    )

    /** Ask whether GPS AI is on, once the phone is online, until one answer arrives. */
    suspend fun checkAskAi() {
        if (askAiKnown || !state.value.online) return
        runCatching { app.aiEnabled() }.onSuccess {
            askAiEnabled.value = it
            askAiKnown = true
        }
    }

    /** The fleet's rule (see FleetRepository.keepFresh); suspends while the screen is in front. */
    suspend fun keepFresh(onFirstLoad: () -> Unit) = fleet.keepFresh(onFirstLoad)

    /** Today's History for the vehicle seen most recently. */
    fun prefetchToday() = fleet.prefetchToday(fleet.devices.value.map { it.deviceId }.take(1))

    fun refresh() {
        viewModelScope.launch { fleet.refresh() }
    }

    fun labelFor(deviceId: String): String = fleet.labelFor(deviceId)
}
