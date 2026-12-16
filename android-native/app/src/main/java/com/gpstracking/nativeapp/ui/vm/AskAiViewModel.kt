package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.ApiException
import com.gpstracking.core.AskTurn
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.ui.UiText
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

data class AiChatMessage(val fromUser: Boolean, val text: String)

/** What the GPS AI chat shows besides the text being typed. */
data class AskAiState(
    /** Null while the server is asked whether GPS AI is on for this account. */
    val enabled: Boolean? = null,
    val messages: List<AiChatMessage> = emptyList(),
    val sending: Boolean = false,
    val error: String? = null,
)

@HiltViewModel
class AskAiViewModel @Inject constructor(private val app: App) : ViewModel() {
    private val _state = MutableStateFlow(AskAiState())
    val state: StateFlow<AskAiState> = _state.asStateFlow()

    init {
        viewModelScope.launch {
            val enabled = runCatching { app.aiEnabled() }.getOrDefault(false)
            _state.update { it.copy(enabled = enabled) }
        }
    }

    /** A new question from the person: added to the chat, then answered. */
    fun ask(question: String) {
        val current = _state.value
        if (current.sending || question.isBlank()) return
        _state.update { it.copy(messages = it.messages + AiChatMessage(true, question), sending = true, error = null) }
        answer(question, current.messages)
    }

    /** The last question again, after a failure; it is already in the chat. */
    fun retry() {
        val current = _state.value
        val last = current.messages.lastOrNull()?.takeIf { it.fromUser }?.text ?: return
        if (current.sending || last.isBlank()) return
        _state.update { it.copy(sending = true, error = null) }
        answer(last, current.messages.dropLast(1))
    }

    private fun answer(question: String, history: List<AiChatMessage>) {
        viewModelScope.launch {
            try {
                val turns = history.takeLast(10).map { AskTurn(if (it.fromUser) "user" else "model", it.text) }
                val answer = app.api.askAi(question, turns)
                _state.update { it.copy(messages = it.messages + AiChatMessage(false, answer.answer)) }
            } catch (failure: CancellationException) {
                throw failure
            } catch (failure: Exception) {
                val limitText = UiText.t("native.ai.limit", "GPS AI has reached its free limit for now. Please try again in a little while.")
                val failedText = UiText.t("ai.failed", "Could not get an answer. Try again shortly.")
                val message = when {
                    // The free Gemini tier is used up (both models busy or out of quota).
                    failure is ApiException && failure.status == 503 -> limitText
                    // Our own per-account / everyone limits: the server's message says how long to wait.
                    failure is ApiException && failure.status == 429 -> failure.message?.takeIf { it.isNotBlank() } ?: limitText
                    failure is ApiException -> failure.message?.takeIf { it.isNotBlank() } ?: failedText
                    else -> failedText
                }
                _state.update { it.copy(error = message) }
            } finally {
                _state.update { it.copy(sending = false) }
            }
        }
    }
}
