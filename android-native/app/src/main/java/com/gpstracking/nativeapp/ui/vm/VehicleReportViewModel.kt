package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.DeviceDriving
import com.gpstracking.core.DeviceEngineHours
import com.gpstracking.core.DeviceReport
import com.gpstracking.core.dayWindow
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.ui.messageFor
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.LocalDate
import javax.inject.Inject

/** Everything the vehicle report sheet shows; the sheet only renders it. */
data class VehicleReportState(
    val trip: DeviceReport? = null,
    val driving: DeviceDriving? = null,
    val engine: DeviceEngineHours? = null,
    val loaded: Boolean = false,
    val error: String? = null,
)

@HiltViewModel
class VehicleReportViewModel @Inject constructor(private val app: App) : ViewModel() {
    private val _state = MutableStateFlow(VehicleReportState())
    val state: StateFlow<VehicleReportState> = _state.asStateFlow()
    private var job: Job? = null

    /** The signed-in account (its switches decide which reports are loaded). */
    val user get() = app.session.user

    fun labelFor(deviceId: String): String = app.fleet.labelFor(deviceId)

    /** Loads the day's report; a new call replaces the one in flight. */
    fun load(deviceId: String, day: LocalDate, canDriving: Boolean, canEngineHours: Boolean) {
        job?.cancel()
        job = viewModelScope.launch {
            _state.update { it.copy(loaded = false, error = null) }
            try {
                val window = dayWindow(day)
                coroutineScope {
                    val t = async { app.api.tripReport(window.since, window.until) }
                    val d = async { if (canDriving) app.api.drivingReport(window.since, window.until, app.alerts.speedLimitKmh.value) else null }
                    // Engine hours is the newest report: a server that predates it must not blank the rest.
                    val e = async { if (canEngineHours) runCatching { app.api.engineHours(window.since, window.until) }.getOrNull() else null }
                    val trip = t.await().devices.firstOrNull { it.deviceId == deviceId }
                    val driving = d.await()?.devices?.firstOrNull { it.deviceId == deviceId }
                    val engine = e.await()?.devices?.firstOrNull { it.deviceId == deviceId }
                    _state.update { it.copy(trip = trip, driving = driving, engine = engine) }
                }
                _state.update { it.copy(loaded = true) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(error = messageFor(e)) }
            }
        }
    }

    /** The sheet closed: the next opening starts empty, as a fresh sheet did. */
    fun reset() {
        job?.cancel()
        _state.value = VehicleReportState()
    }
}
