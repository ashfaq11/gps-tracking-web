package com.gpstracking.nativeapp.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.gpstracking.core.ApiException
import com.gpstracking.core.PacketEntry
import com.gpstracking.core.parseTime
import com.gpstracking.nativeapp.App
import kotlinx.coroutines.CancellationException
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

private const val PACKET_POLL_MS = 5_000L
private const val PACKET_KEEP = 200
private const val CAPTURE_MINUTES = 30

private val IST: ZoneId = ZoneId.of("Asia/Kolkata")
private val STAMP: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss", Locale.ENGLISH).withZone(IST)
private val CLOCK: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm:ss", Locale.ENGLISH).withZone(IST)

/** `2026-11-24 10:42:03 IST IN  HEARTBEAT #0012 <summary> | raw <hex>` -- the same line as the web app copies. */
internal fun packetLine(p: PacketEntry): String {
    val stamp = parseTime(p.at)?.let { STAMP.format(it) } ?: "--"
    val serial = p.serial?.let { " #" + it.toString().padStart(4, '0') } ?: ""
    val crc = if (p.crcOk) "" else " [bad CRC]"
    return "$stamp IST ${p.direction.uppercase().padEnd(3)} ${p.name}$serial$crc ${p.summary} | raw ${p.hex}"
}

/** The whole log in time order, oldest first (the list itself is newest first). */
internal fun packetText(packets: List<PacketEntry>): String =
    packets.sortedBy { it.id }.joinToString("\n") { packetLine(it) }

/**
 * What the tracker sends and what the gateway answers, recorded for a while and shown raw and in words,
 * so a problem such as the ignition can be diagnosed from the real packets. Admin only (its parent,
 * the tracker section, is). Nothing starts by itself: a capture is started with the button and switches
 * itself off after 30 minutes. Polls every 5 s while capturing, and only while this is on screen.
 * Shows nothing on an older server.
 */
@Composable
fun PacketLogSection(app: App, deviceId: String) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    // null until the first answer; false on a server without packet capture.
    var supported by remember(deviceId) { mutableStateOf<Boolean?>(null) }
    var capturing by remember(deviceId) { mutableStateOf(false) }
    var until by remember(deviceId) { mutableStateOf<String?>(null) }
    var packets by remember(deviceId) { mutableStateOf<List<PacketEntry>>(emptyList()) }
    var showRaw by remember(deviceId) { mutableStateOf(false) }
    var busy by remember(deviceId) { mutableStateOf(false) }
    var error by remember(deviceId) { mutableStateOf<String?>(null) }
    var copied by remember(deviceId) { mutableStateOf(false) }
    // Bumped to look again right away (after a start or a stop).
    var refresh by remember(deviceId) { mutableStateOf(0) }

    // Polls only while the app is in front.
    val lifecycle = androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(deviceId, refresh, lifecycle) {
        lifecycle.repeatOnLifecycle(androidx.lifecycle.Lifecycle.State.STARTED) {
            while (true) {
                var again = false
                try {
                    val newest = packets.maxOfOrNull { it.id } ?: 0L
                    val answer = app.api.trackerPackets(deviceId, newest)
                    supported = true
                    capturing = answer.capturing
                    until = answer.until
                    error = null
                    val known = packets.map { it.id }.toSet()
                    val fresh = answer.packets.filter { it.id !in known }
                    if (fresh.isNotEmpty()) packets = (fresh + packets).sortedByDescending { it.id }.take(PACKET_KEEP)
                    again = answer.capturing
                } catch (e: CancellationException) {
                    throw e
                } catch (e: ApiException) {
                    if (e.status == 404 || e.status == 405) {
                        supported = false
                    } else {
                        if (supported == null) supported = true
                        error = messageFor(e)
                        again = capturing
                    }
                } catch (e: Exception) {
                    if (supported == null) supported = true
                    error = messageFor(e)
                    again = capturing
                }
                if (!again) break
                delay(PACKET_POLL_MS)
            }
        }
    }
    LaunchedEffect(copied) {
        if (copied) {
            delay(2_000)
            copied = false
        }
    }

    // Read here, in composition: the click handlers below are not composable.
    val title = tr("packets.title", "Packet log")
    val intro = tr(
        "packets.intro",
        "Records what this tracker sends, raw and in words, so a problem such as ignition can be diagnosed. Turn the key on and off, then copy the log.",
    )
    val untilClock = parseTime(until)?.let { CLOCK.format(it) } ?: "--"
    val status = if (capturing) tr("packets.capturingUntil", "Capturing until {time}", "time" to untilClock) else tr("packets.notCapturing", "Not capturing")
    val startLabel = tr("packets.start", "Capture {minutes} minutes", "minutes" to CAPTURE_MINUTES)
    val stopLabel = tr("packets.stop", "Stop")
    val rawLabel = tr("packets.raw", "Show raw hex")
    val copyLabel = tr("packets.copy", "Copy")
    val copiedLabel = tr("packets.copied", "Copied")
    val noneLabel = tr("packets.none", "No packets yet. Wait for the tracker to report.")

    if (supported != true) return

    fun act(start: Boolean) {
        busy = true
        error = null
        scope.launch {
            try {
                val state = if (start) app.api.startPacketCapture(deviceId, CAPTURE_MINUTES) else app.api.stopPacketCapture(deviceId)
                capturing = state.capturing
                until = state.until
                refresh += 1
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                error = messageFor(e)
            }
            busy = false
        }
    }

    HorizontalDivider()
    Text(title, fontWeight = FontWeight.SemiBold)
    Muted(intro)
    Text(status, style = MaterialTheme.typography.bodySmall)
    ErrorText(error)
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        if (capturing) {
            OutlinedButton(onClick = { act(false) }, enabled = !busy) { Text(stopLabel) }
        } else {
            Button(onClick = { act(true) }, enabled = !busy) { Text(startLabel) }
        }
        OutlinedButton(
            onClick = {
                val manager = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                manager.setPrimaryClip(ClipData.newPlainText("Packet log", packetText(packets)))
                copied = true
            },
            enabled = packets.isNotEmpty(),
        ) { Text(if (copied) copiedLabel else copyLabel) }
    }
    Row(verticalAlignment = Alignment.CenterVertically) {
        Switch(checked = showRaw, onCheckedChange = { showRaw = it })
        Spacer(Modifier.width(8.dp))
        Text(rawLabel)
    }
    if (packets.isEmpty() && capturing) Muted(noneLabel)
    packets.forEach { p ->
        Column(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
            val clock = parseTime(p.at)?.let { CLOCK.format(it) } ?: "--"
            val serial = p.serial?.let { " #$it" } ?: ""
            val crc = if (p.crcOk) "" else " · bad CRC"
            Text(
                "$clock  ${p.direction.uppercase()}  ${p.name}$serial$crc",
                style = MaterialTheme.typography.bodySmall,
                fontWeight = FontWeight.SemiBold,
                color = if (p.crcOk) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.error,
            )
            if (p.summary.isNotBlank()) Text(p.summary, style = MaterialTheme.typography.bodySmall)
            if (showRaw) Text(p.hex, fontFamily = FontFamily.Monospace, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}
