package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.ApiClient
import com.gpstracking.core.DrivingReport
import com.gpstracking.core.EngineHoursReport
import com.gpstracking.core.TrendReport
import com.gpstracking.core.TripReport
import com.gpstracking.nativeapp.ui.ReportSpan
import com.gpstracking.nativeapp.ui.messageFor
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.Instant
import javax.inject.Inject

/** One report's load: null data while loading, an error text on failure. */
data class ReportLoad<T>(val data: T? = null, val error: String? = null)

/** A fetched export file, waiting for the screen to name it and hand it to the share sheet. */
class ExportedFile(val bytes: ByteArray, val pdf: Boolean, val since: Instant, val until: Instant)

/** Everything the Reports screens show; the screens only render it. */
data class ReportsState(
    /** The summary's trip report (null data when reports are off) and engine time. */
    val summaryTrips: ReportLoad<TripReport?> = ReportLoad(),
    val summaryEngine: ReportLoad<EngineHoursReport?> = ReportLoad(),
    val trips: ReportLoad<TripReport> = ReportLoad(),
    val engine: ReportLoad<EngineHoursReport> = ReportLoad(),
    val driving: ReportLoad<DrivingReport> = ReportLoad(),
    val trend: ReportLoad<TrendReport> = ReportLoad(),
    val exportBusy: Boolean = false,
    val exportError: String? = null,
    val exported: ExportedFile? = null,
)

@HiltViewModel
class ReportsViewModel @Inject constructor(private val api: ApiClient) : ViewModel() {
    private val _state = MutableStateFlow(ReportsState())
    val state: StateFlow<ReportsState> = _state.asStateFlow()

    private val jobs = mutableMapOf<String, Job>()

    /** Starts a fresh load into one slot, replacing (and cancelling) any earlier one for it. */
    private fun <T> load(
        slot: String,
        set: ReportsState.(ReportLoad<T>) -> ReportsState,
        fetch: suspend () -> T,
    ) {
        jobs[slot]?.cancel()
        _state.update { it.set(ReportLoad()) }
        jobs[slot] = viewModelScope.launch {
            try {
                val data = fetch()
                _state.update { it.set(ReportLoad(data = data)) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.set(ReportLoad(error = messageFor(e))) }
            }
        }
    }

    fun loadSummaryTrips(span: ReportSpan, reportsOn: Boolean) = load<TripReport?>("summaryTrips", { copy(summaryTrips = it) }) {
        if (!reportsOn) return@load null
        val (since, until) = span.window()
        api.tripReport(since, until)
    }

    /** Engine time is extra: a failure here only blanks its figure. */
    fun loadSummaryEngine(span: ReportSpan, engineHoursOn: Boolean) = load<EngineHoursReport?>("summaryEngine", { copy(summaryEngine = it) }) {
        if (!engineHoursOn) return@load null
        val (since, until) = span.window()
        api.engineHours(since, until)
    }

    fun loadTrips(span: ReportSpan) = load<TripReport>("trips", { copy(trips = it) }) {
        val (since, until) = span.window()
        api.tripReport(since, until)
    }

    fun loadEngine(span: ReportSpan) = load<EngineHoursReport>("engine", { copy(engine = it) }) {
        val (since, until) = span.window()
        api.engineHours(since, until)
    }

    fun loadDriving(span: ReportSpan, limit: Int, idleRate: Double) = load<DrivingReport>("driving", { copy(driving = it) }) {
        val (since, until) = span.window()
        api.drivingReport(since, until, limit, idleRate)
    }

    fun loadTrend() = load<TrendReport>("trend", { copy(trend = it) }) { api.trend(4) }

    /** Fetches the API's file for the span; the screen shares it once [ReportsState.exported] shows up. */
    fun export(kind: String, span: ReportSpan, extra: Map<String, String>, deviceId: String?, pdf: Boolean) {
        _state.update { it.copy(exportBusy = true, exportError = null, exported = null) }
        jobs["export"]?.cancel()
        jobs["export"] = viewModelScope.launch {
            try {
                val (since, until) = span.window()
                val bytes = api.csv(kind, since, until, if (deviceId != null) extra + ("device_id" to deviceId) else extra)
                _state.update { it.copy(exported = ExportedFile(bytes, pdf, since, until)) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(exportError = messageFor(e), exportBusy = false) }
            }
        }
    }

    /** The screen has shared the file (or failed to, with [error]). */
    fun exportDone(error: String?) {
        _state.update { it.copy(exportBusy = false, exportError = error, exported = null) }
    }

    /** The export buttons left the screen: drop any export in flight, as leaving always did. */
    fun cancelExport() {
        jobs["export"]?.cancel()
        _state.update { it.copy(exportBusy = false, exportError = null, exported = null) }
    }
}
