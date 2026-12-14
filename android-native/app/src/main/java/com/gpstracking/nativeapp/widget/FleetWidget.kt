package com.gpstracking.nativeapp.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.widget.RemoteViews
import com.gpstracking.core.Device
import com.gpstracking.core.DeviceStatus
import com.gpstracking.core.formatClock
import com.gpstracking.core.formatDurationMin
import com.gpstracking.core.parseTime
import com.gpstracking.core.statusOf
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.MainActivity
import com.gpstracking.nativeapp.R
import com.gpstracking.nativeapp.ui.UiText
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import java.time.Duration
import java.time.Instant

/**
 * A home-screen widget with the fleet's live status: how many vehicles are moving,
 * halted or not reporting, and the first few with what each is doing.
 *
 * Built to cost the server next to nothing. The system refreshes it every 30
 * minutes at most (its shortest period) with one `GET /devices` -- which the app's
 * HTTP cache turns into a body-less 304 when nothing changed -- and the app redraws
 * it from the list it has already loaded, with no request at all, every time the
 * list refreshes. The ↻ button asks for a fresh look on demand.
 */
class FleetWidgetProvider : AppWidgetProvider() {
    // goAsync keeps the process alive until the look at the server is done; without it
    // Android may end a cold process as soon as these return, leaving the widget unchanged.
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        val pending = goAsync()
        FleetWidget.refreshFromServer(context) { pending.finish() }
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        if (intent.action == FleetWidget.ACTION_REFRESH) {
            val pending = goAsync()
            FleetWidget.refreshFromServer(context) { pending.finish() }
        }
    }
}

object FleetWidget {
    const val ACTION_REFRESH = "com.gpstracking.nativeapp.widget.REFRESH"
    private const val MAX_ROWS = 4
    internal const val BROADCAST_BUDGET_MS = 9_000L
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val ROWS = listOf(
        Triple(R.id.row0, R.id.dot0, R.id.name0) to R.id.status0,
        Triple(R.id.row1, R.id.dot1, R.id.name1) to R.id.status1,
        Triple(R.id.row2, R.id.dot2, R.id.name2) to R.id.status2,
        Triple(R.id.row3, R.id.dot3, R.id.name3) to R.id.status3,
    )

    private fun ids(context: Context): IntArray {
        val manager = AppWidgetManager.getInstance(context)
        return manager.getAppWidgetIds(ComponentName(context, FleetWidgetProvider::class.java))
    }

    /** True when at least one widget is on a home screen -- nothing is drawn or fetched otherwise. */
    fun isPlaced(context: Context): Boolean = ids(context).isNotEmpty()

    /** One look at the server, then redraw. Fails quietly into an "offline" line. */
    fun refreshFromServer(context: Context, done: () -> Unit = {}) {
        val app = context.applicationContext as App
        if (!isPlaced(context)) { done(); return }
        scope.launch {
            try {
                // Kept under Android's time for a broadcast; past it, the "offline" line as before.
                val devices = if (app.session.token == null) null else
                    withTimeoutOrNull(BROADCAST_BUDGET_MS) { runCatching { app.api.devices() }.getOrNull() }
                render(context, devices, signedIn = app.session.token != null)
            } finally {
                done()
            }
        }
    }

    /** Redraw from a list the app already has -- no request. */
    fun render(context: Context, devices: List<Device>?, signedIn: Boolean) {
        val manager = AppWidgetManager.getInstance(context)
        val ids = ids(context)
        if (ids.isEmpty()) return
        val views = build(context, devices, signedIn)
        ids.forEach { manager.updateAppWidget(it, views) }
    }

    private fun build(context: Context, devices: List<Device>?, signedIn: Boolean): RemoteViews {
        val views = RemoteViews(context.packageName, R.layout.widget_fleet)
        views.setTextViewText(R.id.title, UiText.t("native.widget.title", "Fleet"))
        val open = PendingIntent.getActivity(
            context, 0, Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        views.setOnClickPendingIntent(R.id.widget_root, open)
        val refresh = PendingIntent.getBroadcast(
            context, 1, Intent(context, FleetWidgetProvider::class.java).setAction(ACTION_REFRESH),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        views.setOnClickPendingIntent(R.id.refresh, refresh)
        ROWS.forEach { views.setViewVisibility(it.first.first, android.view.View.GONE) }
        views.setTextViewText(R.id.updated, "")
        when {
            !signedIn -> views.setTextViewText(R.id.summary, UiText.t("native.widget.signIn", "Sign in to see your vehicles"))
            devices == null -> views.setTextViewText(R.id.summary, UiText.t("native.widget.error", "Can't reach the server"))
            devices.isEmpty() -> views.setTextViewText(R.id.summary, UiText.t("native.widget.empty", "No vehicles yet"))
            else -> fill(views, devices)
        }
        return views
    }

    private enum class Kind { MOVING, HALTED, SEEN, OFFLINE }

    private fun kindOf(d: Device, now: Instant): Kind = when (statusOf(d.lastSeen, now)) {
        DeviceStatus.LIVE -> if (d.haltedSince != null) Kind.HALTED else Kind.MOVING
        DeviceStatus.IDLE -> Kind.SEEN
        else -> Kind.OFFLINE
    }

    private fun minutesSince(time: String?, now: Instant): Double? =
        parseTime(time)?.let { Duration.between(it, now).toMinutes().coerceAtLeast(0).toDouble() }

    private fun fill(views: RemoteViews, devices: List<Device>) {
        val now = Instant.now()
        val withKind = devices.map { it to kindOf(it, now) }
        val moving = withKind.count { it.second == Kind.MOVING }
        val halted = withKind.count { it.second == Kind.HALTED }
        val away = withKind.count { it.second == Kind.SEEN || it.second == Kind.OFFLINE }
        views.setTextViewText(
            R.id.summary,
            UiText.t(
                "native.widget.summary", "{moving} moving · {halted} halted · {offline} not reporting",
                "moving" to moving, "halted" to halted, "offline" to away,
            ),
        )
        // Moving first, then halted, then the rest by how recently they reported.
        val shown = withKind.sortedWith(
            compareBy<Pair<Device, Kind>>({ it.second.ordinal }, { minutesSince(it.first.lastSeen, now) ?: Double.MAX_VALUE }),
        ).take(MAX_ROWS)
        shown.forEachIndexed { i, (d, kind) ->
            val (ids, status) = ROWS[i]
            val (row, dot, name) = ids
            views.setViewVisibility(row, android.view.View.VISIBLE)
            views.setTextViewText(name, d.label)
            views.setTextColor(
                dot,
                when (kind) {
                    Kind.MOVING -> Color.parseColor("#16A34A")
                    Kind.HALTED -> Color.parseColor("#6366F1")
                    Kind.SEEN -> Color.parseColor("#F59E0B")
                    Kind.OFFLINE -> Color.parseColor("#94A3B8")
                },
            )
            views.setTextViewText(
                status,
                when (kind) {
                    Kind.MOVING -> UiText.t("native.widget.moving", "Moving")
                    Kind.HALTED -> UiText.t("native.widget.halted", "Halted {duration}", "duration" to formatDurationMin(minutesSince(d.haltedSince, now) ?: 0.0))
                    Kind.SEEN, Kind.OFFLINE -> UiText.t("native.widget.seen", "Seen {ago} ago", "ago" to formatDurationMin(minutesSince(d.lastSeen, now) ?: 0.0))
                },
            )
        }
        views.setTextViewText(R.id.updated, UiText.t("native.widget.updated", "Updated {time}", "time" to formatClock(now)))
    }
}
