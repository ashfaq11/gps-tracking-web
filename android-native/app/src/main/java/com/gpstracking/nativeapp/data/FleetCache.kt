package com.gpstracking.nativeapp.data

import android.content.Context
import com.gpstracking.core.Device
import com.gpstracking.core.Fix
import com.gpstracking.core.ServerAlert
import com.gpstracking.core.TripReport
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.File

/**
 * The last vehicle list and positions, kept on the phone so the app opens on them at once
 * (marked with when they were saved) while the real answer loads, instead of on a spinner.
 * Private to the app, tied to the account that was signed in, and deleted on sign-out.
 */
class FleetCache(context: Context) {
    private val file = File(context.filesDir, "fleet-cache.json")
    private val json = Json { ignoreUnknownKeys = true; explicitNulls = false }

    @Serializable
    class Snapshot(
        val userId: Long,
        val savedAtMillis: Long,
        val devices: List<Device>,
        val latest: Map<String, Fix>,
        /** Today's trip report when saved; shown on the next start only if it is still that day. */
        val report: TripReport? = null,
    )

    /** The saved snapshot, only if it belongs to `userId`; null when absent, unreadable or someone else's. */
    fun load(userId: Long?): Snapshot? {
        if (userId == null) return null
        return runCatching { json.decodeFromString(Snapshot.serializer(), file.readText()) }
            .getOrNull()?.takeIf { it.userId == userId }
    }

    fun save(snapshot: Snapshot) {
        runCatching { file.writeText(json.encodeToString(Snapshot.serializer(), snapshot)) }
    }

    /** The first page of the alerts list (newest, no filter), for the same offline reason. */
    @Serializable
    class AlertsSnapshot(val userId: Long, val savedAtMillis: Long, val total: Int, val entries: List<ServerAlert>)

    private val alertsFile = File(context.filesDir, "alerts-cache.json")

    fun loadAlerts(userId: Long?): AlertsSnapshot? {
        if (userId == null) return null
        return runCatching { json.decodeFromString(AlertsSnapshot.serializer(), alertsFile.readText()) }
            .getOrNull()?.takeIf { it.userId == userId }
    }

    fun saveAlerts(snapshot: AlertsSnapshot) {
        runCatching { alertsFile.writeText(json.encodeToString(AlertsSnapshot.serializer(), snapshot)) }
    }

    /** Sign-out: this account's saved vehicles and alerts both go. */
    fun delete() {
        runCatching { file.delete() }
        runCatching { alertsFile.delete() }
    }
}
