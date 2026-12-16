package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.ApiClient
import com.gpstracking.core.SignupRequest
import com.gpstracking.nativeapp.data.Session
import com.gpstracking.nativeapp.ui.messageFor
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/** What the sign-up screen shows besides the text the person types. */
data class SignupState(
    val busy: Boolean = false,
    val error: String? = null,
)

@HiltViewModel
class SignupViewModel @Inject constructor(
    private val api: ApiClient,
    private val session: Session,
) : ViewModel() {
    private val _state = MutableStateFlow(SignupState())
    val state: StateFlow<SignupState> = _state.asStateFlow()

    /** A form problem found on the device (nothing was sent). */
    fun showError(message: String) {
        _state.update { it.copy(error = message) }
    }

    /** A fresh sign-up page starts without the last attempt's message. */
    fun clearError() {
        _state.update { it.copy(error = null) }
    }

    fun signUp(request: SignupRequest) {
        _state.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            try {
                session.save(api.signup(request))
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(error = messageFor(e)) }
            } finally {
                _state.update { it.copy(busy = false) }
            }
        }
    }
}
