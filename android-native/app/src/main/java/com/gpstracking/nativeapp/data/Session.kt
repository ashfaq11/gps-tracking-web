package com.gpstracking.nativeapp.data

import android.content.Context
import com.gpstracking.core.LoginResponse
import com.gpstracking.core.User
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.json.Json

/**
 * The signed-in account: the API's bearer token and who it belongs to, kept
 * in app-private storage so the app opens signed in. Cleared on sign-out and
 * whenever the API answers 401 (expired, or the account was switched off).
 */
class Session(context: Context) {
    private val prefs = context.getSharedPreferences("session", Context.MODE_PRIVATE)
    private val json = Json { ignoreUnknownKeys = true }
    private val current = MutableStateFlow(restore())

    val user: StateFlow<User?> = current.asStateFlow()

    val token: String? get() = prefs.getString(KEY_TOKEN, null)

    fun save(login: LoginResponse) {
        prefs.edit()
            .putString(KEY_TOKEN, login.token)
            .putString(KEY_USER, json.encodeToString(User.serializer(), login.user))
            .apply()
        current.value = login.user
    }

    fun clear() {
        prefs.edit().clear().apply()
        current.value = null
    }

    private fun restore(): User? {
        if (prefs.getString(KEY_TOKEN, null) == null) return null
        val stored = prefs.getString(KEY_USER, null) ?: return null
        return runCatching { json.decodeFromString(User.serializer(), stored) }.getOrNull()
    }

    private companion object {
        const val KEY_TOKEN = "token"
        const val KEY_USER = "user"
    }
}

/** Whether vehicle alerts run in the background (the AlertService). */
class AlertsSettings(context: Context) {
    private val prefs = context.getSharedPreferences("alerts", Context.MODE_PRIVATE)
    private val state = MutableStateFlow(prefs.getBoolean(KEY, false))
    val enabled: StateFlow<Boolean> = state.asStateFlow()

    fun set(on: Boolean) {
        prefs.edit().putBoolean(KEY, on).apply()
        state.value = on
    }

    private companion object {
        const val KEY = "enabled"
    }
}
