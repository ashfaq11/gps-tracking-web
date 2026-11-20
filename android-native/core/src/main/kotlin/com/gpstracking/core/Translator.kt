package com.gpstracking.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonPrimitive

/** The seven languages the web dashboard offers, with their own names. */
val LANGUAGES = listOf(
    "en" to "English",
    "hi" to "हिन्दी",
    "kn" to "ಕನ್ನಡ",
    "mr" to "मराठी",
    "ta" to "தமிழ்",
    "ml" to "മലയാളം",
    "ur" to "اردو",
    "te" to "తెలుగు",
)

/**
 * Looks up the web dashboard's own translations (exported to JSON by
 * tools/export-i18n.mjs), so the two apps share every word.
 *
 * `t(key, fallback)`: the chosen language, else English, else `fallback`
 * -- native-only text passes its English as the fallback and simply stays
 * English until a translation is added on the web side. `{name}`
 * placeholders are filled from `args`, as on the web.
 */
class Translator(private val dictionaries: Map<String, Map<String, String>>, var language: String = "en") {
    fun t(key: String, fallback: String = key, vararg args: Pair<String, Any?>): String {
        val template = dictionaries[language]?.get(key) ?: dictionaries["en"]?.get(key) ?: fallback
        if (args.isEmpty()) return template
        val values = args.toMap()
        return PLACEHOLDER.replace(template) { match ->
            values[match.groupValues[1]]?.toString() ?: match.value
        }
    }

    companion object {
        private val PLACEHOLDER = Regex("\\{(\\w+)\\}")

        /** One language's JSON file, as tools/export-i18n.mjs writes it. */
        fun parse(json: String): Map<String, String> =
            (Json.parseToJsonElement(json) as JsonObject).mapValues { it.value.jsonPrimitive.content }
    }
}
