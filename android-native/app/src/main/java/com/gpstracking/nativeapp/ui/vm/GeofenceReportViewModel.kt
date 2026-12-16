package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.ApiClient
import com.gpstracking.core.GeofenceEvent
import com.gpstracking.core.GeofenceReport
import com.gpstracking.nativeapp.ui.ReportSpan
import com.gpstracking.nativeapp.ui.messageFor
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

/** The geofence report: the period's figures and its newest crossings. */
data class GeofenceReportState(
    val data: Pair<GeofenceReport, List<GeofenceEvent>>? = null,
    val error: String? = null,
)

@HiltViewModel
class GeofenceReportViewModel @Inject constructor(private val api: ApiClient) : ViewModel() {
    private val _state = MutableStateFlow(GeofenceReportState())
    val state: StateFlow<GeofenceReportState> = _state.asStateFlow()

    private var job: Job? = null

    fun load(span: ReportSpan, deviceId: String?, crossings: Int) {
        job?.cancel()
        _state.value = GeofenceReportState()
        job = viewModelScope.launch {
            try {
                val (since, until) = span.window()
                val data = coroutineScope {
                    val report = async { api.geofenceReport(since, until, deviceId) }
                    val events = async { api.geofenceEvents(since, until, crossings, deviceId) }
                    report.await() to events.await()
                }
                _state.value = GeofenceReportState(data = data)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.value = GeofenceReportState(error = messageFor(e))
            }
        }
    }
}
