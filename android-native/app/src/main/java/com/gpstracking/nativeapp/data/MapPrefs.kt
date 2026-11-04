package com.gpstracking.nativeapp.data

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/** How maps are drawn: MapLibre vector maps (default), or Leaflet-style raster tiles. */
enum class MapEngine(val key: String, val fallback: String) {
    MAPLIBRE("native.map.engine.maplibre", "MapLibre (vector)"),
    LEAFLET("native.map.engine.leaflet", "Leaflet (classic tiles)"),
}

/**
 * The basemap. MapLibre ones are free OpenFreeMap vector styles (AUTO is
 * Liberty by day, Dark in dark mode). Leaflet ones are the web dashboard's
 * Leaflet basemaps, as raster tiles: Esri light/dark and
 * satellite imagery, OpenTopoMap -- all free, no key.
 */
enum class MapStyle(val key: String, val fallback: String, val engine: MapEngine) {
    AUTO("native.map.auto", "Auto", MapEngine.MAPLIBRE),
    STREETS("native.map.streets", "Streets", MapEngine.MAPLIBRE),
    LIGHT("native.map.light", "Light", MapEngine.MAPLIBRE),
    DARK("native.map.dark", "Dark", MapEngine.MAPLIBRE),
    ESRI_LIGHT("native.map.light", "Light", MapEngine.LEAFLET),
    ESRI_DARK("native.map.dark", "Dark", MapEngine.LEAFLET),
    SATELLITE("native.map.satellite", "Satellite", MapEngine.LEAFLET),
    TERRAIN("native.map.terrain", "Terrain", MapEngine.LEAFLET),
}

class MapPrefs(context: Context) {
    private val prefs = context.getSharedPreferences("map", Context.MODE_PRIVATE)
    private val extrasState = MutableStateFlow(prefs.getBoolean(EXTRAS_KEY, false))
    private val state = MutableStateFlow(
        // OpenFreeMap Streets by default, as on the web: free with no key and no limits, meant for
        // apps. OpenStreetMap's own raster tiles are not offered: their usage
        // policy asks a widely installed app not to use them. The Leaflet
        // maps (satellite, terrain, Esri) are fair-use tiles, so they are
        // hidden until switched on in Settings.
        prefs.getString(KEY, null)
            ?.let { name -> MapStyle.entries.firstOrNull { it.name == name } }
            ?.takeIf { extrasState.value || it.engine == MapEngine.MAPLIBRE }
            ?: MapStyle.STREETS,
    )
    val style: StateFlow<MapStyle> = state.asStateFlow()

    /** Whether the fair-use satellite, terrain and Esri maps are offered. Off by default. */
    val extras: StateFlow<Boolean> = extrasState.asStateFlow()

    fun setExtras(on: Boolean) {
        prefs.edit().putBoolean(EXTRAS_KEY, on).apply()
        extrasState.value = on
        if (!on && state.value.engine == MapEngine.LEAFLET) set(MapStyle.STREETS)
    }

    val engine: MapEngine get() = state.value.engine

    /** Switch engine, landing on that engine's default basemap. */
    fun setEngine(engine: MapEngine) {
        if (engine != state.value.engine) set(if (engine == MapEngine.LEAFLET) MapStyle.SATELLITE else MapStyle.STREETS)
    }

    fun set(style: MapStyle) {
        prefs.edit().putString(KEY, style.name).apply()
        state.value = style
    }

    private companion object {
        const val KEY = "style"
        const val EXTRAS_KEY = "extras"
    }
}
