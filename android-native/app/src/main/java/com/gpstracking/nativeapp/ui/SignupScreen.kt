package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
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
    var busy by rememberSaveable { mutableStateOf(false) }
    var error by rememberSaveable { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val mismatch = tr("signup.passwordMismatch", "Passwords do not match.")

    Column(
        Modifier.fillMaxSize().imePadding().verticalScroll(rememberScrollState()).padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(tr("signup.submit", "Create account"), style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
        Muted(tr("signup.tagline", "Create an account for your tracker."))
        Field(tr("login.username", "Username"), username) { username = it }
        Field(tr("signup.fullName", "Full name"), fullName) { fullName = it }
        Field(tr("signup.email", "Email"), email, KeyboardType.Email) { email = it }
        Field(tr("signup.mobile", "Mobile number"), mobile, KeyboardType.Phone) { mobile = it }
        Field(tr("signup.deviceIdOptional", "Device IMEI (optional)"), imei, KeyboardType.Number) { imei = it.filter(Char::isDigit) }
        Muted(tr("signup.deviceId.hintOptional", "Have a tracker? Enter the IMEI on its label. No tracker yet? Leave it empty and order one."))
        Field(tr("login.password", "Password"), password, KeyboardType.Password, secret = true) { password = it }
        Field(tr("signup.confirmPassword", "Confirm password"), confirm, KeyboardType.Password, secret = true) { confirm = it }
        Muted(tr("signup.password.hint", "At least 8 characters."))
        ErrorText(error)
        Button(
            onClick = {
                if (password != confirm) {
                    error = mismatch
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
            enabled = !busy && username.isNotBlank() && password.length >= 8,
            modifier = Modifier.fillMaxWidth(),
        ) { Text(if (busy) tr("signup.submitting", "Creating account…") else tr("signup.submit", "Create account")) }
        TextButton(onClick = onSignIn) {
            Text("${tr("signup.haveAccount", "Already have an account?")} ${tr("signup.signInLink", "Sign in")}")
        }
    }
}

@Composable
fun Field(
    label: String,
    value: String,
    keyboard: KeyboardType = KeyboardType.Text,
    secret: Boolean = false,
    modifier: Modifier = Modifier.fillMaxWidth(),
    singleLine: Boolean = true,
    onChange: (String) -> Unit,
) {
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        label = { Text(label) },
        singleLine = singleLine,
        visualTransformation = if (secret) PasswordVisualTransformation() else androidx.compose.ui.text.input.VisualTransformation.None,
        keyboardOptions = KeyboardOptions(keyboardType = keyboard),
        modifier = modifier,
    )
}
