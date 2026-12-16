package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.AlertKind
import com.gpstracking.nativeapp.App
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import javax.inject.Inject

/** The alert preferences the settings card shows. */
data class AlertSettingsState(
    val alertsOn: Boolean,
    val kinds: Set<AlertKind>,
    val silent: Boolean,
)

@HiltViewModel
class AlertSettingsViewModel @Inject constructor(private val app: App) : ViewModel() {
    val state: StateFlow<AlertSettingsState> = combine(
        app.alerts.enabled,
        app.alerts.kinds,
        app.alerts.silent,
        ::AlertSettingsState,
    ).stateIn(
        viewModelScope,
        SharingStarted.Eagerly,
        AlertSettingsState(app.alerts.enabled.value, app.alerts.kinds.value, app.alerts.silent.value),
    )

    fun setAlertsOn(on: Boolean) = app.alerts.set(on)

    fun setSilent(on: Boolean) = app.alerts.setSilent(on)

    fun setKind(kind: AlertKind, on: Boolean) = app.alerts.setKind(kind, on)
}
