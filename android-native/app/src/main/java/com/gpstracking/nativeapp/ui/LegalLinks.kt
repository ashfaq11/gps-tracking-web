package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.material3.TextButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.unit.dp
import com.gpstracking.nativeapp.BuildConfig

/** The web app's public legal pages (src/app/features/legal), opened in the browser. */
fun legalUrl(page: String) = "${BuildConfig.WEB_BASE_URL}/$page"

/** Privacy Policy · Terms of Service · Refunds & Cancellation, as links that open the web pages. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun LegalLinks(modifier: Modifier = Modifier) {
    val uri = LocalUriHandler.current
    FlowRow(modifier, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        TextButton(onClick = { runCatching { uri.openUri(legalUrl("privacy")) } }) {
            Text(tr("legal.privacy", "Privacy Policy"))
        }
        TextButton(onClick = { runCatching { uri.openUri(legalUrl("terms")) } }) {
            Text(tr("legal.terms", "Terms of Service"))
        }
        TextButton(onClick = { runCatching { uri.openUri(legalUrl("refunds")) } }) {
            Text(tr("legal.refunds", "Refunds & Cancellation"))
        }
    }
}
