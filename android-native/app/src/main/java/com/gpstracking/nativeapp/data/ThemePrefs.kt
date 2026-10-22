package com.gpstracking.nativeapp.data

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/** SYSTEM follows the phone's setting, and keeps following it as that changes. */
enum class ThemeMode { LIGHT, DARK, SYSTEM }

/** Light, dark or the phone's -- the web's theme button (theme.service.ts), kept across restarts. */
class ThemePrefs(context: Context) {
    private val prefs = context.getSharedPreferences("theme", Context.MODE_PRIVATE)
    private val state = MutableStateFlow(
        prefs.getString(KEY, null)?.let { name -> ThemeMode.entries.firstOrNull { it.name == name } } ?: ThemeMode.SYSTEM,
    )
    val mode: StateFlow<ThemeMode> = state.asStateFlow()

    /** Cycles light -> dark -> system, the web button's order. */
    fun next() = set(
        when (state.value) {
            ThemeMode.LIGHT -> ThemeMode.DARK
            ThemeMode.DARK -> ThemeMode.SYSTEM
            ThemeMode.SYSTEM -> ThemeMode.LIGHT
        },
    )

    fun set(mode: ThemeMode) {
        prefs.edit().putString(KEY, mode.name).apply()
        state.value = mode
    }

    private companion object {
        const val KEY = "mode"
    }
}
