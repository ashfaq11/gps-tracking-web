package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.User
import com.gpstracking.nativeapp.App
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import javax.inject.Inject

/** What the More menu shows: who is signed in, the unread counts and whether GPS AI is on. */
data class MoreState(
    val user: User? = null,
    val unreadAlerts: Int = 0,
    val supportUnread: Int = 0,
    val askAiEnabled: Boolean = false,
)

@HiltViewModel
class MoreViewModel @Inject constructor(private val app: App) : ViewModel() {
    private val askAiEnabled = MutableStateFlow(false)

    val state: StateFlow<MoreState> = combine(
        app.session.user,
        app.fleet.unreadAlerts,
        app.support.unread,
        askAiEnabled,
    ) { user, unread, supportUnread, askAi ->
        MoreState(user, unread, supportUnread, askAi)
    }.stateIn(
        viewModelScope,
        SharingStarted.WhileSubscribed(5_000),
        MoreState(app.session.user.value, app.fleet.unreadAlerts.value, app.support.unread.value, askAiEnabled.value),
    )

    suspend fun refreshSupport() = app.support.refresh()

    /** Asked again whenever the signed-in account changes. */
    suspend fun refreshAskAi() {
        askAiEnabled.value = try {
            app.aiEnabled()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            false
        }
    }

    fun showTour() = app.tour.show()

    fun signOut() = app.signOut()
}
