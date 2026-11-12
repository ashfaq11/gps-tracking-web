package com.gpstracking.nativeapp.widget

import android.app.PendingIntent
import android.content.Intent
import android.graphics.drawable.Icon
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import com.gpstracking.core.DeviceStatus
import com.gpstracking.core.statusOf
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.MainActivity
import com.gpstracking.nativeapp.R
import com.gpstracking.nativeapp.ui.UiText
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/**
 * A Quick Settings tile: "Fleet" with how many vehicles are moving. It reads the
 * list the app already has and, when the shade opens, takes one look at the server
 * (a cached 304 when nothing changed). Tapping it opens the app.
 */
class FleetTileService : TileService() {
    private var scope: CoroutineScope? = null

    override fun onStartListening() {
        super.onStartListening()
        val app = application as App
        draw(app.fleet.devices.value.let { devs -> devs.count { statusOf(it.lastSeen) == DeviceStatus.LIVE && it.haltedSince == null } }, app.session.token != null)
        if (app.session.token == null) return
        val s = CoroutineScope(SupervisorJob() + Dispatchers.IO).also { scope = it }
        s.launch {
            val devices = runCatching { app.api.devices() }.getOrNull() ?: return@launch
            draw(devices.count { statusOf(it.lastSeen) == DeviceStatus.LIVE && it.haltedSince == null }, true)
        }
    }

    override fun onStopListening() {
        scope?.cancel()
        scope = null
        super.onStopListening()
    }

    override fun onClick() {
        val intent = Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (Build.VERSION.SDK_INT >= 34) {
            startActivityAndCollapse(PendingIntent.getActivity(this, 0, intent, PendingIntent.FLAG_IMMUTABLE))
        } else {
            @Suppress("DEPRECATION")
            startActivityAndCollapse(intent)
        }
    }

    private fun draw(moving: Int, signedIn: Boolean) {
        val tile = qsTile ?: return
        tile.icon = Icon.createWithResource(this, R.drawable.ic_tile_fleet)
        tile.label = UiText.t("native.widget.title", "Fleet")
        tile.state = if (signedIn && moving > 0) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
        if (Build.VERSION.SDK_INT >= 29) {
            tile.subtitle = when {
                !signedIn -> UiText.t("native.widget.signInShort", "Sign in")
                else -> UiText.t("native.widget.tileMoving", "{moving} moving", "moving" to moving)
            }
        }
        tile.updateTile()
    }
}
