package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.data.UpdateChecker
import com.gpstracking.nativeapp.data.UpdateInstaller
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/** What the "Check for updates" page shows. */
data class UpdatesState(
    val checking: Boolean = false,
    val outcome: UpdateChecker.Outcome? = null,
    val installStatus: UpdateInstaller.State = UpdateInstaller.State.Idle,
)

@HiltViewModel
class UpdatesViewModel @Inject constructor(private val app: App) : ViewModel() {
    private val _state = MutableStateFlow(UpdatesState(installStatus = app.installer.status.value))
    val state: StateFlow<UpdatesState> = _state.asStateFlow()

    init {
        viewModelScope.launch {
            app.installer.status.collect { status -> _state.update { it.copy(installStatus = status) } }
        }
    }

    /** Opening the page starts a check at once, unless an update is already being installed. */
    fun checkOnOpen() {
        val status = _state.value.installStatus
        val installBusy = status != UpdateInstaller.State.Idle && status != UpdateInstaller.State.NeedsPermission
        if (!installBusy) check()
    }

    fun check() {
        if (_state.value.checking) return
        _state.update { it.copy(checking = true) }
        viewModelScope.launch {
            try {
                val outcome = app.updates.checkNow()
                _state.update { it.copy(outcome = outcome) }
            } finally {
                _state.update { it.copy(checking = false) }
            }
        }
    }

    fun startInstall() {
        app.installer.start(app.updates.downloadUrl)
    }
}
