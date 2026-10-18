package com.gpstracking.core

import kotlin.test.Test
import kotlin.test.assertEquals

class TranslatorTest {
    private val t = Translator(
        mapOf(
            "en" to Translator.parse("""{"devices.subtitle":"{shown} of {total} vehicles","nav.dashboard":"Dashboard"}"""),
            "hi" to Translator.parse("""{"devices.subtitle":"{total} में से {shown} वाहन"}"""),
        ),
    )

    @Test
    fun fallsBackFromLanguageToEnglishToTheGivenText() {
        t.language = "hi"
        assertEquals("4 में से 2 वाहन", t.t("devices.subtitle", "x", "shown" to 2, "total" to 4))
        assertEquals("Dashboard", t.t("nav.dashboard", "x"))
        assertEquals("Native only", t.t("native.only", "Native only"))
    }
}
