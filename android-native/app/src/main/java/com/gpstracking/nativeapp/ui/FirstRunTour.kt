package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.nativeapp.App

/** English text for each step, used until a translation is loaded (the same keys as the web dashboard's tour). */
private val TOUR_ENGLISH = mapOf(
    "tour.map.title" to "Live map",
    "tour.map.text" to "See where every vehicle is right now. Tap a vehicle for its speed, ignition and street address.",
    "tour.vehicles.title" to "Vehicles",
    "tour.vehicles.text" to "All your vehicles in one list, with when each last reported. Open one for its trips, share its location or get directions to it.",
    "tour.alerts.title" to "Alerts",
    "tour.alerts.text" to "The bell shows alerts such as a vehicle starting, stopping, going over its speed limit or losing power. Choose which ones to get in Settings.",
    "tour.history.title" to "History and reports",
    "tour.history.text" to "Pick any day to replay a trip, and open Reports for distance, stops and driving summaries.",
    "tour.admin.title" to "For admins",
    "tour.admin.text" to "From the menu you can add accounts and vehicles, switch features on for each account, and write announcements everyone sees.",
)

/**
 * A short intro (four steps, five for an admin) shown once after the first sign-in: Live map, Vehicles,
 * Alerts, History and reports, and for an admin the menus for accounts and announcements. Back / Next /
 * Skip with step dots; Done on the last step. Skip, Done and tapping outside all mark it seen (see TourPrefs).
 */
@Composable
fun FirstRunTour(app: App) {
    val user by app.session.user.collectAsStateWithLifecycle()
    val open by app.tour.open.collectAsStateWithLifecycle()
    LaunchedEffect(user?.id) { app.tour.openIfFirstRun(user?.id) }
    if (!open || user == null) return
    val steps = remember(user?.isAdmin) {
        listOf("map", "vehicles", "alerts", "history") + if (user?.isAdmin == true) listOf("admin") else emptyList()
    }
    var index by remember(open) { mutableIntStateOf(0) }
    val key = steps[index.coerceIn(0, steps.lastIndex)]
    val last = index >= steps.lastIndex
    val close = { app.tour.close(user?.id) }
    AlertDialog(
        onDismissRequest = close,
        title = {
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    tr("tour.step", "Step {n} of {total}", "n" to (index + 1), "total" to steps.size),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Text(tr("tour.$key.title", TOUR_ENGLISH["tour.$key.title"].orEmpty()))
            }
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Text(tr("tour.$key.text", TOUR_ENGLISH["tour.$key.text"].orEmpty()))
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    steps.indices.forEach { i ->
                        val color = if (i == index) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant
                        androidx.compose.foundation.layout.Box(Modifier.size(8.dp).clip(CircleShape).background(color))
                    }
                }
            }
        },
        confirmButton = {
            TextButton(onClick = { if (last) close() else index++ }) {
                Text(if (last) tr("tour.done", "Done") else tr("tour.next", "Next"))
            }
        },
        dismissButton = {
            Row {
                TextButton(onClick = close) { Text(tr("tour.skip", "Skip")) }
                if (index > 0) TextButton(onClick = { index-- }) { Text(tr("tour.back", "Back")) }
            }
        },
    )
}
