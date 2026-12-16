package com.gpstracking.nativeapp

import android.app.Application
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import com.gpstracking.core.ApiClient
import com.gpstracking.nativeapp.alerts.AlertService
import com.gpstracking.nativeapp.alerts.Notifier
import com.gpstracking.nativeapp.data.AlertsSettings
import com.gpstracking.nativeapp.data.AppLock
import com.gpstracking.nativeapp.data.BatterySaver
import com.gpstracking.nativeapp.data.AppI18n
import com.gpstracking.nativeapp.data.CrashLog
import com.gpstracking.nativeapp.data.FleetCache
import com.gpstracking.nativeapp.data.FleetRepository
import com.gpstracking.nativeapp.data.MapPrefs
import com.gpstracking.nativeapp.data.NetworkMonitor
import com.gpstracking.nativeapp.ui.UiText
import com.gpstracking.nativeapp.data.ThemePrefs
import com.gpstracking.nativeapp.data.SavedNotice
import com.gpstracking.nativeapp.data.Session
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.maplibre.android.MapLibre

/** How often the open app says so (see App.startPresence). */
private const val PRESENCE_EVERY_MS = 5 * 60 * 1000L

/** The home-screen widgets are redrawn at most this often. */
private const val WIDGET_EVERY_MS = 3_000L

/**
 * The app's few long-lived objects, built once. No DI framework: there are
 * five of them, and they are easier to follow written out here.
 */
@dagger.hilt.android.HiltAndroidApp
class App : Application() {
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    lateinit var session: Session
        private set
    lateinit var api: ApiClient
    /** Same server and cache, but pings the live socket every 2 minutes, not 25 s: the alert
     *  service holds it all day in the background, where each ping wakes the radio. */
    lateinit var backgroundApi: ApiClient
        private set
    lateinit var fleet: FleetRepository
        private set
    lateinit var alerts: AlertsSettings
        private set
    lateinit var i18n: AppI18n
        private set
    lateinit var network: NetworkMonitor
        private set
    lateinit var map: MapPrefs
        private set
    lateinit var theme: ThemePrefs
        private set
    lateinit var saver: BatterySaver
        private set
    lateinit var lock: AppLock
        private set

    /** A screen showing itself edge to edge (the maximized history map): the app's top bar steps aside. */
    val immersive = kotlinx.coroutines.flow.MutableStateFlow(false)
    lateinit var crashes: CrashLog
        private set
    lateinit var notices: SavedNotice
        private set
    lateinit var updates: com.gpstracking.nativeapp.data.UpdateChecker
        private set
    /** The Update button: downloads the APK in the app and installs it. */
    lateinit var installer: com.gpstracking.nativeapp.data.UpdateInstaller
        private set
    lateinit var announcements: com.gpstracking.nativeapp.data.AnnouncementFeed
        private set
    lateinit var addresses: com.gpstracking.nativeapp.data.AddressRepository
        private set

    /** Vehicles pinned to the top of the list, per account, on this phone. */
    lateinit var pins: com.gpstracking.nativeapp.data.PinnedVehicles
    lateinit var antiTheft: com.gpstracking.nativeapp.data.AntiTheftState
    lateinit var ignitionHealth: com.gpstracking.nativeapp.data.IgnitionHealthState
    lateinit var support: com.gpstracking.nativeapp.data.SupportState
        private set
    lateinit var savedPlaces: com.gpstracking.nativeapp.data.SavedPlacesState
        private set

    /** The first-run tour (shown once per account, again from Settings). */
    lateinit var tour: com.gpstracking.nativeapp.data.TourPrefs
        private set

    override fun onCreate() {
        super.onCreate()
        crashes = CrashLog(this).also { it.install() }
        MapLibre.getInstance(this)
        session = Session(this)
        alerts = AlertsSettings(this)
        i18n = AppI18n(this)
        UiText.i18n = i18n
        network = NetworkMonitor(this)
        map = MapPrefs(this)
        theme = ThemePrefs(this)
        saver = BatterySaver(this)
        lock = AppLock(this)
        notices = SavedNotice(this)
        val http = ApiClient.defaultHttp().newBuilder()
            .addInterceptor(notices)
            // The vehicle list and summary come back with an ETag (private, no-cache): this
            // cache turns "nothing changed" into a body-less 304 instead of the whole list.
            .cache(okhttp3.Cache(java.io.File(cacheDir, "http"), 10L * 1024 * 1024))
            .build()
        api = ApiClient(BuildConfig.API_BASE_URL, { session.token }, http)
        backgroundApi = ApiClient(
            BuildConfig.API_BASE_URL,
            { session.token },
            http.newBuilder().pingInterval(2, java.util.concurrent.TimeUnit.MINUTES).build(),
        )
        fleet = FleetRepository(
            api, session, scope, FleetCache(this),
            com.gpstracking.nativeapp.data.RoomDayStore(com.gpstracking.nativeapp.data.OfflineDb.open(this).dayTrails()),
        ) { saver.factor() }
        Notifier.createChannels(this)
        // Its own plain client: this one talks to the web site, not the API.
        updates = com.gpstracking.nativeapp.data.UpdateChecker(this, ApiClient.defaultHttp())
        installer = com.gpstracking.nativeapp.data.UpdateInstaller(this, ApiClient.defaultHttp(), scope).also { it.cleanup() }
        announcements = com.gpstracking.nativeapp.data.AnnouncementFeed(this)
        addresses = com.gpstracking.nativeapp.data.AddressRepository(this, api, scope)
        tour = com.gpstracking.nativeapp.data.TourPrefs(this)
        pins = com.gpstracking.nativeapp.data.PinnedVehicles(this)
        antiTheft = com.gpstracking.nativeapp.data.AntiTheftState(api)
        ignitionHealth = com.gpstracking.nativeapp.data.IgnitionHealthState(api)
        support = com.gpstracking.nativeapp.data.SupportState(api)
        savedPlaces = com.gpstracking.nativeapp.data.SavedPlacesState(api)

        // The home-screen widget, redrawn from the list the app loads anyway: no extra request.
        // Not on the main thread (checking for placed widgets and updating them are binder calls) and
        // at most once every few seconds, however fast live positions arrive -- it used to run on the
        // UI thread for every update of the list.
        var crashSent = false
        var widgetAt = 0L
        scope.launch {
            fleet.devices.collectLatest { devices ->
                // Signed in and online (the list just loaded): send the crash the last run saved.
                if (!crashSent && devices.isNotEmpty()) {
                    crashSent = true
                    // Its own job: the next list must not cancel a half-sent report.
                    scope.launch { crashes.sendPending(api) }
                }
                // At most once per WIDGET_EVERY_MS: a newer list cancels this wait and works it out again,
                // so a burst renders once, and the last list still gets drawn.
                delay((widgetAt + WIDGET_EVERY_MS - System.currentTimeMillis()).coerceAtLeast(0))
                widgetAt = System.currentTimeMillis()
                withContext(Dispatchers.Default) {
                    if (devices.isNotEmpty() && com.gpstracking.nativeapp.widget.FleetWidget.isPlaced(this@App)) {
                        com.gpstracking.nativeapp.widget.FleetWidget.render(this@App, devices, signedIn = session.token != null)
                    }
                    if (devices.isNotEmpty() && com.gpstracking.nativeapp.widget.VehicleWidget.isPlaced(this@App)) {
                        com.gpstracking.nativeapp.widget.VehicleWidget.render(this@App, devices, fleet.latest.value, signedIn = session.token != null)
                    }
                }
            }
        }

        // Live positions only while the app is on screen; with it closed,
        // the alert service (if switched on) holds its own connection.
        ProcessLifecycleOwner.get().lifecycle.addObserver(
            object : DefaultLifecycleObserver {
                override fun onStart(owner: LifecycleOwner) {
                    fleet.startLive()
                    lock.onForeground()
                    startPresence()
                }

                override fun onStop(owner: LifecycleOwner) {
                    fleet.stopLive()
                    lock.onBackground()
                    stopPresence()
                }
            },
        )

        // Back online, or moved to another network: reconnect the live feed now rather than after its
        // backoff, and reload what failed while offline. Only with the app on screen -- in the background
        // there is no live feed here to reconnect (the alert service has its own).
        scope.launch {
            network.back.collect {
                if (ProcessLifecycleOwner.get().lifecycle.currentState.isAtLeast(androidx.lifecycle.Lifecycle.State.STARTED)) {
                    fleet.onNetworkBack()
                }
            }
        }
    }

    private var presenceJob: Job? = null

    /**
     * Says to the server that the app is really OPEN -- once as it comes to the foreground and then every five
     * minutes while it stays there -- so the Users page's "last active" means a person using it. Only the
     * foreground path calls this: alert polling, workers and receivers never do, and the server ignores ordinary
     * requests for this. Signed out or inside an admin's view-as session there is nothing to say. Failures are
     * ignored; the next tick simply tries again.
     */
    private fun startPresence() {
        presenceJob?.cancel()
        presenceJob = scope.launch {
            while (isActive) {
                if (session.token != null && !session.viewing.value) {
                    try {
                        api.markActive("android", BuildConfig.VERSION_NAME)
                        support.refresh() // the foreground tick also keeps the Support badge fresh
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: Exception) {
                        // not worth telling anyone
                    }
                }
                delay(PRESENCE_EVERY_MS)
            }
        }
    }

    private fun stopPresence() {
        presenceJob?.cancel()
        presenceJob = null
    }

    /**
     * Sign this phone out at once: stop background alerts and forget the
     * account -- its vehicles and its unread count, so the next person to
     * sign in does not see them. The server is told afterwards, in the
     * background, so a slow connection never holds up the sign-in screen.
     */
    /** Admin support: show the app as another account sees it (read-only), from a session the API opened. */
    fun startView(login: com.gpstracking.core.LoginResponse) {
        fleet.clear()
        savedPlaces.clear()
        ignitionHealth.invalidate()
        antiTheft.invalidate()
        session.startView(login)
        scope.launch { fleet.refresh() }
    }

    /** Leave the view: end its server session and go back to the admin's own account. */
    fun exitView() {
        val viewToken = session.token
        fleet.clear()
        savedPlaces.clear()
        ignitionHealth.invalidate()
        antiTheft.invalidate()
        session.endView()
        scope.launch {
            api.logout(viewToken)
            fleet.refresh()
        }
    }

    private var aiStatusAt = 0L
    private var aiStatusUser: Long? = null
    private var aiStatusValue = false

    /**
     * Whether Ask AI is on, asked of the server at most once every ten minutes per account: the Dashboard,
     * More and Ask AI screens all need it, and it hardly ever changes. A failure throws and is not kept.
     */
    suspend fun aiEnabled(): Boolean {
        val user = session.user.value?.id
        val now = android.os.SystemClock.elapsedRealtime()
        if (aiStatusAt != 0L && aiStatusUser == user && now - aiStatusAt < 10 * 60_000L) return aiStatusValue
        val enabled = api.aiStatus().enabled
        aiStatusValue = enabled
        aiStatusUser = user
        aiStatusAt = now
        return enabled
    }

    fun signOut() {
        val token = session.token
        // The switch stays on for the next sign-in; only this account's place in the history goes.
        alerts.alertCursor = null
        AlertService.stop(this)
        fleet.clear()
        savedPlaces.clear()
        support.clear()
        aiStatusAt = 0L
        ignitionHealth.invalidate()
        antiTheft.invalidate()
        session.clear()
        // The home-screen widget must not keep showing this account's vehicles.
        com.gpstracking.nativeapp.widget.FleetWidget.render(this, null, signedIn = false)
        scope.launch { api.logout(token) }
    }
}
