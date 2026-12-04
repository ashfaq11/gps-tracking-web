package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.BuildConfig

/** Everything not on the bottom bar, grouped like the web app's menu. */
@Composable
fun MoreScreen(app: App, onOpen: (String) -> Unit) {
    val user by app.session.user.collectAsStateWithLifecycle()
    val unread by app.fleet.unreadAlerts.collectAsStateWithLifecycle()
    val supportUnread by app.support.unread.collectAsStateWithLifecycle()
    // The badge is read from the foreground only: when More opens, and with the app's open-tick.
    LaunchedEffect(Unit) { app.support.refresh() }
    var confirmSignOut by remember { mutableStateOf(false) }
    var askAiEnabled by remember { mutableStateOf(false) }
    LaunchedEffect(user?.id) { askAiEnabled = runCatching { app.api.aiStatus().enabled }.getOrDefault(false) }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
        Heading(tr("nav.section.monitor", "Monitor"))
        Item(tr("nav.reports", "Reports"), tr("native.nav.reportsHint", "Trips, halts, driving, engine hours, trend")) { onOpen("reports") }
        if (askAiEnabled) Item(tr("native.ai.title", "Ask AI"), tr("native.ai.menuHint", "Ask questions about your fleet")) { onOpen("ask-ai") }
        // Names, icons and subscriptions are edits: not for a read-only account.
        if (user?.isReadOnly != true) {
            Item(tr("native.nav.devices", "Devices"), tr("native.nav.devicesHint", "Names, icons and subscriptions of your vehicles")) { onOpen("devices") }
        }
        // Geofences only for an account an admin switched them on for (or an admin).
        if (user?.canUseGeofences == true) {
            Item(tr("nav.geofences", "Geofences"), tr("nav.geofences.hint", "Draw zones, see who came and went")) { onOpen("geofences") }
        }
        Item(
            tr("native.nav.notifications", "Notifications"),
            if (unread == 0) tr("native.nav.notificationsHint", "Start/stop, ignition, overspeed and harsh-driving alerts") else "$unread",
        ) { onOpen("alerts") }
        if (user?.hasFeature("shop") != false) {
            Item(tr("nav.order", "Order a tracker"), tr("nav.order.hint", "Buy a GPS tracker, cash on delivery")) { onOpen("shop") }
        }
        if (user?.isAdmin == true) {
            Heading(tr("nav.section.administration", "Administration"))
            SubHeading(tr("nav.group.people", "People and sales"))
            Item(tr("nav.users", "Users"), tr("nav.users.hint", "Accounts and vehicle access")) { onOpen("users") }
            Item(tr("nav.trackers", "Trackers"), tr("nav.trackers.hint", "Approve trackers, auto-approve or hold")) { onOpen("trackers") }
            Item(tr("nav.orders", "Orders"), tr("nav.orders.hint", "Customer orders and products on sale")) { onOpen("orders") }
            SubHeading(tr("nav.group.operations", "Operations"))
            Item(tr("nav.renewals", "Renewals"), tr("nav.renewals.hint", "Subscriptions and SIMs ending soon")) { onOpen("renewals") }
            Item(tr("nav.attention", "Trackers needing attention"), tr("nav.attention.hint", "Ignition wire, battery and SIM problems")) { onOpen("attention") }
            Item(tr("nav.archive", "Archive vehicles"), tr("nav.archive.hint", "Hide sold or retired vehicles")) { onOpen("archivevehicles") }
            Item(tr("nav.trackerRate", "Tracker report rate"), tr("nav.trackerRate.hint", "How often trackers send positions")) { onOpen("trackerrate") }
            Item(tr("nav.announcements", "Announcements"), tr("nav.announcements.hint", "Notices every account sees as a banner")) { onOpen("announcements") }
            SubHeading(tr("nav.group.diagnostics", "Diagnostics"))
            Item(tr("nav.system", "System health"), tr("nav.system.hint", "Trackers, database, backups and errors at a glance")) { onOpen("system") }
            Item(tr("nav.audit", "Audit log"), tr("nav.audit.hint", "Sign-ins, failed sign-ins and admin changes")) { onOpen("audit") }
            Item(tr("nav.engineLog", "Engine log"), tr("nav.engineLog.hint", "Who cut or restored an engine, and when")) { onOpen("enginelog") }
            Item(tr("nav.crashes", "App crashes"), tr("nav.crashes.hint", "Errors the Android app crashed with")) { onOpen("crashes") }
            Item(tr("native.nav.logs", "Server logs"), tr("native.nav.logsHint", "Errors and warnings, week by week")) { onOpen("logs") }
        }
        Heading(tr("nav.section.preferences", "Preferences"))
        Item(tr("settings.account.title", "My account"), tr("native.nav.accountHint", "Name, password, add a vehicle")) { onOpen("account") }
        Item(tr("nav.savedPlaces", "Saved places"), tr("nav.savedPlaces.hint", "Names for spots, shown instead of addresses")) { onOpen("savedplaces") }
        Item(tr("nav.settings", "Settings"), tr("nav.settings.hint", "Account, vehicles, alerts, language")) { onOpen("settings") }
        Heading(tr("nav.section.help", "Help and updates"))
        Item(
            tr("nav.support", "Support"),
            if (supportUnread > 0) tr("support.unreadCount", "{count} unread", "count" to supportUnread) else tr("nav.support.hint", "Write to us about a problem or a question"),
        ) { onOpen("support") }
        Item(tr("nav.tour", "App tour"), tr("nav.tour.hint", "A short walk through the app")) { app.tour.show() }
        // Last, as asked: the version, and a check for a newer one (it opens its own small page).
        Item(
            tr("nav.updates", "Check for updates"),
            tr("native.update.current", "Installed version {version}", "version" to BuildConfig.VERSION_NAME),
        ) { onOpen("updates") }
        Item(
            tr("nav.signOut", "Sign out"),
            user?.let { tr("native.signedInAs", "Signed in as {name}", "name" to it.displayName) }.orEmpty(),
            titleColor = MaterialTheme.colorScheme.error,
        ) { confirmSignOut = true }
    }

    if (confirmSignOut) {
        AlertDialog(
            onDismissRequest = { confirmSignOut = false },
            title = { Text(tr("nav.signOut", "Sign out")) },
            text = { Text(tr("native.signOut.confirm", "Sign out of this phone? Vehicle alerts stop until you sign in again.")) },
            confirmButton = {
                TextButton(onClick = {
                    confirmSignOut = false
                    app.signOut()
                }) { Text(tr("nav.signOut", "Sign out"), color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton(onClick = { confirmSignOut = false }) { Text(tr("common.cancel", "Cancel")) } },
        )
    }
}

@Composable
private fun Heading(text: String) {
    Text(
        text.uppercase(),
        style = MaterialTheme.typography.labelMedium,
        color = MaterialTheme.colorScheme.primary,
        modifier = Modifier.padding(start = 16.dp, top = 20.dp, bottom = 6.dp),
    )
}

@Composable
private fun SubHeading(text: String) {
    Text(
        text,
        style = MaterialTheme.typography.labelSmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.padding(start = 16.dp, top = 10.dp, bottom = 2.dp),
    )
}

@Composable
private fun Item(title: String, hint: String, titleColor: Color = Color.Unspecified, onClick: () -> Unit) {
    Column(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 12.dp)) {
        Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Medium, color = titleColor)
        if (hint.isNotEmpty()) Muted(hint)
    }
    HorizontalDivider()
}
