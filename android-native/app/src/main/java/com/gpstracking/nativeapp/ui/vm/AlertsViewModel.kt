package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.AlertKind
import com.gpstracking.core.AlertPage
import com.gpstracking.core.ApiClient
import com.gpstracking.core.ApiException
import com.gpstracking.core.ServerAlert
import com.gpstracking.core.dayWindow
import com.gpstracking.nativeapp.data.FleetRepository
import com.gpstracking.nativeapp.ui.messageFor
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.LocalDate
import javax.inject.Inject

/** Alerts fetched at a time; "Load more" reads the next page. */
private const val PAGE_SIZE = 50

/** Everything the notifications list shows; the screen only renders it. */
data class AlertsState(
    val entries: List<ServerAlert> = emptyList(),
    val total: Int = 0,
    val page: Int = 1,
    val loading: Boolean = true,
    val error: String? = null,
    /** The read mark when the screen opened, so what was unread stays marked. */
    val seenOnOpen: Long? = null,
    /** Alerts swiped as read on this screen (the server's mark is a high-water line, set on opening). */
    val readHere: Set<Long> = emptySet(),
    /** "Load more" is reading the next page. */
    val loadingMore: Boolean = false,
)

@HiltViewModel
class AlertsViewModel @Inject constructor(
    private val api: ApiClient,
    private val fleet: FleetRepository,
) : ViewModel() {
    private val _state = MutableStateFlow(AlertsState())
    val state: StateFlow<AlertsState> = _state.asStateFlow()

    private var seenJob: Job? = null
    private var loadJob: Job? = null
    private var moreJob: Job? = null

    /** The screen opened: start from nothing and read the unread mark. */
    fun open() {
        seenJob?.cancel()
        loadJob?.cancel()
        moreJob?.cancel()
        _state.value = AlertsState()
        seenJob = viewModelScope.launch {
            val seen = runCatching { api.alertsUnread().seenId }.getOrDefault(0L)
            _state.update { it.copy(seenOnOpen = seen) }
        }
    }

    private suspend fun fetch(day: LocalDate, filter: String?, vehicle: String?, pageNo: Int): AlertPage {
        val window = dayWindow(day)
        return api.alerts(
            since = window.since,
            until = window.until,
            kinds = AlertKind.entries.firstOrNull { it.name == filter }?.serverKinds.orEmpty(),
            deviceId = vehicle,
            page = pageNo,
            size = PAGE_SIZE,
        )
    }

    /** The first page of [day] for the filter and vehicle (null: all). */
    fun load(day: LocalDate, today: LocalDate, filter: String?, vehicle: String?) {
        loadJob?.cancel()
        loadJob = viewModelScope.launch {
            _state.update { it.copy(loading = true, error = null, entries = emptyList(), page = 1) }
            // Today, every kind, every vehicle: the view that is also kept for when there is no connection.
            val defaultView = filter == null && vehicle == null && day == today
            try {
                val first = fetch(day, filter, vehicle, 1)
                _state.update { it.copy(entries = first.entries, total = first.total) }
                if (defaultView) fleet.cacheAlerts(first.entries, first.total)
                // Looking at the newest, unfiltered: that much is read, here and on the web.
                if (filter == null && vehicle == null) first.entries.firstOrNull()?.let { fleet.markAlertsSeen(it.id) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                // The server could not be reached (not refused): the last list stays, under the offline banner.
                val saved = if (defaultView && e !is ApiException) fleet.cachedAlerts() else null
                if (saved != null) {
                    _state.update { it.copy(entries = saved.entries, total = saved.total) }
                } else {
                    _state.update { it.copy(error = messageFor(e)) }
                }
            }
            _state.update { it.copy(loading = false) }
        }
    }

    /** "Load more": the next page, without the alerts already shown. */
    fun loadMore(day: LocalDate, filter: String?, vehicle: String?) {
        moreJob?.cancel()
        moreJob = viewModelScope.launch {
            _state.update { it.copy(loadingMore = true) }
            try {
                val next = fetch(day, filter, vehicle, _state.value.page + 1)
                _state.update { s ->
                    s.copy(
                        entries = s.entries + next.entries.filter { n -> s.entries.none { it.id == n.id } },
                        page = s.page + 1,
                    )
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(error = messageFor(e)) }
            }
            _state.update { it.copy(loadingMore = false) }
        }
    }

    /** Swiped as read: the highlight goes, the alert stays (alerts are never deleted). */
    fun markRead(id: Long) {
        _state.update { it.copy(readHere = it.readHere + id) }
    }
}
