package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.ApiClient
import com.gpstracking.core.ApiException
import com.gpstracking.nativeapp.data.Session
import com.gpstracking.nativeapp.ui.UiText
import com.gpstracking.nativeapp.ui.offlineMessage
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/** What the sign-in screen shows besides the text the person types. */
data class LoginState(
    val busy: Boolean = false,
    val error: String? = null,
)

@HiltViewModel
class LoginViewModel @Inject constructor(
    private val api: ApiClient,
    private val session: Session,
) : ViewModel() {
    private val _state = MutableStateFlow(LoginState())
    val state: StateFlow<LoginState> = _state.asStateFlow()

    /** A fresh sign-in page starts without the last attempt's message. */
    fun clearError() {
        _state.update { it.copy(error = null) }
    }

    fun signIn(username: String, password: String) {
        if (_state.value.busy) return
        _state.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            try {
                session.save(api.login(username, password))
            } catch (e: CancellationException) {
                throw e
            } catch (e: ApiException) {
                val message = if (e.isUnauthorized) UiText.t("native.err.login", "Wrong username or password.") else e.message
                _state.update { it.copy(error = message) }
            } catch (e: Exception) {
                _state.update { it.copy(error = offlineMessage()) }
            } finally {
                _state.update { it.copy(busy = false) }
            }
        }
    }
}
