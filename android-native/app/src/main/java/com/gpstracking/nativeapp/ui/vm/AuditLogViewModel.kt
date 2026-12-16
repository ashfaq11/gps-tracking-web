package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.ApiClient
import com.gpstracking.core.AuditEvent
import com.gpstracking.core.FailedLogin
import com.gpstracking.nativeapp.ui.messageFor
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

private const val AUDIT_PAGE = 50

/** The change families, each fetched as one request and merged, newest first. */
private val CHANGE_FAMILIES = listOf("user.", "subscription.", "relay.", "product.", "order.", "announcement.")

/** What each filter asks the API for; "changes" is the families above instead. */
private fun actionFor(filter: String): String? = when (filter) {
    "login" -> "login"
    "failed" -> "login_failed"
    else -> null
}

data class AuditLogState(
    val filter: String = "all",
    val entries: List<AuditEvent> = emptyList(),
    val failed: List<FailedLogin> = emptyList(),
    val total: Int = 0,
    val page: Int = 0,
    val loading: Boolean = true,
    val error: String? = null,
)

@HiltViewModel
class AuditLogViewModel @Inject constructor(private val api: ApiClient) : ViewModel() {
    private val _state = MutableStateFlow(AuditLogState())
    val state: StateFlow<AuditLogState> = _state.asStateFlow()
    private var job: Job? = null

    init {
        loadPage(1, replace = true)
        viewModelScope.launch {
            val failed = try {
                api.failedLogins(24)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                emptyList()
            }
            _state.update { it.copy(failed = failed) }
        }
    }

    fun setFilter(filter: String) {
        if (filter == _state.value.filter) return
        _state.update { it.copy(filter = filter) }
        loadPage(1, replace = true)
    }

    fun loadMore() = loadPage(_state.value.page + 1, replace = false)

    private fun loadPage(next: Int, replace: Boolean) {
        // A new filter replaces any read still in flight, as the screen's keyed effect did.
        if (replace) job?.cancel()
        val launched = viewModelScope.launch {
            _state.update { it.copy(loading = true) }
            try {
                val filter = _state.value.filter
                if (filter == "changes") {
                    val merged = coroutineScope {
                        CHANGE_FAMILIES.map { family -> async { api.auditEvents(1, AUDIT_PAGE, family).entries } }
                            .map { it.await() }
                            .flatten()
                            .sortedWith(compareByDescending<AuditEvent> { it.at }.thenByDescending { it.id })
                            .take(AUDIT_PAGE * 2)
                    }
                    _state.update { it.copy(entries = merged, total = merged.size, page = 1) }
                } else {
                    val result = api.auditEvents(next, AUDIT_PAGE, actionFor(filter))
                    _state.update {
                        it.copy(
                            entries = if (replace) result.entries else it.entries + result.entries,
                            total = result.total,
                            page = next,
                        )
                    }
                }
                _state.update { it.copy(error = null) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(error = messageFor(e)) }
            } finally {
                _state.update { it.copy(loading = false) }
            }
        }
        if (replace) job = launched
    }
}
