package com.gpstracking.nativeapp.data

import android.content.Context
import com.gpstracking.core.LANGUAGES
import com.gpstracking.core.Translator
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The interface language: the web dashboard's dictionaries (assets/i18n,
 * from tools/export-i18n.mjs) and the choice, kept on the phone.
 */
class AppI18n(private val context: Context) {
    private val prefs = context.getSharedPreferences("i18n", Context.MODE_PRIVATE)
    private val dictionaries: Map<String, Map<String, String>> = LANGUAGES.associate { (code, _) ->
        code to runCatching {
            Translator.parse(context.assets.open("i18n/$code.json").bufferedReader().use { it.readText() })
        }.getOrDefault(emptyMap())
    }
    private val state = MutableStateFlow(prefs.getString(KEY, "en") ?: "en")

    val language: StateFlow<String> = state.asStateFlow()

    fun set(code: String) {
        prefs.edit().putString(KEY, code).apply()
        state.value = code
    }

    fun translator(code: String = state.value): Translator = Translator(dictionaries, code)

    /** Outside Compose (notifications): the current language. */
    fun t(key: String, fallback: String, vararg args: Pair<String, Any?>): String = translator().t(key, fallback, *args)

    private companion object {
        const val KEY = "language"
    }
}
