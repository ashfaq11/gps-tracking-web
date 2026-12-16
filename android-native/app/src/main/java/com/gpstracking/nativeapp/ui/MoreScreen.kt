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
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.BuildConfig
import com.gpstracking.nativeapp.ui.vm.MoreViewModel

/** More menu grouped to match the web navigation without changing the bottom navigation. */
@Composable
fun MoreScreen(app: App, onOpen: (String) -> Unit) {
    val vm: MoreViewModel = hiltViewModel()
    val ui by vm.state.collectAsStateWithLifecycle()
    val user = ui.user
    val unread = ui.unreadAlerts
    val supportUnread = ui.supportUnread
    val askAiEnabled = ui.askAiEnabled
    LaunchedEffect(Unit) { vm.refreshSupport() }
    var confirmSignOut by remember { mutableStateOf(false) }
    LaunchedEffect(user?.id) { vm.refreshAskAi() }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
        Heading(tr("nav.section.monitor", "Monitor"))
        if (user?.canUseGeofences == true) {
            Item(tr("nav.geofences", "Geofences"), tr("nav.geofences.hint", "Draw zones, see who came and went")) { onOpen("geofences") }
        }

        Heading(tr("nav.section.insights", "Insights"))
        Item(tr("nav.reports", "Reports"), tr("native.nav.reportsHint", "Trips, halts, driving, engine hours, trend")) { onOpen("reports") }
        Item(
            tr("native.nav.notifications", "Notifications"),
            if (unread == 0) tr("native.nav.notificationsHint", "Start/stop, ignition, overspeed and harsh-driving alerts") else "$unread",
        ) { onOpen("alerts") }
        if (askAiEnabled) Item(tr("native.ai.title", "GPS AI"), tr("native.ai.menuHint", "Ask questions about your fleet")) { onOpen("ask-ai") }

        if (user?.isAdmin == true) {
            Heading(tr("nav.group.people", "People & Sales"))
            Item(tr("nav.users", "Users"), tr("nav.users.hint", "Accounts and vehicle access")) { onOpen("users") }
            Item(tr("nav.orders", "Orders"), tr("nav.orders.hint", "Customer orders and products on sale")) { onOpen("orders") }
            Item(tr("nav.renewals", "Renewals"), tr("nav.renewals.hint", "Subscriptions and SIMs ending soon")) { onOpen("renewals") }
            Item(tr("nav.trackerRate", "Tracker report rate"), tr("nav.trackerRate.hint", "How often trackers send positions")) { onOpen("trackerrate") }
            Item(tr("nav.positionStorage", "Daily position storage"), tr("nav.positionStorage.hint", "Daily stored positions for every tracker")) { onOpen("positionstorage") }

            Heading(tr("nav.group.operations", "Operations"))
            Item(tr("nav.trackers", "Trackers"), tr("nav.trackers.hint", "Approve trackers, auto-approve or hold")) { onOpen("trackers") }
            Item(tr("nav.attention", "Trackers needing attention"), tr("nav.attention.hint", "Ignition wire, battery and SIM problems")) { onOpen("attention") }
            Item(tr("nav.archive", "Archive vehicles"), tr("nav.archive.hint", "Hide sold or retired vehicles")) { onOpen("archivevehicles") }
            Item(tr("nav.engineLog", "Engine log"), tr("nav.engineLog.hint", "Who cut or restored an engine, and when")) { onOpen("enginelog") }
            Item(tr("nav.announcements", "Announcements"), tr("nav.announcements.hint", "Notices every account sees as a banner")) { onOpen("announcements") }

            Heading(tr("nav.group.diagnostics", "Diagnostics"))
            Item(tr("nav.system", "System health"), tr("nav.system.hint", "Trackers, database, backups and errors at a glance")) { onOpen("system") }
            Item(tr("nav.audit", "Audit log"), tr("nav.audit.hint", "Sign-ins, failed sign-ins and admin changes")) { onOpen("audit") }
            Item(tr("native.nav.logs", "Server logs"), tr("native.nav.logsHint", "Errors and warnings, week by week")) { onOpen("logs") }
            Item(tr("nav.crashes", "App crashes"), tr("nav.crashes.hint", "Errors the Android app crashed with")) { onOpen("crashes") }
        }

        Heading(tr("nav.section.help", "Help and updates"))
        if (user?.hasFeature("shop") != false) {
            Item(tr("nav.order", "Order a tracker"), tr("nav.order.hint", "Buy a GPS tracker, cash on delivery")) { onOpen("shop") }
        }
        Item(
            tr("nav.support", "Support"),
            if (supportUnread > 0) tr("support.unreadCount", "{count} unread", "count" to supportUnread) else tr("nav.support.hint", "Write to us about a problem or a question"),
        ) { onOpen("support") }
        Item(tr("nav.tour", "App tour"), tr("nav.tour.hint", "A short walk through the app")) { vm.showTour() }
        Item(
            tr("nav.updates", "Check for updates"),
            tr("native.update.current", "Installed version {version}", "version" to BuildConfig.VERSION_NAME),
        ) { onOpen("updates") }

        Heading(tr("nav.section.preferences", "Preferences"))
        if (user?.isReadOnly != true) {
            Item(tr("native.nav.devices", "Devices"), tr("native.nav.devicesHint", "Names, icons and subscriptions of your vehicles")) { onOpen("devices") }
        }
        Item(tr("settings.account.title", "My account"), tr("native.nav.accountHint", "Name, password, add a vehicle")) { onOpen("account") }
        Item(tr("nav.settings", "Settings"), tr("nav.settings.hint", "Account, vehicles, alerts, language")) { onOpen("settings") }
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
                    vm.signOut()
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
private fun Item(title: String, hint: String, titleColor: Color = Color.Unspecified, onClick: () -> Unit) {
    Column(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 12.dp)) {
        Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Medium, color = titleColor)
        if (hint.isNotEmpty()) Muted(hint)
    }
    HorizontalDivider()
}
