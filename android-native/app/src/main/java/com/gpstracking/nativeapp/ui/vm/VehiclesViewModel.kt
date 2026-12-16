package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.Device
import com.gpstracking.core.DeviceStatus
import com.gpstracking.core.Fix
import com.gpstracking.core.TripReport
import com.gpstracking.core.User
import com.gpstracking.core.todayIst
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.data.FleetRepository
import com.gpstracking.nativeapp.data.Session
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.time.Instant
import javax.inject.Inject

/** Everything the Vehicles list shows; the screen only renders it. */
data class VehiclesState(
    val devices: List<Device> = emptyList(),
    val latest: Map<String, Fix> = emptyMap(),
    val loadedAt: Instant? = null,
    val error: String? = null,
    val last24h: TripReport? = null,
    /** Vehicles with anti-theft armed. */
    val armed: Set<String> = emptySet(),
    val account: User? = null,
    /** A status picked on the Dashboard (or by the chips). */
    val statusFilter: DeviceStatus? = null,
    /** Pinned vehicles (the star on a card), per account. */
    val pinned: Set<String> = emptySet(),
)

@HiltViewModel
class VehiclesViewModel @Inject constructor(
    private val app: App,
    private val fleet: FleetRepository,
    private val session: Session,
) : ViewModel() {
    private val pinned = MutableStateFlow(app.pins.load(session.user.value?.id))

    private val fleetPart = combine(
        fleet.devices, fleet.latest, fleet.loadedAt, fleet.error, fleet.last24h,
    ) { devices, latest, loadedAt, error, last24h ->
        VehiclesState(devices, latest, loadedAt, error, last24h)
    }

    val state: StateFlow<VehiclesState> = combine(
        fleetPart,
        app.antiTheft.armed,
        session.user,
        fleet.statusFilter,
        pinned,
    ) { part, armed, account, statusFilter, pinned ->
        part.copy(armed = armed, account = account, statusFilter = statusFilter, pinned = pinned)
    }.stateIn(
        viewModelScope,
        SharingStarted.WhileSubscribed(5_000),
        VehiclesState(
            fleet.devices.value, fleet.latest.value, fleet.loadedAt.value, fleet.error.value, fleet.last24h.value,
            app.antiTheft.armed.value, session.user.value, fleet.statusFilter.value, pinned.value,
        ),
    )

    init {
        // The pins are per account: look them up again when another one signs in.
        viewModelScope.launch {
            session.user.map { it?.id }.distinctUntilChanged().drop(1).collect { pinned.value = app.pins.load(it) }
        }
    }

    /** The anti-theft and ignition-health states the cards show. */
    suspend fun loadExtras() {
        app.antiTheft.load()
        app.ignitionHealth.load()
    }

    /** The live map's rule (see FleetRepository.keepFresh); suspends while the screen is in front. */
    suspend fun keepFresh(onFirstLoad: () -> Unit) = fleet.keepFresh(onFirstLoad)

    /** Today's History for the vehicles seen most recently, so it opens ready. */
    fun prefetchToday() = fleet.prefetchToday(fleet.devices.value.map { it.deviceId })

    fun refresh() {
        viewModelScope.launch { fleet.refresh() }
    }

    fun setStatusFilter(status: DeviceStatus?) {
        fleet.statusFilter.value = status
    }

    fun togglePin(deviceId: String) {
        val next = if (deviceId in pinned.value) pinned.value - deviceId else pinned.value + deviceId
        pinned.value = next
        app.pins.save(session.user.value?.id, next)
    }

    /** Today's fixes of a vehicle that History already holds in memory (nothing is downloaded). */
    fun cachedToday(deviceId: String): List<Fix>? = fleet.cachedDay(deviceId, todayIst())
}
