package com.gpstracking.nativeapp.widget

import android.app.Activity
import android.appwidget.AppWidgetManager
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.data.ThemeMode
import com.gpstracking.nativeapp.ui.GpsTheme
import com.gpstracking.nativeapp.ui.Muted
import com.gpstracking.nativeapp.ui.tr

/** Shown when a vehicle widget is placed: pick the one vehicle it will show. Backing out cancels the widget. */
class VehicleWidgetConfigActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val widgetId = intent?.extras?.getInt(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
            ?: AppWidgetManager.INVALID_APPWIDGET_ID
        // Cancelled until a vehicle is chosen.
        setResult(Activity.RESULT_CANCELED, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId))
        if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID) {
            finish()
            return
        }
        val app = application as App
        setContent {
            GpsTheme(ThemeMode.SYSTEM) {
                Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                    val devices by app.fleet.devices.collectAsStateWithLifecycle()
                    LaunchedEffect(Unit) { if (app.session.token != null && app.fleet.devices.value.isEmpty()) app.fleet.refresh() }
                    Column(Modifier.fillMaxSize().padding(16.dp)) {
                        Text(tr("native.vehicleWidget.pick", "Choose a vehicle for this widget"), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                        if (app.session.token == null) {
                            Muted(tr("native.widget.signIn", "Sign in to see your vehicles"))
                        } else if (devices.isEmpty()) {
                            Muted(tr("native.widget.empty", "No vehicles yet"))
                        }
                        LazyColumn(Modifier.fillMaxWidth()) {
                            items(devices.filter { !it.archived }) { d ->
                                Column(
                                    Modifier.fillMaxWidth().clickable {
                                        VehicleWidget.choose(this@VehicleWidgetConfigActivity, widgetId, d.deviceId)
                                        VehicleWidget.renderOne(this@VehicleWidgetConfigActivity, widgetId)
                                        setResult(Activity.RESULT_OK, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId))
                                        finish()
                                    }.padding(vertical = 12.dp),
                                ) {
                                    Text(d.label, fontWeight = FontWeight.Medium)
                                    if (d.label != d.deviceId) Text(d.deviceId, fontFamily = FontFamily.Monospace, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                HorizontalDivider()
                            }
                        }
                    }
                }
            }
        }
    }
}
