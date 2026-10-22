package com.gpstracking.core

/**
 * What is wrong with one form field, checked before anything is sent -- the
 * same rules the API applies (api/schemas.py), so a form says which field
 * to fix instead of failing as a whole. Each check returns null when the
 * value is fine.
 */
enum class FieldProblem { REQUIRED, USERNAME, NAME_LONG, PASSWORD_SHORT, PASSWORD_WEAK, PASSWORD_LONG, MISMATCH, EMAIL, MOBILE, ADDRESS_SHORT, PINCODE, IMEI, PRICE }

object Forms {
    const val MIN_PASSWORD = 8

    /** bcrypt reads no further, so the API refuses longer (MAX_PASSWORD_BYTES). */
    const val MAX_PASSWORD_BYTES = 72
    const val MAX_NAME = 120
    private val USERNAME = Regex("^[a-zA-Z0-9._-]{3,32}$")
    private val EMAIL = Regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")
    private val MOBILE = Regex("^\\+?[0-9][0-9 \\-]{6,19}$")
    private val PINCODE = Regex("^[0-9]{6}$")

    fun required(value: String): FieldProblem? = if (value.isBlank()) FieldProblem.REQUIRED else null

    fun username(value: String): FieldProblem? = when {
        value.isBlank() -> FieldProblem.REQUIRED
        !USERNAME.matches(value.trim()) -> FieldProblem.USERNAME
        else -> null
    }

    /** A full name: optional, at most MAX_NAME characters. */
    fun fullName(value: String): FieldProblem? = if (value.trim().length > MAX_NAME) FieldProblem.NAME_LONG else null

    /**
     * A password being set: the API's rule (api/security.py password_problem)
     * -- MIN_PASSWORD or more, with an upper-case letter, a lower-case letter,
     * a digit and a symbol. `required = false` for an edit, where an empty
     * password means "unchanged". Never applied at sign-in.
     */
    fun password(value: String, required: Boolean = true): FieldProblem? = when {
        value.isEmpty() -> if (required) FieldProblem.REQUIRED else null
        value.length < MIN_PASSWORD -> FieldProblem.PASSWORD_SHORT
        value.toByteArray(Charsets.UTF_8).size > MAX_PASSWORD_BYTES -> FieldProblem.PASSWORD_LONG
        value.none(Char::isLowerCase) || value.none(Char::isUpperCase) || value.none(Char::isDigit) ||
            value.all { it.isLetterOrDigit() || it.isWhitespace() } -> FieldProblem.PASSWORD_WEAK
        else -> null
    }

    fun confirm(password: String, again: String): FieldProblem? = when {
        again.isEmpty() && password.isNotEmpty() -> FieldProblem.REQUIRED
        again != password -> FieldProblem.MISMATCH
        else -> null
    }

    /** Optional unless `required`: empty is fine, anything else must look like an address. */
    fun email(value: String, required: Boolean = false): FieldProblem? = when {
        value.isBlank() -> if (required) FieldProblem.REQUIRED else null
        value.trim().length > 254 || !EMAIL.matches(value.trim()) -> FieldProblem.EMAIL
        else -> null
    }

    fun mobile(value: String, required: Boolean = false): FieldProblem? = when {
        value.isBlank() -> if (required) FieldProblem.REQUIRED else null
        value.trim().length > 20 || !MOBILE.matches(value.trim()) -> FieldProblem.MOBILE
        else -> null
    }

    fun address(value: String): FieldProblem? = when {
        value.isBlank() -> FieldProblem.REQUIRED
        value.trim().length < 3 -> FieldProblem.ADDRESS_SHORT
        else -> null
    }

    fun pincode(value: String): FieldProblem? = when {
        value.isBlank() -> FieldProblem.REQUIRED
        !PINCODE.matches(value.trim()) -> FieldProblem.PINCODE
        else -> null
    }

    /** A tracker's IMEI: digits, 10 or more (optional unless `required`). */
    fun imei(value: String, required: Boolean = false): FieldProblem? = when {
        value.isBlank() -> if (required) FieldProblem.REQUIRED else null
        value.trim().length < 10 || !value.trim().all(Char::isDigit) -> FieldProblem.IMEI
        else -> null
    }

    fun price(value: String): FieldProblem? = when {
        value.isBlank() -> FieldProblem.REQUIRED
        value.trim().toDoubleOrNull()?.let { it in 0.0..1_000_000.0 } != true -> FieldProblem.PRICE
        else -> null
    }
}
