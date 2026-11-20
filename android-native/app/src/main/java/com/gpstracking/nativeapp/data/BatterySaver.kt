package com.gpstracking.nativeapp.data

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import android.os.PowerManager
import androidx.core.content.ContextCompat
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/** AUTO follows the phone's power state; ON and OFF are the user's say. */
enum class SaverMode { AUTO, ON, OFF }

/**
 * Battery saver: when the phone is low on power the app refreshes its lists and map less often and
 * stops decorative animation. Only the refresh frequency changes -- positions still arrive live
 * and alerts are untouched.
 *
 * Active when the user chose ON, or in AUTO when the system's power-saving mode is on or the
 * battery is at [LOW_PERCENT] or less and not charging.
 */
class BatterySaver(context: Context) {
    private val app = context.applicationContext
    private val prefs = app.getSharedPreferences("battery_saver", Context.MODE_PRIVATE)
    private val modeState = MutableStateFlow(
        prefs.getString(KEY, null)?.let { name -> SaverMode.entries.firstOrNull { it.name == name } } ?: SaverMode.AUTO,
    )
    private val lowPower = MutableStateFlow(readLowPower())
    private val activeState = MutableStateFlow(compute())

    val mode: StateFlow<SaverMode> = modeState.asStateFlow()

    /** True while the saver is slowing the app down. */
    val active: StateFlow<Boolean> = activeState.asStateFlow()

    init {
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context?, intent: Intent?) {
                lowPower.value = readLowPower()
                activeState.value = compute()
            }
        }
        val filter = IntentFilter().apply {
            addAction(Intent.ACTION_BATTERY_CHANGED)
            addAction(PowerManager.ACTION_POWER_SAVE_MODE_CHANGED)
        }
        runCatching { ContextCompat.registerReceiver(app, receiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED) }
    }

    fun set(mode: SaverMode) {
        prefs.edit().putString(KEY, mode.name).apply()
        modeState.value = mode
        activeState.value = compute()
    }

    /** The one place the slow-down is decided: 3 while saving, else 1. */
    fun factor(): Int = if (activeState.value) SLOW_FACTOR else 1

    private fun compute(): Boolean = when (modeState.value) {
        SaverMode.ON -> true
        SaverMode.OFF -> false
        SaverMode.AUTO -> lowPower.value
    }

    private fun readLowPower(): Boolean = runCatching {
        val powerSave = (app.getSystemService(Context.POWER_SERVICE) as? PowerManager)?.isPowerSaveMode == true
        val battery = app.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = battery?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = battery?.getIntExtra(BatteryManager.EXTRA_SCALE, -1) ?: -1
        val status = battery?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
        val charging = status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL
        val percent = if (level >= 0 && scale > 0) level * 100 / scale else 100
        powerSave || (percent <= LOW_PERCENT && !charging)
    }.getOrDefault(false)

    private companion object {
        const val KEY = "mode"
        const val LOW_PERCENT = 20
        const val SLOW_FACTOR = 3
    }
}
