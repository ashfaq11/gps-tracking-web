package com.gpstracking.nativeapp.data

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json

@Serializable
data class AlertEntry(
    val deviceId: String,
    val title: String,
    val text: String,
    val at: Long,
    /** An AlertKind name; entries saved before kinds existed were all start/stop. */
    val kind: String = "MOTION",
)

/**
 * Alerts, newest first, kept on the phone until deleted or cleared -- the native version of
 * the web app's notifications panel. Written by both the alert service and
 * the app's own live connection, so the same alert arriving from both is
 * kept once.
 */
class AlertHistory(context: Context) {
    private val prefs = context.getSharedPreferences("alert_history", Context.MODE_PRIVATE)
    private val json = Json { ignoreUnknownKeys = true }
    private val serializer = ListSerializer(AlertEntry.serializer())
    private val state = MutableStateFlow(load())

    val entries: StateFlow<List<AlertEntry>> = state.asStateFlow()

    @Synchronized
    fun add(entry: AlertEntry) {
        val current = state.value
        if (current.any { it.title == entry.title && kotlin.math.abs(it.at - entry.at) < DUPLICATE_MS }) return
        val next = (listOf(entry) + current).take(MAX)
        state.value = next
        prefs.edit().putString(KEY, json.encodeToString(serializer, next)).apply()
    }

    /** Deletes one alert. */
    @Synchronized
    fun remove(entry: AlertEntry) {
        val next = state.value.filterNot { it == entry }
        state.value = next
        prefs.edit().putString(KEY, json.encodeToString(serializer, next)).apply()
    }

    @Synchronized
    fun clear() {
        state.value = emptyList()
        prefs.edit().remove(KEY).apply()
    }

    private fun load(): List<AlertEntry> =
        prefs.getString(KEY, null)?.let { runCatching { json.decodeFromString(serializer, it) }.getOrNull() }.orEmpty()

    private companion object {
        const val KEY = "entries"
        // Kept until deleted or cleared; this only stops the store growing
        // without end (a busy fleet makes a few hundred a month).
        const val MAX = 5000
        const val DUPLICATE_MS = 120_000L
    }
}
