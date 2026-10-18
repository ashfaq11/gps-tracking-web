package com.gpstracking.nativeapp.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.staticCompositionLocalOf
import com.gpstracking.core.Translator

/** The translator for the chosen language, provided at the root. */
val LocalTranslator = staticCompositionLocalOf { Translator(emptyMap()) }

/** A label in the chosen language: the web app's key, with English as the fallback. */
@Composable
fun tr(key: String, fallback: String, vararg args: Pair<String, Any?>): String =
    LocalTranslator.current.t(key, fallback, *args)
