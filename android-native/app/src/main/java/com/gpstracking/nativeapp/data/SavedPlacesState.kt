package com.gpstracking.nativeapp.data

import com.gpstracking.core.ApiClient
import com.gpstracking.core.ApiException
import com.gpstracking.core.SavedPlace
import com.gpstracking.core.SavedPlaceIn
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The account's saved places ("Home", "Depot"), plus the ones an admin shared. Loaded once per sign-in and
 * reloaded after every add, change or delete. `placeName()` puts the nearest one in front of street
 * addresses, so a saved name shows wherever an address would. An older server (404) or any failure leaves
 * the list empty: addresses show as before.
 */
class SavedPlacesState(private val api: ApiClient) {
    private val placesState = MutableStateFlow<List<SavedPlace>>(emptyList())
    private val availableState = MutableStateFlow(true)
    private val loadedState = MutableStateFlow(false)
    val places: StateFlow<List<SavedPlace>> = placesState.asStateFlow()
    val available: StateFlow<Boolean> = availableState.asStateFlow()
    val loaded: StateFlow<Boolean> = loadedState.asStateFlow()
    private var requested = false

    /** Loads the list the first time it is asked for; later calls do nothing. */
    suspend fun ensureLoaded() {
        if (requested) return
        requested = true
        load()
    }

    suspend fun load() {
        try {
            placesState.value = api.savedPlaces()
            availableState.value = true
        } catch (e: CancellationException) {
            throw e
        } catch (e: ApiException) {
            if (e.status == 404) availableState.value = false
        } catch (e: Exception) {
            // Quiet: addresses show as before.
        }
        loadedState.value = true
    }

    /** True when the server accepted it. */
    suspend fun add(input: SavedPlaceIn): Boolean = try {
        api.addSavedPlace(input)
        load()
        true
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        false
    }

    suspend fun update(id: Long, input: SavedPlaceIn): Boolean = try {
        api.updateSavedPlace(id, input)
        load()
        true
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        false
    }

    suspend fun remove(id: Long): Boolean = try {
        api.deleteSavedPlace(id)
        load()
        true
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        false
    }

    /** On sign-out: the next account must not see this one's places. */
    fun clear() {
        placesState.value = emptyList()
        loadedState.value = false
        availableState.value = true
        requested = false
    }
}
