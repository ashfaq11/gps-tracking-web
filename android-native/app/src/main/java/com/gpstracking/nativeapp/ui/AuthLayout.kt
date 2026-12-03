package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** The web sign-in's brand panel colours: always dark, whatever the theme. */
private val BrandGradient = Brush.linearGradient(listOf(Color(0xFF08131F), Color(0xFF0B2A44), Color(0xFF075985)))
private val BrandSky = Color(0xFF7DD3FC)
private val BrandGreen = Color(0xFF34D399)

/**
 * The sign-in and sign-up screens' frame, matching the web sign-in: a dark
 * brand card on top (with the short pitch when `story` is on), then the form
 * in a card with its eyebrow, title and one line under it.
 */
@Composable
fun AuthLayout(
    title: String,
    tagline: String,
    eyebrow: String? = null,
    story: Boolean = false,
    content: @Composable ColumnScope.() -> Unit,
) {
    Box(
        Modifier
            .fillMaxSize()
            .statusBarsPadding()
            .navigationBarsPadding()
            .imePadding()
            .verticalScroll(rememberScrollState()),
        contentAlignment = Alignment.TopCenter,
    ) {
        Column(
            Modifier.widthIn(max = 460.dp).fillMaxWidth().padding(horizontal = 18.dp, vertical = 20.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            BrandCard(story)
            Card(
                shape = RoundedCornerShape(24.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                elevation = CardDefaults.cardElevation(defaultElevation = 0.dp),
            ) {
                Column(Modifier.padding(horizontal = 20.dp, vertical = 24.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        eyebrow?.let {
                            Text(
                                it.uppercase(),
                                color = MaterialTheme.colorScheme.primary,
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = FontWeight.Bold,
                                letterSpacing = 1.4.sp,
                            )
                        }
                        Text(
                            title,
                            style = MaterialTheme.typography.headlineSmall,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.semantics { heading() },
                        )
                        Text(tagline, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    content()
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun BrandCard(story: Boolean) {
    Column(
        Modifier
            .fillMaxWidth()
            .background(BrandGradient, RoundedCornerShape(24.dp))
            .padding(horizontal = 20.dp, vertical = if (story) 22.dp else 16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            BrandMark()
            Text(
                "GPS Tracking",
                color = Color.White,
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.ExtraBold,
                modifier = Modifier.padding(start = 12.dp),
            )
        }
        if (story) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    tr("login.story.eyebrow", "Live vehicle tracking").uppercase(),
                    color = BrandSky,
                    style = MaterialTheme.typography.labelSmall,
                    fontWeight = FontWeight.Bold,
                    letterSpacing = 1.6.sp,
                )
                Text(
                    "${tr("login.story.title1", "Every vehicle.")}\n${tr("login.story.title2", "One live map.")}",
                    color = Color.White,
                    style = MaterialTheme.typography.headlineSmall,
                    fontWeight = FontWeight.Bold,
                )
            }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Feature(tr("login.story.live", "Live map"))
                Feature(tr("login.story.history", "Route history"))
                Feature(tr("login.story.alerts", "Alerts and geofences"))
                Feature(tr("login.story.reports", "Trip and fleet reports"))
            }
        }
    }
}

/** The green "live" dot in a frosted square, as on the web. */
@Composable
private fun BrandMark() {
    Box(
        Modifier
            .size(40.dp)
            .background(Color.White.copy(alpha = 0.12f), RoundedCornerShape(13.dp))
            .border(1.dp, Color.White.copy(alpha = 0.2f), RoundedCornerShape(13.dp)),
        contentAlignment = Alignment.Center,
    ) {
        Box(Modifier.size(21.dp).background(BrandGreen.copy(alpha = 0.2f), CircleShape), contentAlignment = Alignment.Center) {
            Box(Modifier.size(11.dp).background(BrandGreen, CircleShape))
        }
    }
}

@Composable
private fun Feature(label: String) {
    Surface(
        shape = RoundedCornerShape(50),
        color = Color.White.copy(alpha = 0.1f),
        border = BorderStroke(1.dp, Color.White.copy(alpha = 0.16f)),
    ) {
        Text(
            label,
            color = Color.White.copy(alpha = 0.92f),
            style = MaterialTheme.typography.labelMedium,
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
        )
    }
}

/** A form-wide problem (wrong password, server down) as a tinted box above the button. */
@Composable
fun FormAlert(text: String?) {
    if (text == null) return
    Surface(
        shape = RoundedCornerShape(12.dp),
        color = MaterialTheme.colorScheme.errorContainer,
        contentColor = MaterialTheme.colorScheme.onErrorContainer,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Text(text, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp))
    }
}

/** "Don't have an account? Sign up": the question in grey, the link in the accent colour, centred. */
@Composable
fun SwitchAuthLink(question: String, link: String, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
        Text(question, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        TextButton(onClick = onClick) { Text(link, fontWeight = FontWeight.SemiBold) }
    }
}
