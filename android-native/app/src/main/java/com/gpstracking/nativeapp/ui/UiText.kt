package com.gpstracking.nativeapp.ui

import com.gpstracking.nativeapp.data.AppI18n

/**
 * Words in the chosen language from code that is not a composable -- a caught
 * network error, a message set from a coroutine -- where `tr` cannot be
 * called. Set once in App.onCreate; before that it answers with the English.
 */
object UiText {
    @Volatile
    var i18n: AppI18n? = null

    fun t(key: String, fallback: String, vararg args: Pair<String, Any?>): String =
        i18n?.t(key, fallback, *args) ?: fallback
}

/** The message for a request that never reached the server. */
fun offlineMessage(): String =
    UiText.t("native.err.offline", "Cannot reach the server. Check your internet connection.")
