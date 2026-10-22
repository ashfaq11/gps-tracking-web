package com.gpstracking.nativeapp.data

import android.content.Context
import com.gpstracking.core.AlertKind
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

    /** The account as the server has it now -- after an admin changed it, say. */
    fun update(user: User) {
        if (current.value?.id != user.id || prefs.getString(KEY_TOKEN, null) == null) return
        prefs.edit().putString(KEY_USER, json.encodeToString(User.serializer(), user)).apply()
        current.value = user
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

/**
 * Alert preferences: whether alerts run in the background (the
 * AlertService), which kinds are announced, the overspeed limit, and when
 * the notifications screen was last opened (for the unread badge).
 */
class AlertsSettings(context: Context) {
    private val prefs = context.getSharedPreferences("alerts", Context.MODE_PRIVATE)
    private val state = MutableStateFlow(prefs.getBoolean(KEY, false))
    private val kindsState = MutableStateFlow(loadKinds())
    private val limitState = MutableStateFlow(prefs.getInt(KEY_LIMIT, 80))
    private val seenState = MutableStateFlow(prefs.getLong(KEY_SEEN, 0L))

    val enabled: StateFlow<Boolean> = state.asStateFlow()
    val kinds: StateFlow<Set<AlertKind>> = kindsState.asStateFlow()
    val speedLimitKmh: StateFlow<Int> = limitState.asStateFlow()

    /** Epoch millis of the newest alert the user has seen. */
    val lastSeenAt: StateFlow<Long> = seenState.asStateFlow()

    fun set(on: Boolean) {
        prefs.edit().putBoolean(KEY, on).apply()
        state.value = on
    }

    fun setKind(kind: AlertKind, on: Boolean) {
        val next = if (on) kindsState.value + kind else kindsState.value - kind
        prefs.edit().putStringSet(KEY_KINDS, next.map { it.name }.toSet()).apply()
        kindsState.value = next
    }

    fun setSpeedLimit(kmh: Int) {
        prefs.edit().putInt(KEY_LIMIT, kmh).apply()
        limitState.value = kmh
    }

    fun markSeen(at: Long) {
        if (at <= seenState.value) return
        prefs.edit().putLong(KEY_SEEN, at).apply()
        seenState.value = at
    }

    fun wants(kind: AlertKind): Boolean = kind in kindsState.value

    // Every kind on by default, so an upgrade keeps the alerts it had.
    private fun loadKinds(): Set<AlertKind> =
        prefs.getStringSet(KEY_KINDS, null)
            ?.mapNotNull { name -> AlertKind.entries.firstOrNull { it.name == name } }?.toSet()
            ?: AlertKind.entries.toSet()

    private companion object {
        const val KEY = "enabled"
        const val KEY_KINDS = "kinds"
        const val KEY_LIMIT = "speed_limit_kmh"
        const val KEY_SEEN = "last_seen_at"
    }
}
