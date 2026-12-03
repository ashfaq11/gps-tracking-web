package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import com.gpstracking.core.ApiException
import com.gpstracking.nativeapp.App
import kotlinx.coroutines.launch

@Composable
fun LoginScreen(app: App, onForgot: () -> Unit = {}, onSignUp: () -> Unit) {
    var username by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var reveal by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    // "Required" under an empty field once Sign in has been tapped.
    var tried by remember { mutableStateOf(false) }
    val requiredText = tr("form.required", "Required")
    val usernameError = requiredText.takeIf { tried && username.isBlank() }
    val passwordError = requiredText.takeIf { tried && password.isEmpty() }

    fun submit() {
        tried = true
        if (busy || username.isBlank() || password.isEmpty()) return
        busy = true
        error = null
        scope.launch {
            try {
                app.session.save(app.api.login(username, password))
            } catch (e: ApiException) {
                error = if (e.isUnauthorized) UiText.t("native.err.login", "Wrong username or password.") else e.message
            } catch (e: Exception) {
                error = offlineMessage()
            } finally {
                busy = false
            }
        }
    }

    AuthLayout(
        title = tr("login.signIn", "Sign in"),
        tagline = tr("login.tagline", "Sign in to see where your vehicles are."),
        eyebrow = tr("login.welcomeBack", "Welcome back"),
        story = true,
    ) {
        FormAlert(error)
        OutlinedTextField(
            value = username,
            onValueChange = { username = it },
            label = { Text(tr("login.username", "Username")) },
            singleLine = true,
            isError = usernameError != null,
            supportingText = usernameError?.let { { Text(it) } },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Next),
            modifier = Modifier.fillMaxWidth(),
        )
        OutlinedTextField(
            value = password,
            onValueChange = { password = it },
            label = { Text(tr("login.password", "Password")) },
            singleLine = true,
            isError = passwordError != null,
            supportingText = passwordError?.let { { Text(it) } },
            visualTransformation = if (reveal) VisualTransformation.None else PasswordVisualTransformation(),
            trailingIcon = { RevealButton(reveal) { reveal = !reveal } },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = { submit() }),
            modifier = Modifier.fillMaxWidth(),
        )
        Button(
            onClick = ::submit,
            enabled = !busy,
            shape = RoundedCornerShape(14.dp),
            modifier = Modifier.fillMaxWidth().height(52.dp),
        ) {
            if (busy) {
                CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary)
                Text(tr("login.signingIn", "Signing in…"), modifier = Modifier.padding(start = 10.dp))
            } else {
                Text(tr("login.signIn", "Sign in"), fontWeight = FontWeight.SemiBold)
            }
        }
        TextButton(onClick = onForgot, modifier = Modifier.fillMaxWidth()) { Text(tr("login.forgotPassword", "Forgot password?")) }
        SwitchAuthLink(tr("login.noAccount", "Don't have an account?"), tr("login.signUpLink", "Sign up"), onSignUp)
    }
}
