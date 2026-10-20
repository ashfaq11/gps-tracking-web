package com.gpstracking.nativeapp.data

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/** Body colours a vehicle can be drawn in on the map (null = its artwork's own colour). */
val VEHICLE_COLORS = linkedMapOf(
    "red" to 0xFFDC2626, "white" to 0xFFF1F5F9, "black" to 0xFF1F2937, "silver" to 0xFF9CA3AF,
    "blue" to 0xFF2563EB, "green" to 0xFF16A34A, "yellow" to 0xFFFACC15, "orange" to 0xFFEA580C,
)

/**
 * Each vehicle's chosen map colour, kept on this phone (the server has no
 * colour field, so the web dashboard keeps the default artwork).
 */
class VehicleColors(context: Context) {
    private val prefs = context.getSharedPreferences("vehicle_colors", Context.MODE_PRIVATE)
    private val state = MutableStateFlow(load())
    val colors: StateFlow<Map<String, String>> = state.asStateFlow()

    fun set(deviceId: String, color: String?) {
        prefs.edit().apply { if (color == null) remove(deviceId) else putString(deviceId, color) }.apply()
        state.value = load()
    }

    /** The map image suffix for a vehicle: "car" or "car_red". */
    fun imageFor(deviceId: String, icon: String?): String {
        val type = icon ?: "car"
        return state.value[deviceId]?.takeIf { it in VEHICLE_COLORS }?.let { "${type}_$it" } ?: type
    }

    private fun load(): Map<String, String> =
        prefs.all.mapNotNull { (k, v) -> (v as? String)?.let { k to it } }.toMap()
}
