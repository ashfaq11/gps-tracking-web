package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.ApiClient
import com.gpstracking.core.ApiException
import com.gpstracking.core.DayTimeline
import com.gpstracking.core.DeviceReport
import com.gpstracking.core.IST
import com.gpstracking.core.dayWindow
import com.gpstracking.core.todayIst
import com.gpstracking.nativeapp.data.FleetRepository
import com.gpstracking.nativeapp.data.Session
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.LocalDate
import javax.inject.Inject

/**
 * Every vehicle's trip report for one IST day. A past day never changes: kept for the app's
 * lifetime, per account, so the week strip costs one request (today) after the first visit and
 * switching vehicle costs none.
 */
internal object HistoryDays {
    val reports = HashMap<String, Map<String, DeviceReport>>()
}

internal suspend fun loadDayReports(api: ApiClient, session: Session, day: LocalDate): Map<String, DeviceReport> {
    val key = "${session.user.value?.id ?: 0}|$day"
    HistoryDays.reports[key]?.takeIf { day != todayIst() }?.let { return it }
    val w = dayWindow(day)
    return api.tripReport(w.since, w.until).devices.associateBy { it.deviceId }.also { HistoryDays.reports[key] = it }
}

/** Everything the History screen loads; the screen only renders it. */
data class HistoryState(
    /** The last 7 days' reports (the week strip). */
    val week: Map<LocalDate, Map<String, DeviceReport>> = emptyMap(),
    /** The picked vehicle's report for the picked day. */
    val picked: DeviceReport? = null,
    /** The picked day's trips, halts and figures: the server's one calculation. */
    val timeline: DayTimeline? = null,
    val timelineFailed: Boolean = false,
    /** The picked day's positions: the route preview. */
    val view: FleetRepository.DayView? = null,
    val viewFailed: Boolean = false,
)

@HiltViewModel
class HistoryViewModel @Inject constructor(
    private val api: ApiClient,
    private val fleet: FleetRepository,
    private val session: Session,
) : ViewModel() {
    private val _state = MutableStateFlow(HistoryState())
    val state: StateFlow<HistoryState> = _state.asStateFlow()

    private var weekJob: Job? = null
    private var pickedJob: Job? = null
    private var timelineJob: Job? = null
    private var viewJob: Job? = null

    /** The screen opened: start from nothing and read the week strip. */
    fun loadWeek(today: LocalDate) {
        weekJob?.cancel()
        pickedJob?.cancel()
        timelineJob?.cancel()
        viewJob?.cancel()
        _state.value = HistoryState()
        weekJob = viewModelScope.launch {
            val days = (6 downTo 0).map { today.minusDays(it.toLong()) }
            val week = runCatching {
                // One request for the whole strip; an older server without it (404) gets one per day.
                val batch = try {
                    api.dailyReports(7).days.takeIf { it.size == 7 }
                } catch (e: CancellationException) {
                    throw e
                } catch (e: ApiException) {
                    if (e.status == 404) null else throw e
                }
                if (batch != null) {
                    val user = session.user.value?.id ?: 0
                    days.zip(batch).associate { (d, report) ->
                        val byDevice = report.devices.associateBy { it.deviceId }
                        HistoryDays.reports["$user|$d"] = byDevice
                        d to byDevice
                    }
                } else {
                    coroutineScope { days.map { d -> async { d to loadDayReports(api, session, d) } }.awaitAll().toMap() }
                }
            }.getOrDefault(emptyMap())
            _state.update { it.copy(week = week) }
        }
    }

    /** Refresh re-reads today's figures (a past day never changes; see [loadDayReports]). */
    fun loadPicked(day: LocalDate, vehicle: String?, refreshTick: Int) {
        pickedJob?.cancel()
        val id = vehicle ?: return
        pickedJob = viewModelScope.launch {
            val cached = _state.value.week[day].takeUnless { refreshTick > 0 && day == todayIst() }
            val picked = cached?.get(id) ?: runCatching { loadDayReports(api, session, day)[id] }.getOrNull()
            _state.update { it.copy(picked = picked) }
        }
    }

    fun loadTimeline(day: LocalDate, vehicle: String?) {
        timelineJob?.cancel()
        _state.update { it.copy(timeline = null, timelineFailed = false) }
        val id = vehicle ?: return
        timelineJob = viewModelScope.launch {
            val w = dayWindow(day)
            try {
                val timeline = api.dayTimeline(id, w.since, day.plusDays(1).atStartOfDay(IST).toInstant())
                _state.update { it.copy(timeline = timeline) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(timelineFailed = true) }
            }
        }
    }

    fun loadView(day: LocalDate, vehicle: String?) {
        viewJob?.cancel()
        _state.update { it.copy(view = null, viewFailed = false) }
        val id = vehicle ?: return
        viewJob = viewModelScope.launch {
            try {
                val view = fleet.dayView(id, day)
                _state.update { it.copy(view = view) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(viewFailed = true) }
            }
        }
    }
}
