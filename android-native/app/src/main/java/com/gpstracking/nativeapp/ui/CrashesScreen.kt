package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.core.formatDateTime
import com.gpstracking.core.parseTime
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.ui.vm.CrashesViewModel

/**
 * App crashes (admin): each kind of crash the app sent, newest first, with how often it happened.
 * A row opens its stack trace. Kept 30 days on the server; a new kind also pushes to admins.
 */
@Composable
fun CrashesScreen(app: App) {
    val vm: CrashesViewModel = hiltViewModel()
    val ui by vm.state.collectAsStateWithLifecycle()
    val groups = ui.groups
    val loading = ui.loading
    val error = ui.error
    var open by rememberSaveable { mutableStateOf<String?>(null) }

    Column(Modifier.fillMaxSize()) {
        Row(Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
            OutlinedButton(onClick = { vm.load() }, enabled = !loading) {
                Text(tr("geofence.refresh", "Refresh"))
            }
        }
        ErrorText(error)
        if (loading && groups.isEmpty()) {
            Loading()
            return@Column
        }
        LazyColumn(
            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            if (groups.isEmpty() && error == null) {
                item { Muted(tr("crashes.none", "No crashes reported"), Modifier.padding(vertical = 8.dp)) }
            }
            items(groups, key = { it.fingerprint }) { g ->
                Card(Modifier.fillMaxWidth().clickable { open = if (open == g.fingerprint) null else g.fingerprint }) {
                    Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(g.error.lineSequence().first(), fontWeight = FontWeight.SemiBold)
                        val last = parseTime(g.lastAt)?.let { formatDateTime(it) } ?: ""
                        Muted(listOf("${g.count}×", last, "v${g.appVersion}", g.deviceModel).filter { it.isNotBlank() }.joinToString(" · "))
                        if (open == g.fingerprint) {
                            val first = parseTime(g.firstAt)?.let { formatDateTime(it) } ?: ""
                            Muted(
                                listOf(tr("crashes.first", "First") + " " + first, "Android ${g.androidVersion}", g.screen)
                                    .filterNotNull().filter { it.isNotBlank() }.joinToString(" · "),
                            )
                            Text(
                                g.trace ?: g.error,
                                style = MaterialTheme.typography.bodySmall,
                                fontFamily = FontFamily.Monospace,
                                fontSize = 11.sp,
                            )
                        }
                    }
                }
            }
        }
    }
}
