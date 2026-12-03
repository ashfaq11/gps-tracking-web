package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import com.gpstracking.core.FieldProblem
import com.gpstracking.core.Forms
import com.gpstracking.core.SignupRequest
import com.gpstracking.nativeapp.App
import kotlinx.coroutines.launch

/** Create an account; a tracker IMEI is optional (no tracker yet -> order one). */
@Composable
fun SignupScreen(app: App, onSignIn: () -> Unit) {
    var username by rememberSaveable { mutableStateOf("") }
    var fullName by rememberSaveable { mutableStateOf("") }
    var email by rememberSaveable { mutableStateOf("") }
    var mobile by rememberSaveable { mutableStateOf("") }
    var imei by rememberSaveable { mutableStateOf("") }
    var password by rememberSaveable { mutableStateOf("") }
    var confirm by rememberSaveable { mutableStateOf("") }
    var accepted by rememberSaveable { mutableStateOf(false) }
    var question by rememberSaveable { mutableStateOf<String?>(null) }
    var answer by rememberSaveable { mutableStateOf("") }
    var busy by rememberSaveable { mutableStateOf(false) }
    var error by rememberSaveable { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    // Problems show once "Create account" has been tapped, not while typing.
    var tried by rememberSaveable { mutableStateOf(false) }
    val problems = mapOf(
        "username" to Forms.username(username),
        "fullName" to Forms.fullName(fullName),
        "email" to Forms.email(email),
        "mobile" to Forms.mobile(mobile),
        "imei" to Forms.imei(imei),
        "password" to Forms.password(password),
        "confirm" to Forms.confirm(password, confirm),
    )
    fun shown(key: String) = if (tried) problems[key] else null
    val fixFields = fixFieldsText()
    val needAnswer = tr("signup.recovery.required", "Pick a security question and enter an answer (at least 2 letters).")
    val acceptFirst = tr("signup.terms.required", "Please tick the box to accept the Privacy Policy and Terms of Service.")

    AuthLayout(
        title = tr("signup.submit", "Create account"),
        tagline = tr("signup.tagline", "Create an account for your tracker."),
    ) {
        FormAlert(error)
        Field(required(tr("login.username", "Username")), username, error = problemText(shown("username"))) { username = it }
        Field(tr("signup.fullName", "Full name"), fullName, error = problemText(shown("fullName"))) { fullName = it }
        Field(tr("signup.email", "Email"), email, KeyboardType.Email, error = problemText(shown("email"))) { email = it }
        Field(tr("signup.mobile", "Mobile number"), mobile, KeyboardType.Phone, error = problemText(shown("mobile"))) { mobile = it }
        // Security question: the only way to reset a forgotten password without an admin (no email or SMS).
        QuestionPicker(question) { question = it }
        Field(
            required(tr("recovery.answer", "Secret answer")),
            answer,
            hint = tr("recovery.answerHint", "Used to reset your password if you forget it. Capitals and spaces do not matter."),
        ) { answer = it.take(64) }
        Field(
            tr("signup.deviceIdOptional", "Device IMEI (optional)"),
            imei,
            KeyboardType.Number,
            error = problemText(shown("imei")),
            hint = tr("signup.deviceId.hintOptional", "Have a tracker? Enter the IMEI on its label. No tracker yet? Leave it empty and order one."),
        ) { imei = it.filter(Char::isDigit) }
        // The rule sits under the password field, as on the web; a problem replaces it in red.
        Field(
            required(tr("login.password", "Password")),
            password,
            KeyboardType.Password,
            secret = true,
            error = problemText(shown("password")),
            hint = tr("signup.password.hint", "At least 8 characters, with an upper-case letter, a lower-case letter, a digit and a symbol."),
        ) { password = it }
        Field(required(tr("signup.confirmPassword", "Confirm password")), confirm, KeyboardType.Password, secret = true, error = problemText(shown("confirm"))) { confirm = it }
        // Consent (DPDP Act): the account cannot be made without it; the links open the web pages.
        Row(verticalAlignment = Alignment.CenterVertically) {
            Checkbox(checked = accepted, onCheckedChange = { accepted = it })
            Text(
                tr("signup.terms.agree", "I agree to the") + " " + tr("legal.privacy", "Privacy Policy") + " " +
                    tr("signup.terms.and", "and") + " " + tr("legal.terms", "Terms of Service") +
                    tr("signup.terms.location", ", and to my vehicle's location being stored to provide the service."),
                style = MaterialTheme.typography.bodySmall,
            )
        }
        LegalLinks()
        Button(
            onClick = {
                tried = true
                if (problems.values.any { it != null }) {
                    error = fixFields
                    app.notices.show(fixFields, isError = true)
                    return@Button
                }
                if (question == null || !answerOk(answer)) {
                    error = needAnswer
                    app.notices.show(needAnswer, isError = true)
                    return@Button
                }
                if (!accepted) {
                    error = acceptFirst
                    app.notices.show(acceptFirst, isError = true)
                    return@Button
                }
                busy = true
                error = null
                scope.launch {
                    try {
                        val login = app.api.signup(
                            SignupRequest(
                                username = username.trim(),
                                password = password,
                                fullName = fullName.trim().ifBlank { null },
                                email = email.trim().ifBlank { null },
                                mobile = mobile.trim().ifBlank { null },
                                deviceId = imei.ifBlank { null },
                                acceptedTerms = true,
                                recoveryQuestion = question,
                                recoveryAnswer = answer.trim(),
                            ),
                        )
                        app.session.save(login)
                    } catch (e: Exception) {
                        error = messageFor(e)
                    } finally {
                        busy = false
                    }
                }
            },
            enabled = !busy,
            shape = RoundedCornerShape(14.dp),
            modifier = Modifier.fillMaxWidth().height(52.dp),
        ) {
            if (busy) {
                CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary)
                Text(tr("signup.submitting", "Creating account…"), modifier = Modifier.padding(start = 10.dp))
            } else {
                Text(tr("signup.submit", "Create account"), fontWeight = FontWeight.SemiBold)
            }
        }
        SwitchAuthLink(tr("signup.haveAccount", "Already have an account?"), tr("signup.signInLink", "Sign in"), onSignIn)
    }
}

/**
 * A form's text field; `secret` hides what is typed, with an eye at its end to show it.
 * `hint` sits under the field, lined up with its text, until a problem replaces it.
 */
@Composable
fun Field(
    label: String,
    value: String,
    keyboard: KeyboardType = KeyboardType.Text,
    secret: Boolean = false,
    modifier: Modifier = Modifier.fillMaxWidth(),
    singleLine: Boolean = true,
    error: String? = null,
    hint: String? = null,
    onChange: (String) -> Unit,
) {
    var reveal by remember { mutableStateOf(false) }
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        label = { Text(label) },
        singleLine = singleLine,
        visualTransformation = if (secret && !reveal) PasswordVisualTransformation() else VisualTransformation.None,
        trailingIcon = if (secret) {
            { RevealButton(reveal) { reveal = !reveal } }
        } else {
            null
        },
        keyboardOptions = KeyboardOptions(keyboardType = keyboard),
        isError = error != null,
        supportingText = (error ?: hint)?.let { { Text(it) } },
        modifier = modifier,
    )
}

/** A field's label marked as one that must be filled in. */
fun required(label: String) = "$label *"

/** What to tell the person about a field's problem (Forms), in their language. */
@Composable
fun problemText(problem: FieldProblem?): String? = when (problem) {
    null -> null
    FieldProblem.REQUIRED -> tr("form.required", "Required")
    FieldProblem.USERNAME -> tr("form.username", "3–32 letters, digits, dot, dash or underscore")
    FieldProblem.NAME_LONG -> tr("native.form.nameLong", "At most 120 characters")
    FieldProblem.PASSWORD_LONG -> tr("native.form.passwordLong", "At most 72 characters")
    FieldProblem.PASSWORD_SHORT, FieldProblem.PASSWORD_WEAK ->
        tr("signup.password.hint", "At least 8 characters, with an upper-case letter, a lower-case letter, a digit and a symbol.")
    FieldProblem.MISMATCH -> tr("signup.passwordMismatch", "Passwords do not match.")
    FieldProblem.EMAIL -> tr("form.email", "Enter a valid email, e.g. name@example.com")
    FieldProblem.MOBILE -> tr("form.mobile", "Enter a valid mobile number")
    FieldProblem.ADDRESS_SHORT -> tr("form.address", "Enter the full address")
    FieldProblem.PINCODE -> tr("form.pincode", "Six digits")
    FieldProblem.IMEI -> tr("form.imei", "The IMEI is 10 or more digits")
    FieldProblem.PRICE -> tr("form.price", "Enter a price in rupees")
}

/** Shown over a form that was sent with fields still to fix. */
@Composable
fun fixFieldsText() = tr("form.fix", "Please fill in the fields marked in red.")
