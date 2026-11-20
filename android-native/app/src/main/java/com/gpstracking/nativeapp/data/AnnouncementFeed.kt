package com.gpstracking.nativeapp.data

import android.content.Context
import com.gpstracking.core.Announcement
import com.gpstracking.core.ApiClient
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The notices an admin wrote (`GET /announcements`), minus the ones this person dismissed. Info and
 * warning notices can be dismissed (remembered on this phone by id); a critical one stays until it
 * ends. A failed look keeps what is shown -- a notice is never worth an error.
 */
class AnnouncementFeed(context: Context) {
    private val prefs = context.getSharedPreferences("announcements", Context.MODE_PRIVATE)
    private var latest: List<Announcement> = emptyList()
    private var dismissed: Set<Long> = prefs.getStringSet(DISMISSED, emptySet()).orEmpty().mapNotNull { it.toLongOrNull() }.toSet()
    private val state = MutableStateFlow<List<Announcement>>(emptyList())

    /** What to show now, critical first. */
    val open: StateFlow<List<Announcement>> = state.asStateFlow()

    suspend fun refresh(api: ApiClient) {
        try {
            latest = api.announcements()
            recompute()
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            // Keep what is shown.
        }
    }

    /** "x": not this notice again on this phone. Never offered for a critical one. */
    fun dismiss(id: Long) {
        dismissed = (dismissed + id).sorted().takeLast(MAX_REMEMBERED).toSet()
        prefs.edit().putStringSet(DISMISSED, dismissed.map { it.toString() }.toSet()).apply()
        recompute()
    }

    /** Signed out: nothing of the last account stays on screen. */
    fun clear() {
        latest = emptyList()
        recompute()
    }

    private fun recompute() {
        state.value = latest.filter { it.level == "critical" || it.id !in dismissed }
    }

    private companion object {
        const val DISMISSED = "dismissed"
        const val MAX_REMEMBERED = 200
    }
}
