package com.gpstracking.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class FormsTest {
    @Test
    fun saysWhichFieldIsWrongTheWayTheApiWould() {
        assertEquals(FieldProblem.REQUIRED, Forms.username(" "))
        assertEquals(FieldProblem.USERNAME, Forms.username("ab"))
        assertEquals(FieldProblem.USERNAME, Forms.username("ravi kumar"))
        assertNull(Forms.username("ravi.k-1"))

        assertEquals(FieldProblem.REQUIRED, Forms.password(""))
        assertNull(Forms.password("", required = false)) // an edit: unchanged
        assertEquals(FieldProblem.PASSWORD_SHORT, Forms.password("short"))
        for (weak in listOf("all-lower-case-1", "ALL-UPPER-CASE-1", "No-digits-here", "NoSymbols123")) {
            assertEquals(FieldProblem.PASSWORD_WEAK, Forms.password(weak), weak)
        }
        assertNull(Forms.password("Strong-pass1"))
        assertEquals(FieldProblem.PASSWORD_LONG, Forms.password("Strong-pass1" + "x".repeat(61)))
        assertNull(Forms.password("Strong-pass1" + "x".repeat(60))) // 72: still fine
        assertNull(Forms.fullName(""))
        assertNull(Forms.fullName("Priya Sharma"))
        assertEquals(FieldProblem.NAME_LONG, Forms.fullName("x".repeat(121)))
        assertEquals(FieldProblem.MISMATCH, Forms.confirm("a-good-pass", "a-good-pas"))
        assertNull(Forms.confirm("a-good-pass", "a-good-pass"))

        assertNull(Forms.email("")) // optional
        assertEquals(FieldProblem.EMAIL, Forms.email("priya@example"))
        assertNull(Forms.mobile(""))
        assertEquals(FieldProblem.REQUIRED, Forms.mobile("", required = true))
        assertEquals(FieldProblem.MOBILE, Forms.mobile("12345"))
        assertNull(Forms.mobile("+91 98450 12345"))
        assertEquals(FieldProblem.MOBILE, Forms.mobile("+91 98450 12345 67890")) // over the API's 20

        assertEquals(FieldProblem.PINCODE, Forms.pincode("56003"))
        assertNull(Forms.pincode("560038"))
        assertEquals(FieldProblem.ADDRESS_SHORT, Forms.address("12"))
        assertEquals(FieldProblem.IMEI, Forms.imei("12345"))
        assertNull(Forms.imei(""))
        assertEquals(FieldProblem.PRICE, Forms.price("abc"))
        assertNull(Forms.price("2499"))
    }
}
