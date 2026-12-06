package com.gpstracking.nativeapp.data

import android.content.Context
import com.gpstracking.core.ApiClient
import com.gpstracking.core.MapSettings
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * How maps are drawn: MapLibre with OpenFreeMap's vector maps (default), or
 * Leaflet-style raster tiles. `server` is the name the admin's map settings use.
 */
enum class MapEngine(val key: String, val fallback: String, val server: String) {
    MAPLIBRE("native.map.engine.maplibre", "MapLibre (vector)", "maplibre"),
    LEAFLET("native.map.engine.leaflet", "Leaflet (classic tiles)", "leaflet"),
    /** Google's native map: live map only (other maps draw its MapLibre twin). Key built into the APK. */
    GOOGLE("native.map.engine.google", "Google Maps", "google"),
}

/**
 * The basemap. MapLibre uses free OpenFreeMap vector styles. Leaflet uses
 * raster tiles: Esri light/dark and satellite imagery, OpenTopoMap.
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
    GOOGLE_ROAD("native.map.streets", "Streets", MapEngine.GOOGLE),
    GOOGLE_SATELLITE("native.map.satellite", "Satellite", MapEngine.GOOGLE),
    GOOGLE_HYBRID("native.map.hybrid", "Satellite with labels", MapEngine.GOOGLE),
    GOOGLE_TERRAIN("native.map.terrain", "Terrain", MapEngine.GOOGLE),
}

/** What a MapLibre map draws for a Google basemap (the screens other than the live map). */
fun MapStyle.libreTwin(): MapStyle = when (this) {
    MapStyle.GOOGLE_ROAD -> MapStyle.STREETS
    MapStyle.GOOGLE_SATELLITE, MapStyle.GOOGLE_HYBRID -> MapStyle.SATELLITE
    MapStyle.GOOGLE_TERRAIN -> MapStyle.TERRAIN
    else -> this
}

/**
 * The basemap this phone draws, within the maps an admin has switched on
 * (Settings > Map on the website). A pick that the admin later switches off
 * moves to the first map still on: MapLibre, then Leaflet.
 */
class MapPrefs(context: Context) {
    private val prefs = context.getSharedPreferences("map", Context.MODE_PRIVATE)

    init {
        // Remove the legacy map-provider credential left by older installations.
        prefs.edit().remove("ola_key").apply()
    }

    /**
     * Google Maps can draw on this phone: the APK carries the key (CI secret GOOGLE_MAPS_API_KEY) and
     * the phone has working Google Play services (the SDK's renderer lives there). Otherwise Google is
     * never offered, whatever the admin switched on.
     */
    val googleReady: Boolean = com.gpstracking.nativeapp.BuildConfig.HAS_GOOGLE_MAPS && playServicesOk(context)

    private val googleDownState = MutableStateFlow(false)

    /**
     * Google Maps did not load on this phone this session (a key Google refuses, no network to
     * Google): the screens draw the matching free map instead until a Google map is picked again.
     */
    val googleDown: StateFlow<Boolean> = googleDownState.asStateFlow()

    fun reportGoogleDown() {
        googleDownState.value = true
        // Prefer another provider explicitly enabled by the admin. If Google is the
        // only enabled provider, retain the free MapLibre twin for non-live map screens.
        val selected = state.value
        val fallback = allowedState.value.firstOrNull { it != MapEngine.GOOGLE }
        state.value = when (fallback) {
            MapEngine.MAPLIBRE -> selected.libreTwin()
            MapEngine.LEAFLET -> when (selected) {
                MapStyle.GOOGLE_ROAD -> MapStyle.ESRI_LIGHT
                MapStyle.GOOGLE_SATELLITE, MapStyle.GOOGLE_HYBRID -> MapStyle.SATELLITE
                MapStyle.GOOGLE_TERRAIN -> MapStyle.TERRAIN
                else -> defaultStyle(MapEngine.LEAFLET)
            }
            else -> selected.libreTwin()
        }
    }

    private val trafficState = MutableStateFlow(prefs.getBoolean(TRAFFIC_KEY, false))

    /** Google's live traffic over its maps (free with the Android SDK); off until switched on. */
    val traffic: StateFlow<Boolean> = trafficState.asStateFlow()

    fun setTraffic(on: Boolean) {
        prefs.edit().putBoolean(TRAFFIC_KEY, on).apply()
        trafficState.value = on
    }
    private val allowedState = MutableStateFlow(restoreAllowed())

    private val state = MutableStateFlow(
        // OpenFreeMap Streets by default, as on the web: free with no key and no limits, meant for
        // apps. OpenStreetMap's own raster tiles are not offered: their usage
        // policy asks a widely installed app not to use them.
        prefs.getString(KEY, null)
            ?.let { name -> MapStyle.entries.firstOrNull { it.name == name } }
            ?.takeIf { it.engine in allowedState.value }
            ?: defaultStyle(allowedState.value.first()),
    )
    val style: StateFlow<MapStyle> = state.asStateFlow()

    /** The engines this phone may offer, in order; never empty. */
    val allowed: StateFlow<List<MapEngine>> = allowedState.asStateFlow()

    val engine: MapEngine get() = state.value.engine

    /** Reads the admin's map settings; a failed look keeps the last ones known. */
    suspend fun refresh(api: ApiClient) {
        try {
            apply(api.mapSettings())
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            // Keep what is shown.
        }
    }

    private fun apply(settings: MapSettings) {
        // Google only when this build carries its key and the phone can draw it.
        val usable = settings.usable().filter { it != "google" || googleReady }
        prefs.edit()
            .putString(ALLOWED_KEY, usable.joinToString(","))
            .apply()
        val engines = toEngines(usable)
        allowedState.value = engines
        if (MapEngine.GOOGLE in engines) googleDownState.value = false
        if (state.value.engine !in engines) set(defaultStyle(engines.first()))
    }

    /** Switch engine, landing on that engine's default basemap. */
    fun setEngine(engine: MapEngine) {
        if (engine != state.value.engine && engine in allowedState.value) set(defaultStyle(engine))
    }

    fun set(style: MapStyle) {
        if (style.engine !in allowedState.value) return
        // Picking a Google map yourself tries Google again.
        if (style.engine == MapEngine.GOOGLE) googleDownState.value = false
        prefs.edit().putString(KEY, style.name).apply()
        state.value = style
    }

    private fun restoreAllowed(): List<MapEngine> =
        toEngines((prefs.getString(ALLOWED_KEY, null)?.split(",") ?: MapSettings().usable())
            .filter { it != "google" || googleReady })

    private fun toEngines(names: List<String>): List<MapEngine> =
        MapEngine.entries.filter { it.server in names }.ifEmpty { listOf(MapEngine.MAPLIBRE) }

    private fun defaultStyle(engine: MapEngine): MapStyle = when (engine) {
        MapEngine.MAPLIBRE -> MapStyle.STREETS
        MapEngine.LEAFLET -> MapStyle.SATELLITE
        MapEngine.GOOGLE -> MapStyle.GOOGLE_ROAD
    }

    private companion object {
        const val KEY = "style"
        const val ALLOWED_KEY = "allowed"
        const val TRAFFIC_KEY = "google_traffic"

        fun playServicesOk(context: Context): Boolean = runCatching {
            com.google.android.gms.common.GoogleApiAvailability.getInstance()
                .isGooglePlayServicesAvailable(context) == com.google.android.gms.common.ConnectionResult.SUCCESS
        }.getOrDefault(false)
    }
}
