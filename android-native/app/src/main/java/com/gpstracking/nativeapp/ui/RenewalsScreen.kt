package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Card
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.gpstracking.core.Device
import com.gpstracking.nativeapp.App
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** One vehicle with the days left on its subscription and on its SIM (negative once past, null if unset). */
private class Renewal(val device: Device, val subDays: Long?, val simDays: Long?) {
    val soonest: Long? get() = listOfNotNull(subDays, simDays).minOrNull()
}

/** Red once expired or within a week, amber within 30 days, else normal. */
@Composable
private fun renewalColor(days: Long?) = when {
    days == null -> MaterialTheme.colorScheme.onSurfaceVariant
    days <= 7 -> MaterialTheme.colorScheme.error
    days <= 30 -> androidx.compose.ui.graphics.Color(0xFFD97706)
    else -> MaterialTheme.colorScheme.onSurfaceVariant
}

/**
 * Renewals (admin): every vehicle whose subscription or SIM ends within the chosen window, or already has,
 * soonest first -- who to call. Tapping one opens its details, where the subscription is renewed.
 */
@Composable
fun RenewalsScreen(app: App) {
    var devices by remember { mutableStateOf<List<Device>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var window by remember { mutableStateOf(30) }
    var details by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    suspend fun load() {
        error = null
        try {
            devices = app.api.devices()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            error = messageFor(e)
        }
    }
    LaunchedEffect(Unit) { load() }

    val rows = devices.orEmpty()
        .map { Renewal(it, daysUntil(it.subscriptionEndDate), daysUntil(it.simExpiryDate)) }
        .filter { (it.soonest ?: Long.MAX_VALUE) <= window }
        .sortedBy { it.soonest }
    val expired = rows.count { (it.soonest ?: 1L) < 0 }

    // Renewing in the sheet changes the dates: look again when it closes.
    details?.let { id -> VehicleDetailsSheet(app, id) { details = null; scope.launch { load() } } }

    Column(Modifier.fillMaxSize()) {
        Muted(
            tr("renew.hint", "Subscriptions and SIMs that end soon or already have, soonest first. Select a vehicle to renew."),
            Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
        )
        Row(Modifier.padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf(7, 30, 60).forEach { days ->
                FilterChip(
                    selected = window == days,
                    onClick = { window = days },
                    label = { Text(tr("renew.window", "{days} days", "days" to days)) },
                )
            }
        }
        error?.let { Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(16.dp)) }
        if (devices == null) {
            if (error != null) RetryPanel { scope.launch { load() } } else SkeletonRows(5)
            return@Column
        }
        Text(
            tr("renew.summary", "{count} to renew in the next {days} days, {expired} already expired.", "count" to rows.size, "days" to window, "expired" to expired),
            style = MaterialTheme.typography.titleSmall,
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
        )
        if (rows.isEmpty()) {
            Muted(tr("renew.empty", "Nothing to renew in the next {days} days.", "days" to window), Modifier.padding(horizontal = 16.dp))
            return@Column
        }
        LazyColumn(
            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 4.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            items(rows, key = { it.device.deviceId }) { row ->
                Card(Modifier.fillMaxWidth().clickable { details = row.device.deviceId }) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(row.device.label, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                        row.device.ownerUsername?.let { Muted(tr("renew.owner", "Owner: {name}", "name" to it)) }
                        row.subDays?.takeIf { it <= window }?.let { days ->
                            val date = apiDay(row.device.subscriptionEndDate)
                            Text(
                                when {
                                    days < 0 -> tr("renew.sub.expired", "Subscription expired {days} days ago ({date})", "days" to -days, "date" to date)
                                    days == 0L -> tr("renew.sub.today", "Subscription ends today ({date})", "date" to date)
                                    else -> tr("renew.sub.ends", "Subscription ends in {days} days ({date})", "days" to days, "date" to date)
                                },
                                style = MaterialTheme.typography.bodyMedium,
                                color = renewalColor(days),
                                fontWeight = FontWeight.Medium,
                            )
                        }
                        row.simDays?.takeIf { it <= window }?.let { days ->
                            val date = apiDay(row.device.simExpiryDate)
                            Text(
                                when {
                                    days < 0 -> tr("renew.sim.expired", "SIM expired {days} days ago ({date})", "days" to -days, "date" to date)
                                    days == 0L -> tr("renew.sim.today", "SIM expires today ({date})", "date" to date)
                                    else -> tr("renew.sim.ends", "SIM expires in {days} days ({date})", "days" to days, "date" to date)
                                },
                                style = MaterialTheme.typography.bodyMedium,
                                color = renewalColor(days),
                            )
                        }
                    }
                }
            }
        }
    }
}
