package com.gpstracking.nativeapp.data

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The first-run tour: a short intro shown once per account on this phone, after its first sign-in, and
 * again from Settings ("Show the tour again"). "Seen" is kept per user id, so it never comes back by itself
 * and a second account on the same phone gets its own.
 */
class TourPrefs(context: Context) {
    private val prefs = context.getSharedPreferences("tour", Context.MODE_PRIVATE)
    private val openState = MutableStateFlow(false)

    /** The tour is on screen. */
    val open: StateFlow<Boolean> = openState.asStateFlow()
    private var shownThisRun = false

    /** Opens it for an account that has not seen it; called as soon as someone is signed in. */
    fun openIfFirstRun(userId: Long?) {
        if (userId == null || shownThisRun || prefs.getBoolean(key(userId), false)) return
        shownThisRun = true
        openState.value = true
    }

    /** From Settings. */
    fun show() {
        openState.value = true
    }

    /** Done or Skip: it is seen either way. */
    fun close(userId: Long?) {
        if (userId != null) prefs.edit().putBoolean(key(userId), true).apply()
        openState.value = false
    }

    private fun key(userId: Long) = "seen.$userId"
}
