package com.gpstracking.nativeapp.ui.map

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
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
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.data.MapStyle
import com.gpstracking.nativeapp.ui.tr
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.maps.MapView
import org.maplibre.android.maps.Style

/** OpenFreeMap's free vector styles -- the same ones the web app uses. */
private const val OFM = "https://tiles.openfreemap.org/styles"
const val STYLE_LIGHT = "$OFM/liberty"
const val STYLE_DARK = "$OFM/dark"
const val STYLE_STREETS = "$OFM/bright"
const val STYLE_POSITRON = "$OFM/positron"

fun MapStyle.url(darkTheme: Boolean): String = when (this) {
    MapStyle.AUTO -> if (darkTheme) STYLE_DARK else STYLE_LIGHT
    MapStyle.STREETS -> STYLE_STREETS
    MapStyle.LIGHT -> STYLE_POSITRON
    MapStyle.DARK -> STYLE_DARK
}

/**
 * A MapLibre map in Compose. MapLibre is a classic Android View with its
 * own lifecycle calls, forwarded here from the screen's lifecycle. `onReady`
 * runs once the style has loaded -- the point from which sources and layers
 * can be added -- and again whenever the style changes (dark mode, or the
 * basemap picked with the button in the corner, which every map shares).
 */
@Composable
fun MapLibreView(
    modifier: Modifier = Modifier,
    onReady: (MapLibreMap, Style) -> Unit,
) {
    val context = LocalContext.current
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val prefs = (context.applicationContext as App).map
    val mapStyle by prefs.style.collectAsStateWithLifecycle()
    val styleUrl = mapStyle.url(isSystemInDarkTheme())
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

    Box(modifier) {
        AndroidView(factory = { mapView }, modifier = Modifier.fillMaxSize())
        StylePicker(mapStyle, prefs::set, Modifier.align(Alignment.TopStart).padding(8.dp))
    }
}

@Composable
private fun StylePicker(current: MapStyle, onPick: (MapStyle) -> Unit, modifier: Modifier = Modifier) {
    var open by remember { mutableStateOf(false) }
    Box(modifier) {
        Surface(
            onClick = { open = true },
            shape = RoundedCornerShape(16.dp),
            color = MaterialTheme.colorScheme.surface.copy(alpha = 0.92f),
            shadowElevation = 2.dp,
        ) {
            Text(
                "${tr(current.key, current.fallback)} ▾",
                style = MaterialTheme.typography.labelMedium,
                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
            )
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            MapStyle.entries.forEach { s ->
                DropdownMenuItem(
                    text = { Text((if (s == current) "✓ " else "    ") + tr(s.key, s.fallback)) },
                    onClick = { onPick(s); open = false },
                )
            }
        }
    }
}
