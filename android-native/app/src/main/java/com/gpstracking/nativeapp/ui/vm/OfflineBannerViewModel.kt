package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.nativeapp.App
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import java.time.Instant
import javax.inject.Inject

/** What the "No connection" strip needs: the phone's network, the last refresh and whether anyone is signed in. */
data class OfflineBannerState(
    val online: Boolean = true,
    val unreachable: Boolean = false,
    val loadedAt: Instant? = null,
    val signedIn: Boolean = false,
)

@HiltViewModel
class OfflineBannerViewModel @Inject constructor(app: App) : ViewModel() {
    val state: StateFlow<OfflineBannerState> = combine(
        app.network.online,
        app.fleet.unreachable,
        app.fleet.loadedAt,
        app.session.user,
    ) { online, unreachable, loadedAt, user ->
        OfflineBannerState(online, unreachable, loadedAt, user != null)
    }.stateIn(
        viewModelScope,
        SharingStarted.WhileSubscribed(5_000),
        OfflineBannerState(app.network.online.value, app.fleet.unreachable.value, app.fleet.loadedAt.value, app.session.user.value != null),
    )
}
