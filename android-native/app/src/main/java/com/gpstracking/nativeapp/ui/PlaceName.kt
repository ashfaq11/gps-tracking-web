package com.gpstracking.nativeapp.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.core.nearestSavedPlace
import com.gpstracking.nativeapp.App
import kotlinx.coroutines.delay

/**
 * What to show for a position: the name of a saved place it is at ("Home"), else its street address, or null (not known yet, none, or not worth asking: 0,0 and no GPS
 * lock). Asks for it when it is missing -- again every minute, three times at most -- and the screen
 * redraws when it arrives.
 */
@Composable
fun placeName(app: App, latitude: Double?, longitude: Double?, gpsFixed: Boolean? = null): String? {
    val known by app.addresses.known.collectAsStateWithLifecycle()
    val saved by app.savedPlaces.places.collectAsStateWithLifecycle()
    LaunchedEffect(Unit) { app.savedPlaces.ensureLoaded() }
    if (latitude == null || longitude == null || !app.addresses.usable(latitude, longitude, gpsFixed)) return null
    val key = app.addresses.key(latitude, longitude)
    val address = known[key]
    val savedName = nearestSavedPlace(saved, latitude, longitude)?.name
    LaunchedEffect(key, address == null, savedName == null) {
        if (address == null && savedName == null) {
            repeat(4) {
                app.addresses.request(latitude, longitude)
                delay(61_000)
            }
        }
    }
    return savedName ?: address
}
