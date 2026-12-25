package com.gpstracking.nativeapp.ui

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import com.gpstracking.nativeapp.alerts.AlertService
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.unit.dp
import androidx.compose.ui.Alignment
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Box
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.Menu
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.Place
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.DateRange
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationRail
import androidx.compose.material3.NavigationRailItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.foundation.layout.Column
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import com.gpstracking.nativeapp.data.ThemeMode
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavHostController
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.alerts.Notifier
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import java.time.LocalDate

/** `key` is the screen's own title; `shortKey` is the label under the icon, short enough for six tabs on a narrow phone. */
private data class Tab(
    val route: String,
    val key: String,
    val fallback: String,
    val icon: ImageVector,
    val shortKey: String = key,
    val shortFallback: String = fallback,
)

private val TABS = listOf(
    Tab("dashboard", "nav.dashboard", "Dashboard", Icons.Default.Home, "native.tab.home", "Home"),
    Tab("vehicles", "nav.devices", "Vehicles", Icons.AutoMirrored.Filled.List),
    Tab("map", "nav.liveMap", "Live map", Icons.Default.LocationOn, "native.tab.live", "Live"),
    Tab("history", "nav.history", "History", HistoryIcon),
    Tab("more", "native.nav.more", "More", Icons.Default.Menu),
)

/** Page titles for routes that are not tabs. */
private val TITLES = mapOf(
    "reports" to ("nav.reports" to "Reports"),
    "ask-ai" to ("native.ai.title" to "GPS AI"),
    "geofences" to ("nav.geofences" to "Geofences"),
    "geofence/{id}" to ("geofence.editTitle" to "Edit geofence"),
    "alerts" to ("native.nav.notifications" to "Notifications"),
    "shop" to ("nav.order" to "Order a tracker"),
    "users" to ("nav.users" to "Users"),
    "trackers" to ("nav.trackers" to "Trackers"),
    "orders" to ("nav.orders" to "Orders"),
    "logs" to ("native.nav.logs" to "Server logs"),
    "enginelog" to ("nav.engineLog" to "Engine log"),
    "audit" to ("nav.audit" to "Audit log"),
    "crashes" to ("nav.crashes" to "App crashes"),
    "announcements" to ("nav.announcements" to "Announcements"),
    "archivevehicles" to ("nav.archive" to "Archive vehicles"),
    "trackerrate" to ("nav.trackerRate" to "Tracker report rate"),
    "renewals" to ("nav.renewals" to "Renewals"),
    "positionstorage" to ("nav.positionStorage" to "Daily position storage"),
    "driver/{id}" to ("native.driver.title" to "Driver mode"),
    "attention" to ("nav.attention" to "Trackers needing attention"),
    "system" to ("nav.system" to "System health"),
    "account" to ("settings.account.title" to "My account"),
    "settings" to ("nav.settings" to "Settings"),
    "updates" to ("nav.updates" to "Check for updates"),
    "support" to ("nav.support" to "Support"),
    "support/{id}" to ("nav.support" to "Support"),
    "devices" to ("native.nav.devices" to "Devices"),
)

/**
 * Signed out: sign in or sign up. Signed in: Dashboard / Vehicles / Live
 * map / Reports / More, with everything else opened from More. `openRoute`
 * is the screen a tapped notification asks for (a vehicle, or Notifications).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AppRoot(app: App, openRoute: StateFlow<String?>, onRouteOpened: () -> Unit) {
    val user by app.session.user.collectAsStateWithLifecycle()
    if (user == null) {
        var signingUp by rememberSaveable { mutableStateOf(false) }
        if (signingUp) SignupScreen(app) { signingUp = false } else LoginScreen(app) { signingUp = true }
        return
    }

    val nav = rememberNavController()
    val backStack by nav.currentBackStackEntryAsState()
    val route = backStack?.destination?.route
    val scope = rememberCoroutineScope()
    val pending by openRoute.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }
    val context = LocalContext.current
    var showDetails by remember { mutableStateOf(false) }
    // Tapping the tab already open reloads that page: a fresh screen (new
    // state, data fetched again) rather than nothing happening.
    val reloads = remember { mutableStateMapOf<String, Int>() }
    var historyTick by androidx.compose.runtime.saveable.rememberSaveable { androidx.compose.runtime.mutableIntStateOf(0) }
    // Refresh (the button, a pull, or tapping the open tab again) reloads that screen's own data and
    // nothing else: the vehicle screens their fleet and today's figures, History the day on screen,
    // any other page its own content (by drawing it afresh).
    suspend fun reload(tab: String) {
        when (tab) {
            "dashboard", "vehicles", "map" -> app.fleet.refresh(force = true)
            "history" -> historyTick++
            else -> reloads[tab] = (reloads[tab] ?: 0) + 1
        }
    }
    // The server's unread count, so reading on the web clears the badge here too.
    val unread by app.fleet.unreadAlerts.collectAsStateWithLifecycle()
    val refreshing by app.fleet.loading.collectAsStateWithLifecycle()

    // First start: ask for every permission the app uses -- notifications
    // (Android 13+), then staying exempt from battery saving -- and switch
    // vehicle alerts on, every kind, so they work from the start. Android
    // grants nothing at install time; this is the earliest it can be asked.
    // Once per install; Settings can switch alerts off again.
    val askNotifications = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        app.alerts.markPermissionsAsked()
        if (granted) enableAlertsByDefault(context, app)
    }
    LaunchedEffect(user?.id) {
        if (app.alerts.permissionsAsked) return@LaunchedEffect
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !Notifier.canNotify(context)) {
            askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            app.alerts.markPermissionsAsked()
            enableAlertsByDefault(context, app)
        }
    }

    // Live positions (and the in-app alerts they bring) from signing in --
    // otherwise they would wait for the app to next come to the front.
    // And the account as the server has it now: an admin may have changed
    // it (switched geofences on or off, say) since this phone signed in.
    // A newer APK on the web site? Asked on every opening of the app (at most every half hour;
    // silent on any failure). On Wi-Fi with install permission it downloads and installs by itself,
    // once per version: Android then shows its own "Update this app?" screen. Elsewhere the banner
    // offers it, so an update never eats mobile data unasked.
    val updateLifecycle = androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(user?.id, updateLifecycle) {
        updateLifecycle.repeatOnLifecycle(androidx.lifecycle.Lifecycle.State.STARTED) {
            app.updates.check(com.gpstracking.nativeapp.data.UpdateChecker.ON_OPEN)
            val offer = app.updates.available.value ?: return@repeatOnLifecycle
            val connectivity = app.getSystemService(android.net.ConnectivityManager::class.java)
            val unmetered = connectivity?.isActiveNetworkMetered == false
            if (unmetered && app.installer.canInstall() &&
                app.installer.status.value == com.gpstracking.nativeapp.data.UpdateInstaller.State.Idle &&
                app.updates.takeAutoInstall(offer)
            ) {
                app.installer.start(app.updates.downloadUrl)
            }
        }
    }
    // The admin's announcements: on signing in, on every return to the app, and every 5 minutes
    // while it is in front. A failure is silent -- a notice is never worth an error.
    val announceLifecycle = androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(user?.id, announceLifecycle) {
        if (user == null) {
            app.announcements.clear()
            return@LaunchedEffect
        }
        announceLifecycle.repeatOnLifecycle(androidx.lifecycle.Lifecycle.State.STARTED) {
            while (true) {
                app.announcements.refresh(app.api)
                // The maps the admin switched on.
                app.map.refresh(app.api)
                kotlinx.coroutines.delay(5 * 60_000L)
            }
        }
    }
    LaunchedEffect(user?.id) {
        app.fleet.startLive()
        // Alerts are still switched on but the service stopped with the last session.
        if (app.alerts.enabled.value && app.session.token != null) runCatching { AlertService.start(context) }
        runCatching { app.api.me() }.onSuccess { app.session.update(it) }
    }

    // Wait for the NavHost to have its graph (a notification tapped with the
    // app closed lands here before it does), then open the screen once.
    val graphReady = backStack != null
    LaunchedEffect(pending, graphReady) {
        val target = pending ?: return@LaunchedEffect
        if (!graphReady) return@LaunchedEffect
        nav.navigate(target) { launchSingleTop = target == "alerts" }
        onRouteOpened()
    }

    // Alerts noticed while the app is open: a banner, and the history.
    LaunchedEffect(Unit) {
        app.fleet.events.collect { event ->
            val (title, text) = Notifier.record(context, event, app.fleet.labelFor(event.deviceId)) ?: return@collect
            launch { snackbar.showSnackbar("$title · $text") }
        }
    }

    val isTab = TABS.any { it.route == route }
    val onVehiclePage = route?.startsWith("vehicle/") == true
    val vehicleId = backStack?.arguments?.getString("id")
    val title = when {
        onVehiclePage && vehicleId != null -> app.fleet.labelFor(vehicleId)
        route == "geofence/new" -> tr("geofence.new", "New geofence")
        else -> TABS.firstOrNull { it.route == route }?.let { tr(it.key, it.fallback) }
            ?: TITLES[route]?.let { (key, fallback) -> tr(key, fallback) }
            ?: "GPS Tracking"
    }

    val immersive by app.immersive.collectAsStateWithLifecycle()
    // Full screen also hides the status and navigation bars; a swipe from the edge shows them for a moment.
    val rootView = androidx.compose.ui.platform.LocalView.current
    DisposableEffect(immersive) {
        val window = rootView.context.findActivity()?.window
        if (window != null) {
            val bars = androidx.core.view.WindowCompat.getInsetsController(window, rootView)
            if (immersive) {
                bars.systemBarsBehavior = androidx.core.view.WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                bars.hide(androidx.core.view.WindowInsetsCompat.Type.systemBars())
            } else {
                bars.show(androidx.core.view.WindowInsetsCompat.Type.systemBars())
            }
        }
        onDispose { }
    }
    // Medium and wider screens (tablets, foldables open, phones on their side): the tabs move
    // from the bottom bar to a rail on the left, so the map and lists get the full height.
    val railLayout = LocalConfiguration.current.screenWidthDp >= 600
    Scaffold(
        snackbarHost = { SnackbarHost(snackbar) },
        topBar = {
            if (!immersive && !onVehiclePage) TopAppBar(
                title = { Text(title, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                navigationIcon = {
                    if (!isTab) {
                        IconButton(onClick = { nav.popBackStack() }) {
                            Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = tr("native.a11y.back", "Back"))
                        }
                    }
                },
                actions = {
                    // Light, dark or the phone's -- as the web header's button.
                    val themeMode by app.theme.mode.collectAsStateWithLifecycle()
                    val (themeIcon, themeLabel) = when (themeMode) {
                        ThemeMode.LIGHT -> "☀" to tr("native.theme.light", "Light theme")
                        ThemeMode.DARK -> "☾" to tr("native.theme.dark", "Dark theme")
                        ThemeMode.SYSTEM -> "◐" to tr("native.theme.system", "System theme")
                    }
                    IconButton(onClick = { app.theme.next() }) {
                        Text(themeIcon, style = MaterialTheme.typography.titleLarge, modifier = Modifier.semantics { contentDescription = themeLabel })
                    }
                    // Driver mode: one vehicle, big and simple, screen kept on (a dashboard mount).
                    if (onVehiclePage && vehicleId != null) {
                        val driverLabel = tr("native.driver.title", "Driver mode")
                        IconButton(onClick = { nav.navigate("driver/$vehicleId") }) {
                            Text("⛶", style = MaterialTheme.typography.titleLarge, modifier = Modifier.semantics { contentDescription = driverLabel })
                        }
                    }
                    if (isTab) {
                        IconButton(onClick = { nav.navigate("alerts") { launchSingleTop = true } }) {
                            BadgedBox(badge = { if (unread > 0) Badge { Text(if (unread > 99) "99+" else "$unread") } }) {
                                Icon(Icons.Default.Notifications, contentDescription = tr("native.nav.notifications", "Notifications"))
                            }
                        }
                    }
                    if (route in setOf("dashboard", "vehicles", "map")) {
                        IconButton(
                            onClick = { scope.launch { reload(route ?: "dashboard") } },
                            enabled = !refreshing,
                        ) {
                            if (refreshing) {
                                CircularProgressIndicator(
                                    modifier = Modifier.padding(2.dp),
                                    strokeWidth = 2.dp,
                                )
                            } else {
                                Icon(Icons.Default.Refresh, contentDescription = tr("native.a11y.refresh", "Refresh"))
                            }
                        }
                    }
                },
            )
        },
        bottomBar = {
            if (isTab && !railLayout && !immersive) {
                NavigationBar {
                    TABS.filter { it.route != "history" || user?.hasFeature("history") != false }.forEach { tab ->
                        NavigationBarItem(
                            selected = route == tab.route,
                            onClick = { if (route == tab.route) scope.launch { reload(tab.route) } else nav.openTab(tab.route) },
                            icon = { Icon(tab.icon, contentDescription = null) },
                            label = {
                                Text(
                                    tr(tab.shortKey, tab.shortFallback),
                                    maxLines = 1,
                                    softWrap = false,
                                    overflow = TextOverflow.Ellipsis,
                                    style = MaterialTheme.typography.labelSmall,
                                )
                            },
                        )
                    }
                }
            }
        },
    ) { padding ->
        val open: (String) -> Unit = { nav.navigate("vehicle/$it") }
        // Edge-to-edge ignores adjustResize: lift every screen above the keyboard (the bars' height is already in `padding`).
        Row(Modifier.padding(padding).consumeWindowInsets(padding).imePadding()) {
        if (isTab && railLayout && !immersive) {
            NavigationRail {
                TABS.filter { it.route != "history" || user?.hasFeature("history") != false }.forEach { tab ->
                    NavigationRailItem(
                        selected = route == tab.route,
                        onClick = { if (route == tab.route) scope.launch { reload(tab.route) } else nav.openTab(tab.route) },
                        icon = { Icon(tab.icon, contentDescription = null) },
                        label = { Text(tr(tab.shortKey, tab.shortFallback), maxLines = 1, style = MaterialTheme.typography.labelSmall) },
                    )
                }
            }
        }
        Column(Modifier.weight(1f)) {
        // Full screen (a map's full-screen button): the map alone, no banners over it.
        if (!immersive) {
        ViewBanner(app) {
            app.exitView()
            nav.navigate("users")
        }
        OfflineBanner(app)
        FirstRunTour(app)
        UpdateBanner(app)
        AnnouncementBanner(app)
        NotificationsBlockedBanner(app)
        }
        // On a tablet or a phone on its side, lists and forms stay a readable width in the middle;
        // maps and the vehicle page use the whole screen.
        val widthDp = LocalConfiguration.current.screenWidthDp
        val fullWidth = route == "map" || route == "vehicles" || route?.startsWith("vehicle/") == true || route?.startsWith("geofence") == true
        val twoPane = widthDp >= 840
        Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.TopCenter) {
        NavHost(nav, startDestination = "dashboard", modifier = if (fullWidth) Modifier.fillMaxSize() else Modifier.widthIn(max = 720.dp).fillMaxSize()) {
            composable("dashboard") { PullRefresh({ reload("dashboard") }) { DashboardScreen(app, open, onAllReports = { nav.navigate("reports") { launchSingleTop = true } }, onOrder = { nav.navigate("shop") }, onAskAi = { nav.navigate("ask-ai") { launchSingleTop = true } }, onStatus = { app.fleet.statusFilter.value = it; nav.openTab("vehicles") }) } }
            composable("vehicles") {
                if (twoPane) {
                    // Wide screens: the list beside the live map.
                    Row(Modifier.fillMaxSize()) {
                        // Full screen on the map: the map alone, so the list steps aside too.
                        if (!immersive) Box(Modifier.width(380.dp).fillMaxHeight()) { VehiclesScreen(app, open, onReplay = { nav.navigate("vehicle/$it?play=true") }) }
                        Box(Modifier.weight(1f).fillMaxHeight()) { LiveMapScreen(app, open) }
                    }
                } else {
                    PullRefresh({ reload("vehicles") }) { VehiclesScreen(app, open, onReplay = { nav.navigate("vehicle/$it?play=true") }) }
                }
            }
            composable("map") { LiveMapScreen(app, open) }
            composable("history") { PullRefresh({ reload("history") }) { HistoryScreen(app, refreshTick = historyTick) { id, day -> nav.navigate("vehicle/$id?day=$day") } } }
            composable("reports") { PullRefresh({ reload("reports") }) { key(reloads["reports"]) { ReportsScreen(app) } } }
            composable("ask-ai") { AskAiScreen(app) }
            composable("more") { key(reloads["more"]) { MoreScreen(app) { nav.navigate(it) } } }
            composable("geofences") { GeofencesScreen(app) { id -> nav.navigate(if (id == null) "geofence/new" else "geofence/$id") } }
            composable("geofence/new") { GeofenceEditScreen(app, null) { nav.popBackStack() } }
            composable("geofence/{id}", arguments = listOf(navArgument("id") { type = NavType.LongType })) { entry ->
                GeofenceEditScreen(app, entry.arguments?.getLong("id")) { nav.popBackStack() }
            }
            composable("alerts") {
                // Pulling re-reads the list, keeping the chosen day, kind and vehicle.
                var tick by androidx.compose.runtime.saveable.rememberSaveable { androidx.compose.runtime.mutableIntStateOf(0) }
                PullRefresh({ tick++ }) { AlertsScreen(app, open, refreshTick = tick) }
            }
            composable("shop") { ShopScreen(app) }
            composable("logs") { LogsScreen(app) }
            composable("enginelog") { EngineLogScreen(app) }
            composable("audit") { AuditLogScreen(app) }
            composable("crashes") { CrashesScreen(app) }
            composable("announcements") { AnnouncementsScreen(app) }
            composable("archivevehicles") { ArchiveVehiclesScreen(app) }
            composable("trackerrate") { TrackerRateScreen(app) }
            composable("renewals") { RenewalsScreen(app) }
            composable("positionstorage") { PositionStorageScreen(app) }
            composable("driver/{id}", arguments = listOf(navArgument("id") { type = NavType.StringType })) { entry ->
                DriverModeScreen(app, entry.arguments?.getString("id").orEmpty()) { nav.popBackStack() }
            }
            composable("attention") { AttentionScreen(app) { id -> open(id) } }
            composable("system") { SystemHealthScreen(app) }
            composable("users") { UsersScreen(app, onViewing = { nav.openTab("dashboard") }) }
            composable("trackers") { TrackersScreen(app) }
            composable("orders") { OrdersAdminScreen(app) }
            composable("account") { AccountScreen(app) }
            composable("settings") { SettingsScreen(app) }
            composable("updates") { UpdatesScreen(app) }
            composable("support") { SupportScreen(app) { id -> nav.navigate("support/$id") } }
            composable("support/{id}", arguments = listOf(navArgument("id") { type = NavType.LongType })) { entry ->
                SupportThreadScreen(app, entry.arguments?.getLong("id") ?: 0L)
            }
            composable("devices") { DevicesScreen(app, open, onAddVehicle = { nav.navigate("account") }) }
            composable(
                "vehicle/{id}?day={day}&play={play}",
                arguments = listOf(
                    navArgument("id") { type = NavType.StringType },
                    navArgument("day") { type = NavType.StringType; nullable = true; defaultValue = null },
                    navArgument("play") { type = NavType.BoolType; defaultValue = false },
                ),
            ) { entry ->
                val id = entry.arguments?.getString("id").orEmpty()
                val day = entry.arguments?.getString("day")?.let { runCatching { LocalDate.parse(it) }.getOrNull() }
                VehicleScreen(app, id, day, autoplay = entry.arguments?.getBoolean("play") == true, showDetails = showDetails, onDetailsClosed = { showDetails = false }, onBack = { nav.popBackStack() }, onDetailsOpen = { showDetails = true })
            }
        }
        }
        }
        }
    }
}

private fun NavHostController.openTab(route: String) {
    navigate(route) {
        popUpTo(graph.findStartDestination().id) { saveState = true }
        launchSingleTop = true
        restoreState = true
    }
}

/** Alerts on, then the battery-saving exemption that keeps them running with the app closed. */
@SuppressLint("BatteryLife")
private fun enableAlertsByDefault(context: Context, app: App) {
    app.alerts.set(true)
    AlertService.start(context)
    val power = context.getSystemService(PowerManager::class.java)
    if (power != null && !power.isIgnoringBatteryOptimizations(context.packageName)) {
        runCatching {
            context.startActivity(
                Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${context.packageName}"))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            )
        }
    }
}

/** The activity behind a composable's context (which can be wrapped). */
private tailrec fun android.content.Context.findActivity(): android.app.Activity? = when (this) {
    is android.app.Activity -> this
    is android.content.ContextWrapper -> baseContext.findActivity()
    else -> null
}
