package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.nativeapp.App

/** Everything not on the bottom bar, grouped like the web app's menu. */
@Composable
fun MoreScreen(app: App, onOpen: (String) -> Unit) {
    val user by app.session.user.collectAsStateWithLifecycle()
    val alerts by app.history.entries.collectAsStateWithLifecycle()
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
        Heading(tr("nav.section.monitor", "Monitor"))
        // Geofences are hidden for now; GeofencesScreen stays for when they return.
        Item(
            tr("native.nav.notifications", "Notifications"),
            if (alerts.isEmpty()) tr("native.nav.notificationsHint", "Start/stop, ignition, overspeed and harsh-driving alerts") else "${alerts.size}",
        ) { onOpen("alerts") }
        Item(tr("nav.order", "Order a tracker"), tr("nav.order.hint", "Buy a GPS tracker, cash on delivery")) { onOpen("shop") }
        if (user?.isAdmin == true) {
            Heading(tr("nav.section.administration", "Administration"))
            Item(tr("nav.users", "Users"), tr("nav.users.hint", "Accounts and vehicle access")) { onOpen("users") }
            Item(tr("nav.trackers", "Trackers"), tr("nav.trackers.hint", "Approve trackers, auto-approve or hold")) { onOpen("trackers") }
            Item(tr("nav.orders", "Orders"), tr("nav.orders.hint", "Customer orders and products on sale")) { onOpen("orders") }
        }
        Heading(tr("nav.section.preferences", "Preferences"))
        Item(tr("settings.account.title", "My account"), tr("native.nav.accountHint", "Name, password, add a vehicle")) { onOpen("account") }
        Item(tr("nav.settings", "Settings"), tr("nav.settings.hint", "Account, vehicles, alerts, language")) { onOpen("settings") }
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
private fun Item(title: String, hint: String, onClick: () -> Unit) {
    Column(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 12.dp)) {
        Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Medium)
        Muted(hint)
    }
    HorizontalDivider()
}
