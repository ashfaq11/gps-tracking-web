package com.gpstracking.nativeapp

import android.app.Application
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import com.gpstracking.core.ApiClient
import com.gpstracking.nativeapp.alerts.AlertService
import com.gpstracking.nativeapp.alerts.Notifier
import com.gpstracking.nativeapp.data.AlertsSettings
import com.gpstracking.nativeapp.data.AppI18n
import com.gpstracking.nativeapp.data.CrashLog
import com.gpstracking.nativeapp.data.FleetRepository
import com.gpstracking.nativeapp.data.MapPrefs
import com.gpstracking.nativeapp.data.ThemePrefs
import com.gpstracking.nativeapp.data.SavedNotice
import com.gpstracking.nativeapp.data.Session
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import org.maplibre.android.MapLibre
import org.maplibre.android.offline.OfflineManager

/** Map tiles kept on the phone for viewed areas: 200 MB, evicted oldest first. */
private const val AMBIENT_TILE_CACHE_BYTES = 200L * 1024 * 1024

/**
 * The app's few long-lived objects, built once. No DI framework: there are
 * five of them, and they are easier to follow written out here.
 */
class App : Application() {
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    lateinit var session: Session
        private set
    lateinit var api: ApiClient
        private set
    lateinit var fleet: FleetRepository
        private set
    lateinit var alerts: AlertsSettings
        private set
    lateinit var i18n: AppI18n
        private set
    lateinit var map: MapPrefs
        private set
    lateinit var theme: ThemePrefs
        private set

    /** A screen showing itself edge to edge (the maximized history map): the app's top bar steps aside. */
    val immersive = kotlinx.coroutines.flow.MutableStateFlow(false)
    lateinit var crashes: CrashLog
        private set
    lateinit var notices: SavedNotice
        private set

    override fun onCreate() {
        super.onCreate()
        crashes = CrashLog(this).also { it.install() }
        MapLibre.getInstance(this)
        // Tiles already viewed stay on the phone (the default cache is 50 MB),
        // so the map keeps drawing known areas through a tile-server outage.
        runCatching {
            OfflineManager.getInstance(this).setMaximumAmbientCacheSize(
                AMBIENT_TILE_CACHE_BYTES,
                object : OfflineManager.FileSourceCallback {
                    override fun onSuccess() = Unit
                    override fun onError(message: String) = Unit
                },
            )
        }
        session = Session(this)
        alerts = AlertsSettings(this)
        i18n = AppI18n(this)
        map = MapPrefs(this)
        theme = ThemePrefs(this)
        notices = SavedNotice(this)
        api = ApiClient(
            BuildConfig.API_BASE_URL,
            { session.token },
            ApiClient.defaultHttp().newBuilder().addInterceptor(notices).build(),
        )
        fleet = FleetRepository(api, session, scope)
        Notifier.createChannels(this)

        // Live positions only while the app is on screen; with it closed,
        // the alert service (if switched on) holds its own connection.
        ProcessLifecycleOwner.get().lifecycle.addObserver(
            object : DefaultLifecycleObserver {
                override fun onStart(owner: LifecycleOwner) = fleet.startLive()

                override fun onStop(owner: LifecycleOwner) = fleet.stopLive()
            },
        )
    }

    /**
     * Sign this phone out at once: stop background alerts and forget the
     * account -- its vehicles and its unread count, so the next person to
     * sign in does not see them. The server is told afterwards, in the
     * background, so a slow connection never holds up the sign-in screen.
     */
    fun signOut() {
        val token = session.token
        // The switch stays on for the next sign-in; only this account's place in the history goes.
        alerts.alertCursor = null
        AlertService.stop(this)
        fleet.clear()
        session.clear()
        scope.launch { api.logout(token) }
    }
}
