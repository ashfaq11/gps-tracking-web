package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.Announcement
import com.gpstracking.core.AnnouncementIn
import com.gpstracking.core.ApiClient
import com.gpstracking.core.User
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.ui.messageFor
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

data class AnnouncementsState(
    val notices: List<Announcement> = emptyList(),
    val loading: Boolean = true,
    val publishing: Boolean = false,
    val error: String? = null,
    val formError: String? = null,
    val accounts: List<User> = emptyList(),
    val accountsError: String? = null,
)

@HiltViewModel
class AnnouncementsViewModel @Inject constructor(
    private val app: App,
    private val api: ApiClient,
) : ViewModel() {
    private val _state = MutableStateFlow(AnnouncementsState())
    val state: StateFlow<AnnouncementsState> = _state.asStateFlow()

    init { viewModelScope.launch { load() } }

    private suspend fun load() {
        _state.update { it.copy(loading = true) }
        try {
            val notices = api.allAnnouncements()
            _state.update { it.copy(notices = notices, error = null) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _state.update { it.copy(error = messageFor(e)) }
        } finally {
            _state.update { it.copy(loading = false) }
        }
    }

    /** The account list is fetched the first time "Chosen accounts" is picked. */
    fun loadAccounts() {
        if (_state.value.accounts.isNotEmpty()) return
        viewModelScope.launch {
            try {
                val accounts = api.users().filter { it.isActive }.sortedBy { it.username.lowercase() }
                _state.update { it.copy(accounts = accounts, accountsError = null) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(accountsError = messageFor(e)) }
            }
        }
    }

    fun end(notice: Announcement) {
        viewModelScope.launch {
            try {
                api.endAnnouncement(notice.id)
                app.announcements.refresh(api)
                load()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(error = messageFor(e)) }
            }
        }
    }

    /** Publishes; [onPublished] runs once the server took it, so the screen can clear its form. */
    fun publish(body: AnnouncementIn, onPublished: () -> Unit) {
        _state.update { it.copy(publishing = true, formError = null) }
        viewModelScope.launch {
            try {
                api.createAnnouncement(body)
                onPublished()
                app.announcements.refresh(api)
                load()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(formError = messageFor(e)) }
            } finally {
                _state.update { it.copy(publishing = false) }
            }
        }
    }
}
