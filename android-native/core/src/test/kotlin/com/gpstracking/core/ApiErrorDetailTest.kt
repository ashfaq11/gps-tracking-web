package com.gpstracking.core

import kotlinx.serialization.json.Json
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class ApiErrorDetailTest {
    private fun detail(json: String) = apiErrorDetail(Json.parseToJsonElement(json))

    @Test
    fun aPlainSentenceIsUsedAsIs() {
        assertEquals("The engine can only be cut while the ignition is off.", detail("\"The engine can only be cut while the ignition is off.\""))
    }

    @Test
    fun thisApisOwnValidationBodyNamesTheField() {
        val body = """[{"field":"body.parked_s","error":"Input should be greater than or equal to 300","type":"greater_than_equal"}]"""
        assertEquals("Parked s: input should be greater than or equal to 300", detail(body))
    }

    @Test
    fun stockFastApiValidationStillWorks() {
        val body = """[{"loc":["body","moving_s"],"msg":"Input should be greater than or equal to 5","type":"greater_than_equal"}]"""
        assertEquals("Moving s: input should be greater than or equal to 5", detail(body))
    }

    @Test
    fun nothingUsableGivesNull() {
        assertNull(detail("[]"))
        assertNull(detail("null"))
    }
}
