package com.gpstracking.nativeapp.data

import android.content.Context
import com.gpstracking.core.Device
import com.gpstracking.core.Fix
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

    fun delete() {
        runCatching { file.delete() }
    }
}
