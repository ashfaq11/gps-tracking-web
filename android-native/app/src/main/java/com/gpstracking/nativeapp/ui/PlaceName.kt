package com.gpstracking.nativeapp.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.nativeapp.App
import kotlinx.coroutines.delay

/**
 * The street address of a position, or null (not known yet, none, or not worth asking: 0,0 and no GPS
 * lock). Asks for it when it is missing -- again every minute, three times at most -- and the screen
 * redraws when it arrives.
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
