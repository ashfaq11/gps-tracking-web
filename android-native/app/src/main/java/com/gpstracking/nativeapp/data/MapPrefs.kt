package com.gpstracking.nativeapp.data

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The basemap, all free OpenFreeMap styles (no key, no limits). AUTO is
 * Liberty by day and Dark when the phone is in dark mode.
 */
enum class MapStyle(val key: String, val fallback: String) {
    AUTO("native.map.auto", "Auto"),
    STREETS("native.map.streets", "Streets"),
    LIGHT("native.map.light", "Light"),
    DARK("native.map.dark", "Dark"),
}

class MapPrefs(context: Context) {
    private val prefs = context.getSharedPreferences("map", Context.MODE_PRIVATE)
    private val state = MutableStateFlow(
        prefs.getString(KEY, null)?.let { name -> MapStyle.entries.firstOrNull { it.name == name } } ?: MapStyle.AUTO,
    )
    val style: StateFlow<MapStyle> = state.asStateFlow()

    fun set(style: MapStyle) {
        prefs.edit().putString(KEY, style.name).apply()
        state.value = style
    }

    private companion object {
        const val KEY = "style"
    }
}
