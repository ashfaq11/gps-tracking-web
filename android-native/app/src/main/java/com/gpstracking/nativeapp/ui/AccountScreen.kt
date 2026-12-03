package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.TextButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.core.Forms
import com.gpstracking.core.SelfUpdate
import com.gpstracking.nativeapp.App
import kotlinx.coroutines.launch

/**
 * My account (name, email, mobile, password) and adding another tracker.
 * Each form checks its fields before sending -- what to fix under the
 * field, and a red banner on top -- and every save answers with the green
 * or red banner (SavedNotice).
 */
@Composable
fun AccountScreen(app: App) {
    val user by app.session.user.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    var fullName by remember(user) { mutableStateOf(user?.fullName.orEmpty()) }
    var email by remember(user) { mutableStateOf(user?.email.orEmpty()) }
    var mobile by remember(user) { mutableStateOf(user?.mobile.orEmpty()) }
    var profileError by remember { mutableStateOf<String?>(null) }
    var current by remember { mutableStateOf("") }
    var next by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }
    var passwordMessage by remember { mutableStateOf<String?>(null) }
    var imei by remember { mutableStateOf("") }
    var claimMessage by remember { mutableStateOf<String?>(null) }
    var deletePassword by remember { mutableStateOf("") }
    var deleteMessage by remember { mutableStateOf<String?>(null) }
    var confirmDelete by remember { mutableStateOf(false) }
    var question by remember { mutableStateOf<String?>(null) }
    var answer by remember { mutableStateOf("") }
    var recoveryPassword by remember { mutableStateOf("") }
    var recoveryMessage by remember { mutableStateOf<String?>(null) }
    var hasRecovery by remember(user) { mutableStateOf(user?.hasRecovery == true) }
    val recoverySaved = tr("settings.recovery.saved", "Security question saved.")
    var deleting by remember { mutableStateOf(false) }
    val fixFields = fixFieldsText()
    val passwordChanged = tr("native.account.passwordChanged", "Password changed. Please sign in again.")
    // Each form's problems show once its button has been tapped.
    var triedProfile by remember { mutableStateOf(false) }
    var triedPassword by remember { mutableStateOf(false) }
    var triedClaim by remember { mutableStateOf(false) }
    val nameProblem = Forms.fullName(fullName)
    val emailProblem = Forms.email(email)
    val mobileProblem = Forms.mobile(mobile)
    val currentProblem = Forms.required(current)
    val nextProblem = Forms.password(next)
    val confirmProblem = Forms.confirm(next, confirm)
    val imeiProblem = Forms.imei(imei, required = true)

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        SectionCard(tr("settings.account.title", "My account")) {
            Muted(user?.username.orEmpty())
            Field(tr("signup.fullName", "Full name"), fullName, error = problemText(nameProblem.takeIf { triedProfile })) { fullName = it }
            Field(tr("signup.email", "Email"), email, KeyboardType.Email, error = problemText(emailProblem.takeIf { triedProfile })) { email = it }
            Field(tr("signup.mobile", "Mobile number"), mobile, KeyboardType.Phone, error = problemText(mobileProblem.takeIf { triedProfile })) { mobile = it }
            ErrorText(profileError)
            Button(onClick = {
                triedProfile = true
                if (nameProblem != null || emailProblem != null || mobileProblem != null) {
                    app.notices.show(fixFields, isError = true)
                    return@Button
                }
                scope.launch {
                    profileError = try {
                        val updated = app.api.updateMe(SelfUpdate(fullName = fullName.trim(), email = email.trim().ifBlank { null }, mobile = mobile.trim().ifBlank { null }))
                        app.session.update(updated)
                        null
                    } catch (e: Exception) {
                        messageFor(e)
                    }
                }
            }) { Text(tr("geofence.save", "Save")) }
        }

        SectionCard(tr("settings.account.changePassword", "Change password")) {
            Field(required(tr("settings.account.currentPassword", "Current password")), current, KeyboardType.Password, secret = true, error = problemText(currentProblem.takeIf { triedPassword })) { current = it }
            Field(required(tr("settings.account.newPassword", "New password")), next, KeyboardType.Password, secret = true, error = problemText(nextProblem.takeIf { triedPassword })) { next = it }
            Field(required(tr("settings.account.confirmPassword", "Confirm new password")), confirm, KeyboardType.Password, secret = true, error = problemText(confirmProblem.takeIf { triedPassword })) { confirm = it }
            Muted(tr("settings.account.passwordHint", "Changing your password signs you out everywhere."))
            passwordMessage?.let { ErrorText(it) }
            Button(onClick = {
                triedPassword = true
                if (currentProblem != null || nextProblem != null || confirmProblem != null) {
                    app.notices.show(fixFields, isError = true)
                    return@Button
                }
                scope.launch {
                    try {
                        app.api.updateMe(SelfUpdate(currentPassword = current, password = next))
                        // Every session ends with a password change, this one included.
                        app.notices.show(passwordChanged, isError = false)
                        app.fleet.clear()
                        app.session.clear()
                    } catch (e: Exception) {
                        passwordMessage = messageFor(e)
                    }
                }
            }) { Text(tr("settings.account.changePassword", "Change password")) }
        }

        SectionCard(tr("settings.addDevice.title", "Add vehicle")) {
            Muted(tr("settings.addDevice.hint", "Claim another tracker for this account by its IMEI. It must already be switched on and reporting."))
            Field(required(tr("settings.addDevice.placeholder", "Device IMEI")), imei, KeyboardType.Number, error = problemText(imeiProblem.takeIf { triedClaim })) { imei = it.filter(Char::isDigit) }
            claimMessage?.let { Muted(it) }
            Button(onClick = {
                triedClaim = true
                if (imeiProblem != null) {
                    app.notices.show(fixFields, isError = true)
                    return@Button
                }
                scope.launch {
                    claimMessage = try {
                        val device = app.api.claimDevice(imei)
                        app.fleet.refresh()
                        imei = ""
                        triedClaim = false
                        "${device.label} ✓"
                    } catch (e: Exception) {
                        messageFor(e)
                    }
                }
            }) { Text(tr("settings.addDevice.add", "Add device")) }
        }

        // Security question for "Forgot password" (no email or SMS): not for an admin, reset by another admin.
        if (user?.isAdmin == false) {
            SectionCard(tr("settings.recovery.title", "Security question")) {
                Muted(
                    tr("settings.recovery.hint", "Lets you reset a forgotten password yourself from the sign-in page.") + " " +
                        if (hasRecovery) tr("settings.recovery.isSet", "Set. Save a new one below to change it.")
                        else tr("settings.recovery.notSet", "Not set yet. Without it, a forgotten password needs our help."),
                )
                QuestionPicker(question) { question = it }
                Field(tr("recovery.answer", "Secret answer"), answer) { answer = it.take(64) }
                Field(required(tr("settings.account.currentPassword", "Current password")), recoveryPassword, KeyboardType.Password, secret = true) { recoveryPassword = it }
                recoveryMessage?.let { ErrorText(it) }
                Button(
                    enabled = question != null && answerOk(answer) && recoveryPassword.isNotEmpty(),
                    onClick = {
                        val q = question ?: return@Button
                        scope.launch {
                            try {
                                app.api.setRecovery(q, answer.trim(), recoveryPassword)
                                answer = ""
                                recoveryPassword = ""
                                recoveryMessage = null
                                hasRecovery = true
                                app.notices.show(recoverySaved, isError = false)
                            } catch (e: Exception) {
                                recoveryMessage = messageFor(e)
                            }
                        }
                    },
                ) { Text(tr("settings.recovery.save", "Save security question")) }
            }
        }

        SectionCard(null) {
            LegalLinks()
        }

        // "Delete my account" (Play Store and the DPDP Act): not for an admin, whom another admin deactivates.
        if (user?.isAdmin == false) {
            SectionCard(tr("settings.delete.title", "Delete my account")) {
                Muted(tr("settings.delete.hint", "Removes your account, geofences, saved places, alerts, orders and support messages, and releases your trackers. Their location history is deleted on the normal 180-day schedule. This cannot be undone."))
                Field(required(tr("settings.account.currentPassword", "Current password")), deletePassword, KeyboardType.Password, secret = true) { deletePassword = it }
                deleteMessage?.let { ErrorText(it) }
                Button(
                    onClick = { if (deletePassword.isNotEmpty()) confirmDelete = true },
                    enabled = !deleting && deletePassword.isNotEmpty(),
                    colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error),
                ) { Text(tr("settings.delete.start", "Delete my account")) }
            }
        }
    }

    if (confirmDelete) {
        AlertDialog(
            onDismissRequest = { confirmDelete = false },
            title = { Text(tr("settings.delete.title", "Delete my account")) },
            text = { Text(tr("settings.delete.areYouSure", "Delete your account and its data permanently? This cannot be undone.")) },
            confirmButton = {
                TextButton(onClick = {
                    confirmDelete = false
                    deleting = true
                    scope.launch {
                        try {
                            app.api.deleteMe(deletePassword)
                            // The account and every session are gone: back to sign-in.
                            app.fleet.clear()
                            app.session.clear()
                        } catch (e: Exception) {
                            deleteMessage = messageFor(e)
                        } finally {
                            deleting = false
                        }
                    }
                }) { Text(tr("settings.delete.confirm", "Delete permanently"), color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = {
                TextButton(onClick = { confirmDelete = false }) { Text(tr("settings.delete.cancel", "Cancel")) }
            },
        )
    }
}
