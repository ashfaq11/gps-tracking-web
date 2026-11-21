package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.core.SavedPlace
import com.gpstracking.core.SavedPlaceIn
import com.gpstracking.nativeapp.App
import kotlinx.coroutines.launch

/**
 * "Name this place": asks for a name (and a radius, 150 m by default) and saves the given position as a
 * saved place. An admin also sees "Share with everyone". Closes itself on success.
 */
@Composable
fun NamePlaceDialog(app: App, latitude: Double, longitude: Double, onDone: () -> Unit) {
    val user by app.session.user.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    var name by remember { mutableStateOf("") }
    var radius by remember { mutableStateOf("150") }
    var shared by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    val isAdmin = user?.isAdmin == true
    AlertDialog(
        onDismissRequest = { if (!busy) onDone() },
        title = { Text(tr("saved.nameThis", "Name this place")) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it.take(60) },
                    singleLine = true,
                    label = { Text(tr("saved.nameLabel", "Place name")) },
                    placeholder = { Text(tr("saved.namePlaceholder", "e.g. Home, Depot")) },
                )
                OutlinedTextField(
                    value = radius,
                    onValueChange = { radius = it.filter { c -> c.isDigit() }.take(4) },
                    singleLine = true,
                    label = { Text(tr("saved.radiusLabel", "Radius (m)")) },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                )
                if (isAdmin) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Switch(checked = shared, onCheckedChange = { shared = it })
                        Text(tr("saved.share", "Share with everyone"))
                    }
                }
                if (failed) ErrorText(tr("saved.failed", "Could not save. Try again."))
            }
        },
        confirmButton = {
            TextButton(
                enabled = !busy && name.isNotBlank(),
                onClick = {
                    busy = true
                    failed = false
                    scope.launch {
                        val ok = app.savedPlaces.add(
                            SavedPlaceIn(
                                name = name.trim(),
                                latitude = latitude,
                                longitude = longitude,
                                radiusM = (radius.toIntOrNull() ?: 150).coerceIn(20, 2000),
                                shared = shared && isAdmin,
                            ),
                        )
                        busy = false
                        if (ok) onDone() else failed = true
                    }
                },
            ) { Text(tr("common.save", "Save")) }
        },
        dismissButton = { TextButton(onClick = onDone) { Text(tr("common.cancel", "Cancel")) } },
    )
}

/** Renames a saved place or changes its radius (its position and sharing stay). */
@Composable
private fun EditPlaceDialog(app: App, place: SavedPlace, onDone: () -> Unit) {
    val scope = rememberCoroutineScope()
    var name by remember(place.id) { mutableStateOf(place.name) }
    var radius by remember(place.id) { mutableStateOf(place.radiusM.toString()) }
    var busy by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = { if (!busy) onDone() },
        title = { Text(tr("users.edit", "Edit")) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it.take(60) },
                    singleLine = true,
                    label = { Text(tr("saved.nameLabel", "Place name")) },
                )
                OutlinedTextField(
                    value = radius,
                    onValueChange = { radius = it.filter { c -> c.isDigit() }.take(4) },
                    singleLine = true,
                    label = { Text(tr("saved.radiusLabel", "Radius (m)")) },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                )
                if (failed) ErrorText(tr("saved.failed", "Could not save. Try again."))
            }
        },
        confirmButton = {
            TextButton(
                enabled = !busy && name.isNotBlank(),
                onClick = {
                    busy = true
                    failed = false
                    scope.launch {
                        val ok = app.savedPlaces.update(
                            place.id,
                            SavedPlaceIn(
                                name = name.trim(),
                                latitude = place.latitude,
                                longitude = place.longitude,
                                radiusM = (radius.toIntOrNull() ?: 150).coerceIn(20, 2000),
                                shared = place.shared,
                            ),
                        )
                        busy = false
                        if (ok) onDone() else failed = true
                    }
                },
            ) { Text(tr("common.save", "Save")) }
        },
        dismissButton = { TextButton(onClick = onDone) { Text(tr("common.cancel", "Cancel")) } },
    )
}

/**
 * More > Preferences > Saved places: the names this account gave to spots, plus the ones an admin shared.
 * New ones are added with "Name this place" (on a vehicle's top places and its position); here they are
 * renamed, resized or deleted. A read-only account sees the list without the buttons; a shared place can
 * be changed by an admin only.
 */
@Composable
fun SavedPlacesScreen(app: App) {
    val places by app.savedPlaces.places.collectAsStateWithLifecycle()
    val available by app.savedPlaces.available.collectAsStateWithLifecycle()
    val loaded by app.savedPlaces.loaded.collectAsStateWithLifecycle()
    val user by app.session.user.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    var editing by remember { mutableStateOf<SavedPlace?>(null) }
    var deleting by remember { mutableStateOf<SavedPlace?>(null) }
    var failed by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { app.savedPlaces.ensureLoaded() }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Muted(tr("saved.hint", "A name you give a spot replaces its street address everywhere in the app."))
        when {
            !available -> Muted(tr("saved.unavailable", "Saved places are not available on this server yet."))
            !loaded -> Muted(tr("places.loading", "Loading..."))
            places.isEmpty() -> Muted(
                tr("saved.empty", "No saved places yet. Open a vehicle, find its Top places or its live position and choose \"Name this place\"."),
            )
            else -> places.forEach { place ->
                val canChange = user?.isReadOnly != true && (!place.shared || user?.isAdmin == true)
                SectionCard(null) {
                    Text(place.name, fontWeight = FontWeight.SemiBold)
                    if (place.shared) Muted(tr("saved.shared", "Shared"))
                    Muted("%.5f, %.5f".format(place.latitude, place.longitude))
                    Muted(tr("saved.radius", "Within {m} m", "m" to place.radiusM))
                    if (canChange) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            TextButton(onClick = { editing = place }) { Text(tr("users.edit", "Edit")) }
                            TextButton(onClick = { deleting = place }) { Text(tr("geofence.delete", "Delete")) }
                        }
                    }
                }
            }
        }
        if (failed) ErrorText(tr("saved.failed", "Could not save. Try again."))
    }

    editing?.let { place -> EditPlaceDialog(app, place) { editing = null } }
    deleting?.let { place ->
        AlertDialog(
            onDismissRequest = { deleting = null },
            title = { Text(place.name) },
            text = { Text(tr("saved.deleteConfirm", "Delete \"{name}\"?", "name" to place.name)) },
            confirmButton = {
                TextButton(onClick = {
                    deleting = null
                    failed = false
                    scope.launch { if (!app.savedPlaces.remove(place.id)) failed = true }
                }) { Text(tr("geofence.delete", "Delete")) }
            },
            dismissButton = { TextButton(onClick = { deleting = null }) { Text(tr("common.cancel", "Cancel")) } },
        )
    }
}
