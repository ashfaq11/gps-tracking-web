package com.gpstracking.nativeapp.ui.map

import android.widget.Toast
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.google.android.gms.maps.GoogleMap
import com.google.android.gms.maps.GoogleMapOptions
import com.google.android.gms.maps.MapView
import com.google.android.gms.maps.model.MapStyleOptions
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.data.MapEngine
import com.gpstracking.nativeapp.data.MapStyle
import com.gpstracking.nativeapp.data.libreTwin
import com.gpstracking.nativeapp.ui.AppLoadingMark
import com.gpstracking.nativeapp.ui.LocalDarkTheme
import kotlinx.coroutines.delay
import org.maplibre.android.geometry.LatLng

/** How long Google's map may take to draw before the screen moves to the matching free map. */
private const val GOOGLE_TIMEOUT_MS = 20_000L

/**
 * True when this screen should draw Google's map: a Google basemap is picked, the APK carries the key,
 * the phone has Google Play services, and Google has not failed to load this session. Otherwise the
 * screen draws MapLibre, which shows the Google basemap's free twin (see libreTwin).
 */
@Composable
fun useGoogleMap(): Boolean {
    val app = LocalContext.current.applicationContext as App
    val style by app.map.style.collectAsStateWithLifecycle()
    val down by app.map.googleDown.collectAsStateWithLifecycle()
    return style.engine == MapEngine.GOOGLE && app.map.googleReady && !down
}

/**
 * Google's own Android map in Compose -- the Google counterpart of [MapLibreView], with the same
 * basemap button in the corner, the same loading mark and the same lifecycle handling. `onReady` runs
 * once, when the map exists; what a screen draws on it goes through [GoogleLayers]. A basemap or
 * dark-mode switch only changes the map's type and colours: drawn markers and lines stay.
 *
 * The map's listeners are owned here (Google allows one of each) and passed on: taps on a marker
 * hand its tag ([GoogleLayers.VehicleTag], [GoogleLayers.HaltTag]) and are always consumed, so Google
 * never pops its own bubble or recentres, as the MapLibre maps behave.
 */
@Composable
fun GoogleMapView(
    modifier: Modifier = Modifier,
    stylePicker: Boolean = true,
    loading: Boolean = false,
    onMapClick: ((LatLng) -> Unit)? = null,
    onMapLongClick: ((LatLng) -> Unit)? = null,
    onMarkerClick: (Any?) -> Unit = {},
    onCameraMoveStarted: (byGesture: Boolean) -> Unit = {},
    onCameraMove: () -> Unit = {},
    onCameraIdle: () -> Unit = {},
    onReady: (GoogleMap) -> Unit,
) {
    val context = LocalContext.current
    val app = context.applicationContext as App
    val prefs = app.map
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val density = LocalDensity.current
    val mapStyle by prefs.style.collectAsStateWithLifecycle()
    val allowed by prefs.allowed.collectAsStateWithLifecycle()
    val traffic by prefs.traffic.collectAsStateWithLifecycle()
    val dark = LocalDarkTheme.current
    val mapView = remember {
        MapView(
            context,
            GoogleMapOptions()
                .compassEnabled(true)
                .rotateGesturesEnabled(true)
                // A flat map is what every overlay is drawn for, as on the MapLibre maps.
                .tiltGesturesEnabled(false)
                .zoomControlsEnabled(false)
                .mapToolbarEnabled(false),
        ).apply { onCreate(null) }
    }
    var map by remember { mutableStateOf<GoogleMap?>(null) }
    var loaded by remember { mutableStateOf(false) }
    val ready by rememberUpdatedState(onReady)
    val click by rememberUpdatedState(onMapClick)
    val longClick by rememberUpdatedState(onMapLongClick)
    val markerClick by rememberUpdatedState(onMarkerClick)
    val moveStarted by rememberUpdatedState(onCameraMoveStarted)
    val move by rememberUpdatedState(onCameraMove)
    val idle by rememberUpdatedState(onCameraIdle)

    DisposableEffect(lifecycle, mapView) {
        var state = Lifecycle.State.CREATED
        fun start() { mapView.onStart(); state = Lifecycle.State.STARTED }
        fun resume() { mapView.onResume(); state = Lifecycle.State.RESUMED }
        // Opened on a screen that is already showing: catch up, as MapView needs its start and resume.
        if (lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) start()
        if (lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) resume()
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_START -> if (state == Lifecycle.State.CREATED) start()
                Lifecycle.Event.ON_RESUME -> if (state != Lifecycle.State.RESUMED) resume()
                Lifecycle.Event.ON_PAUSE -> if (state == Lifecycle.State.RESUMED) { mapView.onPause(); state = Lifecycle.State.STARTED }
                Lifecycle.Event.ON_STOP -> if (state != Lifecycle.State.CREATED) {
                    if (state == Lifecycle.State.RESUMED) mapView.onPause()
                    mapView.onStop()
                    state = Lifecycle.State.CREATED
                }
                else -> Unit
            }
        }
        lifecycle.addObserver(observer)
        onDispose {
            lifecycle.removeObserver(observer)
            if (state == Lifecycle.State.RESUMED) mapView.onPause()
            if (state != Lifecycle.State.CREATED) mapView.onStop()
            map?.let { GoogleLayers.forget(it) }
            mapView.onDestroy()
        }
    }

    LaunchedEffect(mapView) {
        mapView.getMapAsync { m ->
            GoogleLayers.attach(m, mapView, context)
            m.uiSettings.isCompassEnabled = true
            // The same closest zoom as the other maps: roads clear, never blown up.
            m.setMaxZoomPreference(MAX_ZOOM.toFloat())
            m.uiSettings.isRotateGesturesEnabled = true
            m.uiSettings.isTiltGesturesEnabled = false
            m.uiSettings.isZoomControlsEnabled = false
            m.uiSettings.isMapToolbarEnabled = false
            m.uiSettings.isMyLocationButtonEnabled = false
            m.uiSettings.isIndoorLevelPickerEnabled = false
            m.setIndoorEnabled(false)
            // The basemap button sits top-left, where Google puts its compass: the compass goes below it.
            with(density) { m.setPadding(0, 52.dp.roundToPx(), 0, 0) }
            m.setOnMapLoadedCallback { loaded = true }
            m.setOnMarkerClickListener { marker ->
                markerClick(marker.tag)
                true
            }
            m.setOnMapClickListener { point -> click?.invoke(LatLng(point.latitude, point.longitude)) }
            m.setOnMapLongClickListener { point -> longClick?.invoke(LatLng(point.latitude, point.longitude)) }
            m.setOnCameraMoveStartedListener { reason ->
                moveStarted(reason == GoogleMap.OnCameraMoveStartedListener.REASON_GESTURE)
            }
            m.setOnCameraMoveListener { move() }
            m.setOnCameraIdleListener {
                GoogleLayers.onCameraIdle(m)
                idle()
            }
            map = m
            ready(m)
        }
    }

    // The basemap: Google's map type, with the app's dark colours on a dark-themed phone.
    LaunchedEffect(map, mapStyle, dark, traffic, loaded) {
        val m = map ?: return@LaunchedEffect
        m.mapType = when (mapStyle) {
            MapStyle.GOOGLE_SATELLITE -> GoogleMap.MAP_TYPE_SATELLITE
            MapStyle.GOOGLE_HYBRID -> GoogleMap.MAP_TYPE_HYBRID
            MapStyle.GOOGLE_TERRAIN -> GoogleMap.MAP_TYPE_TERRAIN
            else -> GoogleMap.MAP_TYPE_NORMAL
        }
        runCatching { m.setMapStyle(if (dark) MapStyleOptions(GOOGLE_NIGHT_STYLE) else null) }
        // Traffic only after the first full load: its tiles keep refreshing, so with it on from the start
        // Google's map-loaded callback can never come, the 20 s check below calls Google down and the
        // screen drops to MapLibre (the "traffic shows MapLibre" bug).
        m.isTrafficEnabled = traffic && loaded
    }

    // Google's map that never draws (a key Google refuses, Google unreachable): the free map instead.
    // Only time on screen and online counts, so a map opened offline or behind another screen is not
    // given up on.
    LaunchedEffect(mapView) {
        var waited = 0L
        while (!loaded && waited < GOOGLE_TIMEOUT_MS) {
            delay(500)
            if (lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED) && app.network.online.value) waited += 500
        }
        if (!loaded) {
            prefs.reportGoogleDown()
            val twin = prefs.style.value.libreTwin()
            Toast.makeText(
                context,
                app.i18n.t("map.fallback.notice", "Map source unavailable. Switched to {name}.", "name" to "${app.i18n.t(twin.engine.key, twin.engine.fallback)} · ${app.i18n.t(twin.key, twin.fallback)}"),
                Toast.LENGTH_LONG,
            ).show()
        }
    }

    Box(modifier) {
        AndroidView(factory = { mapView }, modifier = Modifier.fillMaxSize())
        if (loading || !loaded) {
            AppLoadingMark(Modifier.align(Alignment.Center))
        }
        if (stylePicker) StylePicker(
            mapStyle,
            allowed,
            { picked -> prefs.set(picked) },
            Modifier.align(Alignment.TopStart).padding(8.dp),
            traffic = traffic,
            onTraffic = { prefs.setTraffic(it) },
        )
    }
}

/**
 * Google's map in the app's dark colours (the "Night" theme of Google's own style wizard), so a dark
 * phone gets a dark Streets/Terrain map as it does on the free maps. Satellite has no colours to change.
 */
private const val GOOGLE_NIGHT_STYLE = """[
{"elementType":"geometry","stylers":[{"color":"#242f3e"}]},
{"elementType":"labels.text.stroke","stylers":[{"color":"#242f3e"}]},
{"elementType":"labels.text.fill","stylers":[{"color":"#746855"}]},
{"featureType":"administrative.locality","elementType":"labels.text.fill","stylers":[{"color":"#d59563"}]},
{"featureType":"poi","elementType":"labels.text.fill","stylers":[{"color":"#d59563"}]},
{"featureType":"poi.park","elementType":"geometry","stylers":[{"color":"#263c3f"}]},
{"featureType":"poi.park","elementType":"labels.text.fill","stylers":[{"color":"#6b9a76"}]},
{"featureType":"road","elementType":"geometry","stylers":[{"color":"#38414e"}]},
{"featureType":"road","elementType":"geometry.stroke","stylers":[{"color":"#212a37"}]},
{"featureType":"road","elementType":"labels.text.fill","stylers":[{"color":"#9ca5b3"}]},
{"featureType":"road.highway","elementType":"geometry","stylers":[{"color":"#746855"}]},
{"featureType":"road.highway","elementType":"geometry.stroke","stylers":[{"color":"#1f2835"}]},
{"featureType":"road.highway","elementType":"labels.text.fill","stylers":[{"color":"#f3d19c"}]},
{"featureType":"transit","elementType":"geometry","stylers":[{"color":"#2f3948"}]},
{"featureType":"transit.station","elementType":"labels.text.fill","stylers":[{"color":"#d59563"}]},
{"featureType":"water","elementType":"geometry","stylers":[{"color":"#17263c"}]},
{"featureType":"water","elementType":"labels.text.fill","stylers":[{"color":"#515c6d"}]},
{"featureType":"water","elementType":"labels.text.stroke","stylers":[{"color":"#17263c"}]}
]"""
