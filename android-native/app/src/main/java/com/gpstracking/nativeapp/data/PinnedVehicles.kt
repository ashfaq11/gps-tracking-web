package com.gpstracking.nativeapp.data

import android.content.Context

/**
 * The vehicles an account pinned to the top of its Vehicles list: kept on this phone, per account, no server
 * involved. Another account on the same phone has its own pins.
 */
class PinnedVehicles(context: Context) {
    private val prefs = context.getSharedPreferences("pinned_vehicles", Context.MODE_PRIVATE)

    private fun key(userId: Long?) = "ids_${userId ?: 0L}"

    fun load(userId: Long?): Set<String> = prefs.getStringSet(key(userId), emptySet()).orEmpty().toSet()

    fun save(userId: Long?, ids: Set<String>) {
        prefs.edit().putStringSet(key(userId), ids).apply()
    }
}
