package com.gpstracking.nativeapp.ui.map

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import kotlinx.coroutines.delay
import org.maplibre.android.maps.Style

/**
 * The blue pulse around moving vehicles, blinking outward like Google's
 * location dot. Put it beside any map that called [MapLayers.addVehicles]:
 * it drives the pulse layer while `style` is set, and is idle for parked
 * vehicles (nothing matches the layer's filter).
 */
@Composable
fun VehiclePulse(style: Style?) {
    LaunchedEffect(style) {
        val st = style ?: return@LaunchedEffect
        val start = System.nanoTime()
        while (true) {
            val phase = ((System.nanoTime() - start) / 1_000_000L % 1300L) / 1300f
            runCatching { MapLayers.pulse(st, phase) }
            delay(50)
        }
    }
}
