package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.gpstracking.core.Forms
import com.gpstracking.core.RECOVERY_QUESTIONS
import com.gpstracking.nativeapp.App
import kotlinx.coroutines.launch

/** A security question's words, in the person's language. */
@Composable
fun questionLabel(question: String): String = when (question) {
    "first_pet" -> tr("recovery.q.first_pet", "Your first pet's name")
    "birth_city" -> tr("recovery.q.birth_city", "The city you were born in")
    "first_school" -> tr("recovery.q.first_school", "Your first school")
    "favourite_food" -> tr("recovery.q.favourite_food", "Your favourite food")
    else -> question
}

/** Pick one of the security questions the API accepts. */
@Composable
fun QuestionPicker(selected: String?, onPick: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box(Modifier.fillMaxWidth()) {
        OutlinedButton(onClick = { open = true }, modifier = Modifier.fillMaxWidth()) {
            Text(selected?.let { questionLabel(it) } ?: tr("recovery.question", "Security question"))
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            RECOVERY_QUESTIONS.forEach { q ->
                DropdownMenuItem(text = { Text(questionLabel(q)) }, onClick = { onPick(q); open = false })
            }
        }
    }
}

/**
 * "Forgot password" with no email or SMS (api/routers/recovery.py): the mobile number or
 * username, then the security answer and a new password. No question set, or the answer is
 * forgotten: ask the admins, who reset it from Users.
 */
@Composable
fun ForgotPasswordScreen(app: App, onBack: () -> Unit) {
    var step by rememberSaveable { mutableStateOf("identify") }
    var identifier by rememberSaveable { mutableStateOf("") }
    var username by rememberSaveable { mutableStateOf("") }
    var question by rememberSaveable { mutableStateOf<String?>(null) }
    var answer by rememberSaveable { mutableStateOf("") }
    var password by rememberSaveable { mutableStateOf("") }
    var confirm by rememberSaveable { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val weak = tr("signup.password.hint", "At least 8 characters, with an upper-case letter, a lower-case letter, a digit and a symbol.")
    val mismatch = tr("signup.passwordMismatch", "Passwords do not match.")

    fun launchTask(block: suspend () -> Unit) {
        busy = true
        error = null
        scope.launch {
            try {
                block()
            } catch (e: Exception) {
                error = messageFor(e)
            } finally {
                busy = false
            }
        }
    }

    fun askAdmin() = launchTask {
        app.api.recoveryHelp(identifier)
        step = "asked"
    }

    AuthLayout(
        title = tr("forgot.title", "Reset your password"),
        tagline = tr("forgot.intro", "Enter the mobile number or username on your account."),
    ) {
        FormAlert(error)
        val account = tr("forgot.account", "Account: {username}", "username" to username)
        when (step) {
            "identify" -> {
                Field(tr("forgot.identifier", "Mobile number or username"), identifier, KeyboardType.Ascii) { identifier = it }
                Primary(busy, tr("forgot.next", "Next"), tr("forgot.checking", "Checking…"), identifier.trim().length >= 3) {
                    launchTask {
                        val found = app.api.recoveryStart(identifier)
                        username = found.username
                        question = found.question
                        step = if (found.question != null) "answer" else "noQuestion"
                    }
                }
            }
            "answer" -> {
                Text(account, style = MaterialTheme.typography.bodyMedium)
                Text(tr("forgot.answerPrompt", "Answer your security question and choose a new password."), style = MaterialTheme.typography.bodySmall)
                Field(question?.let { questionLabel(it) } ?: "", answer) { answer = it }
                Field(tr("forgot.newPassword", "New password"), password, KeyboardType.Password, secret = true, hint = weak) { password = it }
                Field(tr("forgot.confirmPassword", "Confirm new password"), confirm, KeyboardType.Password, secret = true) { confirm = it }
                Primary(busy, tr("forgot.reset", "Reset password"), tr("forgot.resetting", "Resetting…"), answer.trim().length >= 2 && password.isNotEmpty()) {
                    if (password != confirm) {
                        error = mismatch
                    } else if (Forms.password(password) != null) {
                        error = weak
                    } else {
                        launchTask {
                            app.api.recoveryReset(identifier, answer, password)
                            step = "done"
                        }
                    }
                }
                TextButton(onClick = { askAdmin() }, enabled = !busy) { Text(tr("forgot.forgotAnswer", "Forgot the answer?")) }
            }
            "noQuestion" -> {
                Text(account, style = MaterialTheme.typography.bodyMedium)
                Text(tr("forgot.noQuestion", "This account has no security question yet, so we will reset your password for you."))
                Primary(busy, tr("forgot.askAdmin", "Ask us to reset it"), tr("forgot.asking", "Sending…"), true) { askAdmin() }
            }
            "done" -> Text(tr("forgot.done", "Your password has been changed. Sign in with the new one."))
            "asked" -> Text(
                tr("forgot.asked", "We have your request. Our team will reset your password and contact you on the mobile number on your account."),
            )
        }
        SwitchAuthLink("", tr("forgot.backToSignIn", "Back to sign in"), onBack)
    }
}

/** True when a security answer is long enough to save. */
fun answerOk(answer: String) = answer.trim().length >= 2

@Composable
private fun Primary(busy: Boolean, label: String, busyLabel: String, enabled: Boolean, onClick: () -> Unit) {
    Button(
        onClick = onClick,
        enabled = enabled && !busy,
        shape = RoundedCornerShape(14.dp),
        modifier = Modifier.fillMaxWidth().height(52.dp),
    ) {
        if (busy) {
            CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary)
            Text(busyLabel, modifier = Modifier.padding(start = 10.dp))
        } else {
            Text(label, fontWeight = FontWeight.SemiBold)
        }
    }
}
