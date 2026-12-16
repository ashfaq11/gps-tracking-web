package com.gpstracking.nativeapp

import android.content.Intent
import android.os.Bundle
import androidx.fragment.app.FragmentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import com.gpstracking.nativeapp.alerts.AlertService
import com.gpstracking.nativeapp.alerts.Notifier
import com.gpstracking.nativeapp.ui.AppRoot
import com.gpstracking.nativeapp.ui.GpsTheme
import com.gpstracking.nativeapp.ui.LocalTranslator
import com.gpstracking.nativeapp.ui.NoticeBanner
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.lifecycle.withResumed
import com.gpstracking.nativeapp.ui.LockScreen
import com.gpstracking.nativeapp.ui.UiText
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection
import kotlinx.coroutines.flow.MutableStateFlow

@dagger.hilt.android.AndroidEntryPoint
class MainActivity : FragmentActivity() {
    /** A screen to open, from a tapped notification: a vehicle's page or Notifications. */
    private val openRoute = MutableStateFlow<String?>(null)

    /** The phone's lock prompt is on screen: never stack a second one. */
    private var prompting = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        (application as App).i18n.syncFromSystem()
        // Only on a fresh start: a rotation re-creates the activity with the
        // same intent, which must not open the vehicle a second time.
        if (savedInstanceState == null) openRoute.value = routeFor(intent)
        val app = application as App

        // Alerts were on when the app was last used (or the service was
        // killed): make sure it is running again.
        if (app.alerts.enabled.value && app.session.token != null) {
            runCatching { AlertService.start(this) }
        }

        setContent {
            val language by app.i18n.language.collectAsState()
            val theme by app.theme.mode.collectAsState()
            val translator = remember(language) { app.i18n.translator(language) }
            // Urdu reads right to left; the layout follows.
            // The system bars' icons follow the app's own light/dark choice, which can differ from the phone's.
            val darkApp = when (theme) {
                com.gpstracking.nativeapp.data.ThemeMode.DARK -> true
                com.gpstracking.nativeapp.data.ThemeMode.LIGHT -> false
                com.gpstracking.nativeapp.data.ThemeMode.SYSTEM -> androidx.compose.foundation.isSystemInDarkTheme()
            }
            androidx.compose.runtime.LaunchedEffect(darkApp) {
                val style = androidx.activity.SystemBarStyle.auto(
                    android.graphics.Color.TRANSPARENT, android.graphics.Color.TRANSPARENT,
                ) { darkApp }
                enableEdgeToEdge(statusBarStyle = style, navigationBarStyle = style)
            }
            val direction = if (language == "ur") LayoutDirection.Rtl else LayoutDirection.Ltr
            CompositionLocalProvider(LocalTranslator provides translator, LocalLayoutDirection provides direction) {
                GpsTheme(theme) {
                    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                        Box(Modifier.fillMaxSize()) {
                            AppRoot(app, openRoute) { openRoute.value = null }
                            NoticeBanner(app, Modifier.align(Alignment.TopCenter).statusBarsPadding())
                            // The app stays composed underneath (its screen and place are kept); this covers it.
                            val locked by app.lock.locked.collectAsState()
                            if (locked) LockScreen(onUnlock = { promptUnlock(app) })
                            LaunchedEffect(locked) {
                                if (locked) lifecycle.withResumed { promptUnlock(app) }
                            }
                        }
                    }
                }
            }
        }
    }

    /** Asks the phone for the fingerprint / screen lock; unlocks the app when the person gets through. */
    private fun promptUnlock(app: App) {
        if (prompting) return
        if (!app.lock.available(this)) {
            // The phone's screen lock was removed: keeping the app locked would shut the owner out for good.
            app.lock.setEnabled(false)
            return
        }
        prompting = true
        app.lock.prompt(
            this,
            UiText.t("lock.prompt.title", "Unlock GPS Tracking"),
            UiText.t("lock.prompt.subtitle", "Confirm it is you"),
        ) { ok ->
            prompting = false
            if (ok) app.lock.unlock()
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        routeFor(intent)?.let { openRoute.value = it }
    }

    private fun routeFor(intent: Intent?): String? = when {
        intent == null -> null
        intent.hasExtra(Notifier.EXTRA_DEVICE_ID) -> intent.getStringExtra(Notifier.EXTRA_DEVICE_ID)?.let { "vehicle/$it" }
        intent.getBooleanExtra(Notifier.EXTRA_OPEN_ALERTS, false) -> "alerts"
        else -> null
    }
}
