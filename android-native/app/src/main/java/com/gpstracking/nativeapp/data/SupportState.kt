package com.gpstracking.nativeapp.data

import com.gpstracking.core.ApiClient
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * How many support tickets have something this account has not read, for the badge on More > Support. Read
 * from the foreground only (with the app's "I'm open" tick and when a thread is read); an older server (404)
 * or any failure leaves the count where it was.
 */
class SupportState(private val api: ApiClient) {
    private val unreadState = MutableStateFlow(0)
    val unread: StateFlow<Int> = unreadState.asStateFlow()

    suspend fun refresh() {
        try {
            unreadState.value = api.supportUnread()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            // not worth telling anyone: the count stays as it was
        }
    }

    fun clear() {
        unreadState.value = 0
    }
}
