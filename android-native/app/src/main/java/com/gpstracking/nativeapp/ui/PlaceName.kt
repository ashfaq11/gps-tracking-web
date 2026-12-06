package com.gpstracking.nativeapp.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.nativeapp.App
import kotlinx.coroutines.delay

/**
 * Shows the street address for a position, or null while it is unknown or unavailable.
 * Missing addresses are requested in the background, with bounded retries.
 */
@Composable
fun placeName(app: App, latitude: Double?, longitude: Double?, gpsFixed: Boolean? = null): String? {
    val known by app.addresses.known.collectAsStateWithLifecycle()
    if (latitude == null || longitude == null || !app.addresses.usable(latitude, longitude, gpsFixed)) return null
    val key = app.addresses.key(latitude, longitude)
    val address = known[key]
    LaunchedEffect(key, address == null) {
        if (address == null) {
            repeat(4) {
                app.addresses.request(latitude, longitude)
                delay(61_000)
            }
        }
    }
    return address
}
