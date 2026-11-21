package com.gpstracking.core

/** The nearest saved place whose own radius contains the position, or null. */
fun nearestSavedPlace(places: List<SavedPlace>, latitude: Double, longitude: Double): SavedPlace? {
    var best: SavedPlace? = null
    var bestDistance = Double.MAX_VALUE
    for (place in places) {
        val d = haversineMetres(latitude, longitude, place.latitude, place.longitude)
        if (d <= place.radiusM && d < bestDistance) {
            best = place
            bestDistance = d
        }
    }
    return best
}
