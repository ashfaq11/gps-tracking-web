package com.gpstracking.nativeapp.ui.map

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import com.google.android.gms.maps.model.BitmapDescriptorFactory
import com.google.android.gms.maps.model.LatLng
import com.google.maps.android.compose.CameraPositionState
import com.google.maps.android.compose.GoogleMap
import com.google.maps.android.compose.MapProperties
import com.google.maps.android.compose.MapType
import com.google.maps.android.compose.MapUiSettings
import com.google.maps.android.compose.Marker
import com.google.maps.android.compose.MarkerState
import com.google.maps.android.compose.Polyline
import com.gpstracking.core.DeviceStatus
import com.gpstracking.nativeapp.data.MapEngine
import com.gpstracking.nativeapp.data.MapStyle

/**
 * The live map drawn by Google's own Android map (its key is built into the APK; an admin
 * switches it on). Vehicles are pins coloured by state, the tapped one's trail is a thick line,
 * the others' thin ones. The camera is the screen's, so "show all" and "focus" move it.
 */
@Composable
fun GoogleLiveMap(
    modifier: Modifier,
    camera: CameraPositionState,
    style: MapStyle,
    allowed: List<MapEngine>,
    onPickStyle: (MapStyle) -> Unit,
    markers: List<MapLayers.VehicleMarker>,
    selectedTrail: List<LatLng>,
    otherTrails: List<Pair<String, List<LatLng>>>,
    onTapVehicle: (String) -> Unit,
    onLoaded: () -> Unit,
) {
    val mapType = when (style) {
        MapStyle.GOOGLE_SATELLITE -> MapType.SATELLITE
        MapStyle.GOOGLE_HYBRID -> MapType.HYBRID
        MapStyle.GOOGLE_TERRAIN -> MapType.TERRAIN
        else -> MapType.NORMAL
    }
    Box(modifier) {
        GoogleMap(
            modifier = Modifier.matchParentSize(),
            cameraPositionState = camera,
            properties = remember(mapType) { MapProperties(mapType = mapType) },
            uiSettings = remember { MapUiSettings(zoomControlsEnabled = false, mapToolbarEnabled = false, myLocationButtonEnabled = false) },
            onMapLoaded = onLoaded,
        ) {
            otherTrails.forEach { (color, points) ->
                if (points.size > 1) Polyline(points = points, color = parseColor(color), width = 6f)
            }
            if (selectedTrail.size > 1) Polyline(points = selectedTrail, color = Color(0xFF1565C0), width = 12f)
            markers.forEach { m ->
                key(m.id) {
                    val state = remember { MarkerState(LatLng(m.lat, m.lng)) }
                    LaunchedEffect(m.lat, m.lng) { state.position = LatLng(m.lat, m.lng) }
                    Marker(
                        state = state,
                        title = m.label,
                        snippet = m.speedText.ifEmpty { null },
                        icon = BitmapDescriptorFactory.defaultMarker(hueOf(m)),
                        anchor = Offset(0.5f, 1f),
                        onClick = {
                            onTapVehicle(m.id)
                            false // let Google also show the name bubble
                        },
                    )
                }
            }
        }
        StylePicker(style, allowed, onPickStyle, Modifier.align(Alignment.TopStart).padding(8.dp))
    }
}

/** Green while moving, blue online, orange seen recently, red offline / not today. */
private fun hueOf(m: MapLayers.VehicleMarker): Float = when {
    m.moving && m.status == DeviceStatus.LIVE -> BitmapDescriptorFactory.HUE_GREEN
    m.status == DeviceStatus.LIVE -> BitmapDescriptorFactory.HUE_AZURE
    m.status == DeviceStatus.IDLE -> BitmapDescriptorFactory.HUE_ORANGE
    else -> BitmapDescriptorFactory.HUE_RED
}

private fun parseColor(hex: String): Color = runCatching {
    Color(android.graphics.Color.parseColor(hex))
}.getOrDefault(Color(0xFF7B1FA2))
