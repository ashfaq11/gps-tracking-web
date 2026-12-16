package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.ApiClient
import com.gpstracking.core.DeviceProfileUpdate
import com.gpstracking.core.DeviceSubscription
import com.gpstracking.core.DeviceSubscriptionUpdate
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.ui.DetailsCache
import com.gpstracking.nativeapp.ui.messageFor
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.ZoneOffset
import javax.inject.Inject

/** What the vehicle details page shows besides the live fleet data. */
data class VehicleDetailsState(
    val subscription: DeviceSubscription? = null,
    val message: String? = null,
    /** Error of the subscription end-date form. */
    val subscriptionError: String? = null,
    /** Error of the installed / SIM dates form. */
    val datesError: String? = null,
)

@HiltViewModel
class VehicleDetailsViewModel @Inject constructor(
    private val app: App,
    private val api: ApiClient,
) : ViewModel() {
    private val _state = MutableStateFlow(VehicleDetailsState())
    val state: StateFlow<VehicleDetailsState> = _state.asStateFlow()

    private var cacheKey = ""

    /** Opens the page for one vehicle: the cached subscription (5 min) or a fresh read, and the ignition health. */
    fun load(deviceId: String, userId: Long) {
        cacheKey = "$userId|$deviceId"
        val cached = DetailsCache.subscriptions[cacheKey]?.takeIf { DetailsCache.fresh(it.first) }?.second
        _state.value = VehicleDetailsState()
        if (cached != null) setSubscription(cached)
        viewModelScope.launch { app.ignitionHealth.load() }
        if (cached == null) {
            viewModelScope.launch { setSubscription(runCatching { api.subscription(deviceId) }.getOrNull()) }
        }
    }

    /** Whatever the subscription holds after an edit here is kept in the cache. */
    fun setSubscription(sub: DeviceSubscription?) {
        _state.update { it.copy(subscription = sub) }
        sub?.let { DetailsCache.subscriptions[cacheKey] = android.os.SystemClock.elapsedRealtime() to it }
    }

    fun saveProfile(deviceId: String, name: String, icon: String, savedLabel: String) {
        viewModelScope.launch {
            val message = try {
                api.updateDevice(deviceId, DeviceProfileUpdate(name = name, icon = icon))
                app.fleet.refresh()
                savedLabel
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                messageFor(e)
            }
            _state.update { it.copy(message = message) }
        }
    }

    fun setSecretCode(deviceId: String, custom: String) {
        viewModelScope.launch {
            runCatching { api.setSecretCode(deviceId, custom.ifBlank { null }) }
                .onSuccess { r ->
                    setSubscription(_state.value.subscription?.copy(secretCode = r.secretCode) ?: runCatching { api.subscription(deviceId) }.getOrNull())
                }
                .onFailure { e -> _state.update { it.copy(message = messageFor(e)) } }
        }
    }

    fun saveEndDate(deviceId: String, end: String) {
        viewModelScope.launch {
            try {
                val iso = end.takeIf { it.isNotBlank() }?.let { LocalDate.parse(it).atStartOfDay().toInstant(ZoneOffset.UTC).toString() }
                setSubscription(api.putSubscription(deviceId, DeviceSubscriptionUpdate(subscriptionEndDate = iso)))
                _state.update { it.copy(subscriptionError = null) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(subscriptionError = messageFor(e)) }
            }
        }
    }

    fun saveDates(deviceId: String, sub: DeviceSubscription, installed: String, sim: String, badDate: String) {
        viewModelScope.launch {
            val error = try {
                // Checked up front, so a typo never half-saves.
                listOf(installed, sim).filter { it.isNotBlank() }.forEach { LocalDate.parse(it) }
                setSubscription(api.setDeviceDates(deviceId, sub, installed.ifBlank { null }, sim.ifBlank { null }))
                app.fleet.refresh()
                null
            } catch (e: CancellationException) {
                throw e
            } catch (e: java.time.format.DateTimeParseException) {
                badDate
            } catch (e: Exception) {
                messageFor(e)
            }
            _state.update { it.copy(datesError = error) }
        }
    }
}
