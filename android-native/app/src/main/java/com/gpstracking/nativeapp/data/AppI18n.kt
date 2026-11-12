package com.gpstracking.nativeapp.data

import android.app.LocaleManager
import android.content.Context
import android.os.Build
import android.os.LocaleList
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
        // Android 13+ lists the app's language under Settings > Apps: keep that in step.
        if (Build.VERSION.SDK_INT >= 33) {
            val manager = context.getSystemService(LocaleManager::class.java)
            val current = manager?.applicationLocales?.takeIf { !it.isEmpty }?.get(0)?.language
            if (manager != null && current != code) manager.applicationLocales = LocaleList.forLanguageTags(code)
        }
    }

    /**
     * The language picked in Android's own per-app settings (13+), if it is one we have.
     * Called when the screen opens; the activity is re-created when that setting changes.
     */
    fun syncFromSystem() {
        if (Build.VERSION.SDK_INT < 33) return
        val picked = context.getSystemService(LocaleManager::class.java)?.applicationLocales
            ?.takeIf { !it.isEmpty }?.get(0)?.language ?: return
        if (picked != state.value && LANGUAGES.any { it.first == picked }) {
            prefs.edit().putString(KEY, picked).apply()
            state.value = picked
        }
    }

    fun translator(code: String = state.value): Translator = Translator(dictionaries, code)

    /** Outside Compose (notifications): the current language. */
    fun t(key: String, fallback: String, vararg args: Pair<String, Any?>): String = translator().t(key, fallback, *args)

    private companion object {
        const val KEY = "language"
    }
}
