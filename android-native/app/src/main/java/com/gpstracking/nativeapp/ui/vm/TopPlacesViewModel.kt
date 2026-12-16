package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.ApiClient
import com.gpstracking.core.ApiException
import com.gpstracking.core.TopPlace
import com.gpstracking.nativeapp.data.Session
import com.gpstracking.nativeapp.ui.DetailsCache
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/** Top places of one vehicle; `places` is null while loading. */
data class TopPlacesState(
    val days: Int = 14,
    val places: List<TopPlace>? = null,
    /** False on an older server (404): the section shows nothing. */
    val available: Boolean = true,
)

@HiltViewModel
class TopPlacesViewModel @Inject constructor(
    private val api: ApiClient,
    private val session: Session,
) : ViewModel() {
    private val _state = MutableStateFlow(TopPlacesState())
    val state: StateFlow<TopPlacesState> = _state.asStateFlow()

    private var job: Job? = null

    /** Opens the section for a vehicle with the default period. */
    fun open(deviceId: String) {
        _state.value = TopPlacesState()
        fetch(deviceId, _state.value.days)
    }

    fun setDays(deviceId: String, days: Int) {
        _state.update { it.copy(days = days) }
        fetch(deviceId, days)
    }

    private fun fetch(deviceId: String, days: Int) {
        job?.cancel()
        job = viewModelScope.launch {
            val user = session.user.value?.id ?: 0L
            val key = "$user|$deviceId|$days"
            DetailsCache.topPlaces[key]?.takeIf { DetailsCache.fresh(it.first, 10 * 60_000L) }?.let { cached ->
                _state.update { it.copy(places = cached.second) }
                return@launch
            }
            _state.update { it.copy(places = null) }
            try {
                val places = api.topPlaces(deviceId, days).also { DetailsCache.topPlaces[key] = android.os.SystemClock.elapsedRealtime() to it }
                _state.update { it.copy(places = places) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: ApiException) {
                _state.update { it.copy(available = if (e.status == 404) false else it.available, places = emptyList()) }
            } catch (e: Exception) {
                _state.update { it.copy(places = emptyList()) }
            }
        }
    }
}
