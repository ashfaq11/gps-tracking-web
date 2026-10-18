package com.gpstracking.nativeapp.ui.map

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.maps.MapView
import org.maplibre.android.maps.Style

/** OpenFreeMap's free vector styles -- the same ones the web app uses. */
private const val OFM = "https://tiles.openfreemap.org/styles"
const val STYLE_LIGHT = "$OFM/liberty"
const val STYLE_DARK = "$OFM/dark"

/**
 * A MapLibre map in Compose. MapLibre is a classic Android View with its
 * own lifecycle calls, forwarded here from the screen's lifecycle. `onReady`
 * runs once the style has loaded -- the point from which sources and layers
 * can be added -- and again whenever the style changes (dark mode).
 */
@Composable
fun MapLibreView(
    modifier: Modifier = Modifier,
    onReady: (MapLibreMap, Style) -> Unit,
) {
    val context = LocalContext.current
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val styleUrl = if (isSystemInDarkTheme()) STYLE_DARK else STYLE_LIGHT
    val mapView = remember { MapView(context).apply { onCreate(null) } }
    val ready by rememberUpdatedState(onReady)

    DisposableEffect(lifecycle, mapView) {
        var state = Lifecycle.State.CREATED
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_START -> { mapView.onStart(); state = Lifecycle.State.STARTED }
                Lifecycle.Event.ON_RESUME -> { mapView.onResume(); state = Lifecycle.State.RESUMED }
                Lifecycle.Event.ON_PAUSE -> { mapView.onPause(); state = Lifecycle.State.STARTED }
                Lifecycle.Event.ON_STOP -> { mapView.onStop(); state = Lifecycle.State.CREATED }
                else -> Unit
            }
        }
        lifecycle.addObserver(observer)
        onDispose {
            lifecycle.removeObserver(observer)
            if (state == Lifecycle.State.RESUMED) mapView.onPause()
            if (state != Lifecycle.State.CREATED) mapView.onStop()
            mapView.onDestroy()
        }
    }

    LaunchedEffect(styleUrl) {
        mapView.getMapAsync { map ->
            map.uiSettings.isRotateGesturesEnabled = false
            map.uiSettings.isTiltGesturesEnabled = false
            map.setStyle(Style.Builder().fromUri(styleUrl)) { style -> ready(map, style) }
        }
    }

    AndroidView(factory = { mapView }, modifier = modifier)
}
