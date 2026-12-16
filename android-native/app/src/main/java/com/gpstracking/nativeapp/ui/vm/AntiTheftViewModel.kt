package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.nativeapp.App
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import javax.inject.Inject

/** What the anti-theft switch of one vehicle shows. */
data class AntiTheftUiState(
    val available: Boolean = false,
    /** Ids of the armed vehicles. */
    val armed: Set<String> = emptySet(),
    /** Ignition wire health per vehicle; a vehicle absent from it is healthy. */
    val problems: Map<String, String> = emptyMap(),
    val busy: Boolean = false,
    val failed: Boolean = false,
)

@HiltViewModel
class AntiTheftViewModel @Inject constructor(private val app: App) : ViewModel() {
    private data class Local(val busy: Boolean = false, val failed: Boolean = false)

    private val local = MutableStateFlow(Local())

    val state: StateFlow<AntiTheftUiState> = combine(
        app.antiTheft.available,
        app.antiTheft.armed,
        app.ignitionHealth.problems,
        local,
    ) { available, armed, problems, l -> AntiTheftUiState(available, armed, problems, l.busy, l.failed) }
        .stateIn(
            viewModelScope,
            SharingStarted.WhileSubscribed(5_000),
            AntiTheftUiState(
                app.antiTheft.available.value,
                app.antiTheft.armed.value,
                app.ignitionHealth.problems.value,
            ),
        )

    /** Opens the section for a vehicle: starts clean and reads the armed list (at most every 5 minutes). */
    fun load() {
        local.value = Local()
        viewModelScope.launch { app.antiTheft.load() }
    }

    fun change(deviceId: String, on: Boolean) {
        local.value = Local(busy = true, failed = false)
        viewModelScope.launch {
            val ok = app.antiTheft.set(deviceId, on)
            local.value = Local(busy = false, failed = !ok)
        }
    }
}
