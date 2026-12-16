package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.ApiClient
import com.gpstracking.core.ApiException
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
 * Past days' fleet distance never changes: kept for the app's lifetime, per account, so the
 * chart costs one request (today) after the first visit.
 */
private object WeekDistanceCache {
    val days = HashMap<String, Double>()
    val weeks = HashMap<String, Double>()
}

class WeekDistance(val days: List<Pair<LocalDate, Double>>, val previousWeekKm: Double?)

/** The Dashboard's "Distance, last 7 days" card. */
data class WeekDistanceState(
    val week: WeekDistance? = null,
    val failed: Boolean = false,
)

@HiltViewModel
class WeekDistanceViewModel @Inject constructor(
    private val api: ApiClient,
    private val fleet: FleetRepository,
    private val session: Session,
) : ViewModel() {
    private val _state = MutableStateFlow(WeekDistanceState())
    val state: StateFlow<WeekDistanceState> = _state.asStateFlow()

    private var job: Job? = null

    /** The card came on screen: start from the skeleton and load. */
    fun open() {
        job?.cancel()
        _state.value = WeekDistanceState()
        job = viewModelScope.launch {
            try {
                val week = loadWeek()
                _state.update { it.copy(week = week) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(failed = true) }
            }
        }
    }

    /** Fleet km per IST day for the last 7 days (today last), and the 7 days before them in total. */
    private suspend fun loadWeek(): WeekDistance {
        // One request for the whole chart; an older server without it (404) gets the per-day requests below.
        val user = session.user.value?.id ?: 0L
        val batch = try {
            api.dailyDistance(7)
        } catch (e: CancellationException) {
            throw e
        } catch (e: ApiException) {
            if (e.status == 404) null else throw e
        }
        if (batch != null && batch.days.size == 7) {
            val days = batch.days.map { java.time.LocalDate.parse(it.day) to it.distanceKm }
            days.forEach { (d, km) -> if (d != todayIst()) WeekDistanceCache.days["$user|$d"] = km }
            return WeekDistance(days, batch.previousKm)
        }
        return loadWeekByDay()
    }

    private suspend fun loadWeekByDay(): WeekDistance = coroutineScope {
        val user = session.user.value?.id ?: 0L
        val today = todayIst()
        val dates = (6 downTo 0).map { today.minusDays(it.toLong()) }
        val km = dates.map { day ->
            async {
                val key = "$user|$day"
                // Today's figure is the one the Dashboard's tiles already loaded (at most 50 s old).
                val shared = if (day == today) fleet.todayReport()?.totals?.distanceKm else null
                shared ?: WeekDistanceCache.days[key]?.takeIf { day != today } ?: run {
                    val w = dayWindow(day)
                    api.tripReport(w.since, w.until).totals.distanceKm.also { WeekDistanceCache.days[key] = it }
                }
            }
        }
        val previous = async {
            val key = "$user|${today.minusDays(7)}"
            WeekDistanceCache.weeks[key] ?: runCatching {
                val since = dayWindow(today.minusDays(13)).since
                val until = dayWindow(today.minusDays(7)).since
                api.tripReport(since, until).totals.distanceKm
            }.getOrNull()?.also { WeekDistanceCache.weeks[key] = it }
        }
        WeekDistance(dates.zip(km.awaitAll()), previous.await())
    }
}
