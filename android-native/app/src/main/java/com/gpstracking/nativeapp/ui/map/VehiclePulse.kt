package com.gpstracking.nativeapp.ui.map

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.delay
import org.maplibre.android.maps.Style

/**
 * The blue pulse around moving vehicles, blinking outward like Google's
 * location dot. Put it beside any map that called [MapLayers.addVehicles]:
 * it drives the pulse layer while `style` is set.
 *
 * It redraws the map 20 times a second, so it runs only while it has
 * something to animate (`active`: a vehicle is moving) and only while the
 * screen is visible -- it used to spin forever, parked fleet or not.
 */
@Composable
fun VehiclePulse(style: Style?, active: Boolean = true) {
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(style, active, lifecycle) {
        val st = style ?: return@LaunchedEffect
        if (!active) return@LaunchedEffect
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            val start = System.nanoTime()
            while (true) {
                val phase = ((System.nanoTime() - start) / 1_000_000L % 1300L) / 1300f
                runCatching { MapLayers.pulse(st, phase) }
                delay(50)
            }
        }
    }
}
