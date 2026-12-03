package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.nativeapp.App

/** How many notices show before "+N more". */
private const val SHOWN = 2

/**
 * The admin's announcements as a slim banner under the top bar: blue for info, amber for a warning,
 * red for critical. Info and warning have an x (remembered on this phone); a critical one stays
 * until it ends.
 */
@Composable
fun AnnouncementBanner(app: App, modifier: Modifier = Modifier) {
    val open by app.announcements.open.collectAsStateWithLifecycle()
    var expanded by remember { mutableStateOf(false) }
    if (open.isEmpty()) return
    val shown = if (expanded) open else open.take(SHOWN)
    Column(
        modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        shown.forEach { a ->
            val (container, content) = when (a.level) {
                "critical" -> MaterialTheme.colorScheme.errorContainer to MaterialTheme.colorScheme.onErrorContainer
                // Dark mode: a deep amber with light text, not the pale light-mode yellow.
                "warning" -> if (LocalDarkTheme.current) Color(0xFF422006) to Color(0xFFFDE68A) else Color(0xFFFEF3C7) to Color(0xFF78350F)
                else -> MaterialTheme.colorScheme.primaryContainer to MaterialTheme.colorScheme.onPrimaryContainer
            }
            Surface(color = container, shape = RoundedCornerShape(8.dp)) {
                Row(Modifier.padding(start = 12.dp, top = 8.dp, bottom = 8.dp, end = 4.dp), verticalAlignment = Alignment.Top) {
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(a.title, fontWeight = FontWeight.SemiBold, color = content)
                        if (a.body.isNotBlank()) Text(a.body, style = MaterialTheme.typography.bodySmall, color = content)
                    }
                    if (a.level != "critical") {
                        IconButton(onClick = { app.announcements.dismiss(a.id) }, modifier = Modifier.size(32.dp)) {
                            Icon(Icons.Default.Close, contentDescription = tr("announce.dismiss", "Dismiss"), tint = content)
                        }
                    }
                }
            }
        }
        if (!expanded && open.size > SHOWN) {
            TextButton(onClick = { expanded = true }) {
                Text(tr("announce.more", "+{count} more", "count" to (open.size - SHOWN)))
            }
        }
    }
}
