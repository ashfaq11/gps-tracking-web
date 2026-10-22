package com.gpstracking.nativeapp

import android.app.Application
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import com.gpstracking.core.ApiClient
import com.gpstracking.nativeapp.alerts.AlertService
import com.gpstracking.nativeapp.alerts.Notifier
import com.gpstracking.nativeapp.data.AlertHistory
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
    lateinit var history: AlertHistory
        private set
    lateinit var i18n: AppI18n
        private set
    lateinit var map: MapPrefs
        private set
    lateinit var theme: ThemePrefs
        private set
    lateinit var crashes: CrashLog
        private set
    lateinit var notices: SavedNotice
        private set

    override fun onCreate() {
        super.onCreate()
        crashes = CrashLog(this).also { it.install() }
        MapLibre.getInstance(this)
        session = Session(this)
        alerts = AlertsSettings(this)
        history = AlertHistory(this)
        i18n = AppI18n(this)
        map = MapPrefs(this)
        theme = ThemePrefs(this)
        notices = SavedNotice(this)
        api = ApiClient(
            BuildConfig.API_BASE_URL,
            { session.token },
            ApiClient.defaultHttp().newBuilder().addInterceptor(notices).build(),
        )
        fleet = FleetRepository(api, session, alerts, scope)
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
     * account -- its vehicles and its alert history, so the next person to
     * sign in does not see them. The server is told afterwards, in the
     * background, so a slow connection never holds up the sign-in screen.
     */
    fun signOut() {
        val token = session.token
        alerts.set(false)
        AlertService.stop(this)
        fleet.clear()
        history.clear()
        session.clear()
        scope.launch { api.logout(token) }
    }
}
