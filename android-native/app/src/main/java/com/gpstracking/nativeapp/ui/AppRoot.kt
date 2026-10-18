package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.style.TextOverflow
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.gpstracking.nativeapp.App
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import java.time.LocalDate

private data class Tab(val route: String, val title: String, val icon: ImageVector)

private val TABS = listOf(
    Tab("vehicles", "Vehicles", Icons.AutoMirrored.Filled.List),
    Tab("map", "Live map", Icons.Default.LocationOn),
    Tab("settings", "Settings", Icons.Default.Settings),
)

/**
 * Signed out: the sign-in screen. Signed in: Vehicles / Live map / Settings
 * tabs, and a vehicle's day page on top. `openDevice` is a vehicle an alert
 * notification was tapped for.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AppRoot(app: App, openDevice: StateFlow<String?>, onDeviceOpened: () -> Unit) {
    val user by app.session.user.collectAsStateWithLifecycle()
    if (user == null) {
        LoginScreen(app)
        return
    }

    val nav = rememberNavController()
    val backStack by nav.currentBackStackEntryAsState()
    val route = backStack?.destination?.route
    val scope = rememberCoroutineScope()
    val pending by openDevice.collectAsStateWithLifecycle()

    LaunchedEffect(pending) {
        pending?.let {
            nav.navigate("vehicle/$it")
            onDeviceOpened()
        }
    }

    val onVehiclePage = route?.startsWith("vehicle/") == true
    val vehicleId = backStack?.arguments?.getString("id")
    val title = when {
        onVehiclePage && vehicleId != null -> app.fleet.labelFor(vehicleId)
        else -> TABS.firstOrNull { it.route == route }?.title ?: "GPS Tracking"
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(title, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                navigationIcon = {
                    if (onVehiclePage) {
                        IconButton(onClick = { nav.popBackStack() }) {
                            Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                        }
                    }
                },
                actions = {
                    if (route == "vehicles" || route == "map") {
                        IconButton(onClick = { scope.launch { app.fleet.refresh() } }) {
                            Icon(Icons.Default.Refresh, contentDescription = "Refresh")
                        }
                    }
                },
            )
        },
        bottomBar = {
            if (!onVehiclePage) {
                NavigationBar {
                    TABS.forEach { tab ->
                        NavigationBarItem(
                            selected = route == tab.route,
                            onClick = {
                                nav.navigate(tab.route) {
                                    popUpTo(nav.graph.findStartDestination().id) { saveState = true }
                                    launchSingleTop = true
                                    restoreState = true
                                }
                            },
                            icon = { Icon(tab.icon, contentDescription = null) },
                            label = { Text(tab.title) },
                        )
                    }
                }
            }
        },
    ) { padding ->
        NavHost(nav, startDestination = "vehicles", modifier = Modifier.padding(padding)) {
            composable("vehicles") { VehiclesScreen(app) { nav.navigate("vehicle/$it") } }
            composable("map") { LiveMapScreen(app) { nav.navigate("vehicle/$it") } }
            composable("settings") { SettingsScreen(app) }
            composable(
                "vehicle/{id}?day={day}",
                arguments = listOf(
                    navArgument("id") { type = NavType.StringType },
                    navArgument("day") { type = NavType.StringType; nullable = true; defaultValue = null },
                ),
            ) { entry ->
                val id = entry.arguments?.getString("id").orEmpty()
                val day = entry.arguments?.getString("day")?.let { runCatching { LocalDate.parse(it) }.getOrNull() }
                VehicleScreen(app, id, day)
            }
        }
    }
}
