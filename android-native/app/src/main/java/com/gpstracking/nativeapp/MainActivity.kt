package com.gpstracking.nativeapp

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.ui.Modifier
import com.gpstracking.nativeapp.alerts.AlertService
import com.gpstracking.nativeapp.alerts.Notifier
import com.gpstracking.nativeapp.ui.AppRoot
import com.gpstracking.nativeapp.ui.GpsTheme
import com.gpstracking.nativeapp.ui.LocalTranslator
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection
import kotlinx.coroutines.flow.MutableStateFlow

class MainActivity : ComponentActivity() {
    /** A vehicle to open, from a tapped alert notification. */
    private val openDevice = MutableStateFlow<String?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        openDevice.value = intent?.getStringExtra(Notifier.EXTRA_DEVICE_ID)
        val app = application as App

        // Alerts were on when the app was last used (or the service was
        // killed): make sure it is running again.
        if (app.alerts.enabled.value && app.session.token != null) {
            runCatching { AlertService.start(this) }
        }

        setContent {
            val language by app.i18n.language.collectAsState()
            val translator = remember(language) { app.i18n.translator(language) }
            // Urdu reads right to left; the layout follows.
            val direction = if (language == "ur") LayoutDirection.Rtl else LayoutDirection.Ltr
            CompositionLocalProvider(LocalTranslator provides translator, LocalLayoutDirection provides direction) {
                GpsTheme {
                    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                        AppRoot(app, openDevice) { openDevice.value = null }
                    }
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        intent.getStringExtra(Notifier.EXTRA_DEVICE_ID)?.let { openDevice.value = it }
    }
}
