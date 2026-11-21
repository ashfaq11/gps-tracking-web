package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.nativeapp.App

/**
 * "Viewing as {name} (read-only)", on every screen while an admin looks in as another account, with the way
 * out. Nothing is shown otherwise.
 */
@Composable
fun ViewBanner(app: App, onExit: () -> Unit) {
    val viewing by app.session.viewing.collectAsStateWithLifecycle()
    val user by app.session.user.collectAsStateWithLifecycle()
    if (!viewing) return
    val label = tr("viewas.banner", "Viewing as {name} (read-only)", "name" to (user?.displayName ?: ""))
    val exit = tr("viewas.exit", "Exit")
    Surface(color = Color(0xFFB45309), contentColor = Color.White, modifier = Modifier.fillMaxWidth()) {
        Row(
            Modifier.padding(horizontal = 16.dp, vertical = 2.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(label, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            TextButton(onClick = onExit) { Text(exit, color = Color.White, fontWeight = FontWeight.Bold) }
        }
    }
}
