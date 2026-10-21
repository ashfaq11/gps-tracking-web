package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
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

/** My account (name, email, mobile, password) and adding another tracker. */
@Composable
fun AccountScreen(app: App) {
    val user by app.session.user.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    var fullName by remember(user) { mutableStateOf(user?.fullName.orEmpty()) }
    var email by remember(user) { mutableStateOf(user?.email.orEmpty()) }
    var mobile by remember(user) { mutableStateOf(user?.mobile.orEmpty()) }
    var profileMessage by remember { mutableStateOf<String?>(null) }
    var current by remember { mutableStateOf("") }
    var next by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }
    var passwordMessage by remember { mutableStateOf<String?>(null) }
    var imei by remember { mutableStateOf("") }
    var claimMessage by remember { mutableStateOf<String?>(null) }
    val saved = tr("settings.markers.saved", "Saved")
    // Each form's problems show once its button has been tapped.
    var triedProfile by remember { mutableStateOf(false) }
    var triedPassword by remember { mutableStateOf(false) }
    var triedClaim by remember { mutableStateOf(false) }
    val emailProblem = Forms.email(email)
    val mobileProblem = Forms.mobile(mobile)
    val currentProblem = Forms.required(current)
    val nextProblem = Forms.password(next)
    val confirmProblem = Forms.confirm(next, confirm)
    val imeiProblem = Forms.imei(imei, required = true)

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        SectionCard(tr("settings.account.title", "My account")) {
            Muted(user?.username.orEmpty())
            Field(tr("signup.fullName", "Full name"), fullName) { fullName = it }
            Field(tr("signup.email", "Email"), email, KeyboardType.Email, error = problemText(emailProblem.takeIf { triedProfile })) { email = it }
            Field(tr("signup.mobile", "Mobile number"), mobile, KeyboardType.Phone, error = problemText(mobileProblem.takeIf { triedProfile })) { mobile = it }
            profileMessage?.let { Muted(it) }
            Button(onClick = {
                triedProfile = true
                if (emailProblem != null || mobileProblem != null) return@Button
                scope.launch {
                    profileMessage = try {
                        app.api.updateMe(SelfUpdate(fullName = fullName.trim(), email = email.trim().ifBlank { null }, mobile = mobile.trim().ifBlank { null }))
                        saved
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
                if (currentProblem != null || nextProblem != null || confirmProblem != null) return@Button
                scope.launch {
                    try {
                        app.api.updateMe(SelfUpdate(currentPassword = current, password = next))
                        // Every session ends with a password change, this one included.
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
                if (imeiProblem != null) return@Button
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
    }
}
