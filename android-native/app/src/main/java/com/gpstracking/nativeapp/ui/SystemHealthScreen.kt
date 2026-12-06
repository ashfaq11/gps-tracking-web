package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Card
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.gpstracking.core.SlowReport
import com.gpstracking.core.SystemHealth
import com.gpstracking.core.UsageReport
import com.gpstracking.core.parseTime
import com.gpstracking.nativeapp.App
import kotlinx.coroutines.CancellationException
import java.time.Duration
import java.time.Instant

/** Older than these, a figure shows in red: something has stopped. */
private val STALE_FIX: Duration = Duration.ofMinutes(10)
private val STALE_BACKUP: Duration = Duration.ofHours(36)

/** System health (admin): trackers, the newest position, database, backup and errors. */
@Composable
fun SystemHealthScreen(app: App) {
    var health by remember { mutableStateOf<SystemHealth?>(null) }
    var usage by remember { mutableStateOf<UsageReport?>(null) }
    var slow by remember { mutableStateOf<SlowReport?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var reloads by remember { mutableIntStateOf(0) }
    LaunchedEffect(reloads) {
        error = null
        try {
            health = app.api.systemHealth()
            usage = runCatching { app.api.systemUsage() }.getOrNull()
            // Nice to have: a failure here must not spoil the rest of the page.
            slow = runCatching { app.api.systemSlow() }.getOrNull()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            error = messageFor(e)
        }
    }
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Muted(tr("system.subtitle", "Is everything working? Red means something needs a look."))
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        val h = health
        if (h != null) {
            val now = Instant.now()
            fun old(at: String?, limit: Duration): Boolean =
                parseTime(at)?.let { Duration.between(it, now) > limit } ?: true
            val g = h.gateway
            val gatewayRows = when {
                g == null -> listOf(Triple(tr("system.gateway", "Tracker gateway"), "--", false))
                !g.running -> listOf(
                    Triple(tr("system.gateway", "Tracker gateway"), tr("system.gatewayDown", "Not running") + " · " + agoText(parseTime(g.updatedAt)), true),
                )
                else -> listOf(
                    Triple(tr("system.gateway", "Tracker gateway"), tr("system.gatewayRunning", "Running"), false),
                    Triple(tr("system.gatewayConnected", "Trackers connected · packets/min"), "${g.connected} · ${g.packetsPerMin}", false),
                    Triple(
                        tr("system.gatewayUptime", "Gateway running for"),
                        uptime(parseTime(g.startedAt)?.let { Duration.between(it, now).seconds.coerceAtLeast(0) }),
                        false,
                    ),
                )
            }
            val rows = gatewayRows + listOf(
                Triple(tr("system.trackersReporting", "Trackers reporting (10 min)"), "${h.trackersReporting} / ${h.trackersKnown}", h.trackersKnown > 0 && h.trackersReporting == 0),
                Triple(tr("system.lastFix", "Newest position"), h.lastFixAt?.let { agoText(parseTime(it)) } ?: "--", old(h.lastFixAt, STALE_FIX)),
                Triple(tr("system.fixesLastHour", "Positions in the last hour"), "${h.fixesLastHour}", false),
                Triple(tr("system.totalFixes", "Positions stored"), "%,d".format(h.totalFixes), false),
                Triple(tr("system.dbSize", "Database size"), bytes(h.dbBytes), false),
                Triple(
                    tr("system.backup", "Last backup"),
                    h.backupAt?.let { "${agoText(parseTime(it))} · ${bytes(h.backupBytes)} · ${h.backupCount}" }
                        ?: h.maintenanceAt?.let {
                            val status = when (h.maintenanceBackupOk) {
                                true -> tr("system.backupOk", "Backup completed")
                                false -> tr("system.backupFailed", "Backup failed")
                                null -> null
                            }
                            listOfNotNull(status, agoText(parseTime(it))).joinToString(" · ")
                        } ?: "--",
                    h.maintenanceBackupOk == false || old(h.backupAt ?: h.maintenanceAt, STALE_BACKUP),
                ),
                Triple(
                    tr("system.drive", "Google Drive copy"),
                    when (h.driveStatus) {
                        "ok" -> tr("system.driveOk", "Copied") + " · " + agoText(parseTime(h.maintenanceAt))
                        "failed" -> tr("system.driveFailed", "Failed") + (h.driveNote?.let { " · $it" } ?: "")
                        "off" -> tr("system.driveOff", "Not set up")
                        else -> "--"
                    },
                    h.driveStatus == "failed" || h.maintenanceBackupOk == false,
                ),
                Triple(tr("system.errors", "Errors this week"), h.errorsThisWeek?.toString() ?: "--", (h.errorsThisWeek ?: 0) > 0),
                Triple(tr("system.uptime", "API running for"), uptime(h.uptimeSeconds), false),
            )
            Card(Modifier.fillMaxWidth()) {
                rows.forEachIndexed { i, (label, value, bad) ->
                    if (i > 0) HorizontalDivider()
                    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp)) {
                        Text(label, Modifier.weight(1f), color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text(value, fontWeight = FontWeight.SemiBold, color = if (bad) Tones.danger else MaterialTheme.colorScheme.onSurface)
                    }
                }
            }
        } else if (error == null) {
            AppLoadingMark()
        }
        usage?.let { u ->
            Text(tr("system.usage.title", "Usage today"), fontWeight = FontWeight.SemiBold)
            Card(Modifier.fillMaxWidth()) {
                if (u.accounts.isEmpty()) {
                    Muted(tr("system.usage.none", "No one has used the API yet today."), Modifier.padding(16.dp))
                }
                u.accounts.forEachIndexed { i, a ->
                    if (i > 0) HorizontalDivider()
                    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp)) {
                        Row {
                            Text(a.username, Modifier.weight(1f), fontWeight = FontWeight.SemiBold)
                            Text("${a.requests} · ${a.writes} ${tr("system.usage.writes", "Changes").lowercase()}")
                        }
                        Muted(
                            a.areas.entries.take(3).joinToString(" · ") { "${it.key} ${it.value}" } +
                                (a.lastAt?.let { " — " + agoText(parseTime(it)) } ?: ""),
                        )
                    }
                }
            }
        }
        slow?.takeIf { it.routes.isNotEmpty() }?.let { s ->
            Text(tr("system.slow.title", "Slowest API routes"), fontWeight = FontWeight.SemiBold)
            Muted(tr("system.slow.note", "Since the API last restarted. Red = 95th percentile over the slow limit."))
            Card(Modifier.fillMaxWidth()) {
                s.routes.take(10).forEachIndexed { i, r ->
                    if (i > 0) HorizontalDivider()
                    val bad = r.p95Ms >= s.slowMs
                    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp)) {
                        Text(
                            r.route.replace(" /api/v1", " "),
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.SemiBold,
                            color = if (bad) Tones.danger else MaterialTheme.colorScheme.onSurface,
                        )
                        Muted(
                            buildList {
                                add(tr("system.slow.requests", "{n} requests", "n" to r.count))
                                add(tr("system.slow.avg", "avg {n} ms", "n" to Math.round(r.avgMs)))
                                add(tr("system.slow.p95", "p95 {n} ms", "n" to Math.round(r.p95Ms)))
                                add(tr("system.slow.max", "max {n} ms", "n" to Math.round(r.maxMs)))
                                if (r.slow > 0) add(tr("system.slow.slowCount", "{n} slow", "n" to r.slow))
                                if (r.errors > 0) add(tr("system.slow.errors", "{n} errors", "n" to r.errors))
                            }.joinToString(" · "),
                        )
                    }
                }
            }
        }
        OutlinedButton(onClick = { reloads++ }) { Text(tr("geofence.refresh", "Refresh")) }
    }
}

private fun bytes(n: Long?): String {
    if (n == null) return "--"
    val units = listOf("B", "KB", "MB", "GB", "TB")
    var value = n.toDouble()
    var unit = 0
    while (value >= 1024 && unit < units.lastIndex) {
        value /= 1024
        unit++
    }
    return if (value < 10 && unit > 0) "%.1f %s".format(value, units[unit]) else "%.0f %s".format(value, units[unit])
}

private fun uptime(seconds: Long?): String {
    if (seconds == null) return "--"
    val d = seconds / 86_400
    val h = (seconds % 86_400) / 3_600
    val m = (seconds % 3_600) / 60
    return if (d > 0) "${d}d ${h}h" else if (h > 0) "${h}h ${m}m" else "${m}m"
}
