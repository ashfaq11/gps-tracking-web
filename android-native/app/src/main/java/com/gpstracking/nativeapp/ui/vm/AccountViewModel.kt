package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.SelfUpdate
import com.gpstracking.core.User
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.ui.UiText
import com.gpstracking.nativeapp.ui.messageFor
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/** What the My account screen shows besides the text in its fields. */
data class AccountState(
    val user: User? = null,
    val profileError: String? = null,
    val passwordMessage: String? = null,
    val claimMessage: String? = null,
    /** Goes up each time a tracker was added, so the screen can empty the IMEI field. */
    val claimedCount: Int = 0,
    val deleteMessage: String? = null,
    val deleting: Boolean = false,
)

@HiltViewModel
class AccountViewModel @Inject constructor(private val app: App) : ViewModel() {
    private val _state = MutableStateFlow(AccountState(user = app.session.user.value))
    val state: StateFlow<AccountState> = _state.asStateFlow()

    init {
        viewModelScope.launch {
            app.session.user.collect { user -> _state.update { it.copy(user = user) } }
        }
    }

    fun saveProfile(fullName: String, email: String, mobile: String) {
        viewModelScope.launch {
            val error = try {
                val updated = app.api.updateMe(
                    SelfUpdate(fullName = fullName.trim(), email = email.trim().ifBlank { null }, mobile = mobile.trim().ifBlank { null }),
                )
                app.session.update(updated)
                null
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                messageFor(e)
            }
            _state.update { it.copy(profileError = error) }
        }
    }

    fun changePassword(current: String, next: String) {
        viewModelScope.launch {
            try {
                app.api.updateMe(SelfUpdate(currentPassword = current, password = next))
                // Every session ends with a password change, this one included.
                app.notices.show(UiText.t("native.account.passwordChanged", "Password changed. Please sign in again."), isError = false)
                app.fleet.clear()
                app.session.clear()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(passwordMessage = messageFor(e)) }
            }
        }
    }

    fun claimDevice(imei: String) {
        viewModelScope.launch {
            try {
                val device = app.api.claimDevice(imei)
                app.fleet.refresh()
                _state.update { it.copy(claimMessage = "${device.label} ✓", claimedCount = it.claimedCount + 1) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(claimMessage = messageFor(e)) }
            }
        }
    }

    fun deleteAccount(password: String) {
        _state.update { it.copy(deleting = true) }
        viewModelScope.launch {
            try {
                app.api.deleteMe(password)
                // The account and every session are gone: back to sign-in.
                app.fleet.clear()
                app.session.clear()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(deleteMessage = messageFor(e)) }
            } finally {
                _state.update { it.copy(deleting = false) }
            }
        }
    }
}
