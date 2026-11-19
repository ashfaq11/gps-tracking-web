package com.gpstracking.nativeapp.data

import android.content.Context
import android.os.Build
import android.os.SystemClock
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_STRONG
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK
import androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Locks the app behind the phone's own fingerprint, face or screen lock (PIN, pattern, password).
 *
 * Off by default. When on, the app starts locked and locks again when it comes back from the
 * background after [LOCK_AFTER_MS]; [locked] drives the cover the activity draws over the app.
 * Nothing secret is stored here: the phone's lock does the checking, so a PIN works on phones
 * without a fingerprint reader. Needs Android 9 (API 28) -- on older phones the setting is
 * unavailable rather than risking the prompt's older, differently themed dialog.
 */
class AppLock(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("applock", Context.MODE_PRIVATE)
    private val enabledState = MutableStateFlow(prefs.getBoolean(KEY, false))
    val enabled: StateFlow<Boolean> = enabledState.asStateFlow()

    // A cold start of the app is a start from "away": locked at once when the lock is on.
    private val lockedState = MutableStateFlow(enabledState.value)
    val locked: StateFlow<Boolean> = lockedState.asStateFlow()

    private var leftAt = 0L

    /** The app went to the background. */
    fun onBackground() {
        leftAt = SystemClock.elapsedRealtime()
    }

    /** The app came back to the front: locked if it was away long enough. */
    fun onForeground() {
        if (enabledState.value && leftAt != 0L && SystemClock.elapsedRealtime() - leftAt > LOCK_AFTER_MS) {
            lockedState.value = true
        }
    }

    fun unlock() {
        leftAt = 0L
        lockedState.value = false
    }

    fun setEnabled(on: Boolean) {
        prefs.edit().putBoolean(KEY, on).apply()
        enabledState.value = on
        if (!on) lockedState.value = false
    }

    /** Whether this phone has a lock the app can ask for (a screen lock or an enrolled fingerprint/face). */
    fun available(context: Context): Boolean =
        Build.VERSION.SDK_INT >= MIN_SDK &&
            BiometricManager.from(context).canAuthenticate(authenticators()) == BiometricManager.BIOMETRIC_SUCCESS

    /**
     * Shows the phone's lock prompt; [onResult] gets true once the person got through, false if they
     * cancelled or the phone gave up. A failed fingerprint just lets them try again.
     */
    fun prompt(activity: FragmentActivity, title: String, subtitle: String, onResult: (Boolean) -> Unit) {
        if (!available(activity)) {
            onResult(false)
            return
        }
        val callback = object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) = onResult(true)

            override fun onAuthenticationError(errorCode: Int, errString: CharSequence) = onResult(false)
        }
        val info = BiometricPrompt.PromptInfo.Builder()
            .setTitle(title)
            .setSubtitle(subtitle)
            // No negative button: it is not allowed together with DEVICE_CREDENTIAL (the phone shows its own "use PIN").
            .setAllowedAuthenticators(authenticators())
            .build()
        BiometricPrompt(activity, ContextCompat.getMainExecutor(activity), callback).authenticate(info)
    }

    // Strong biometrics with a PIN fallback; before Android 11 that combination is not allowed, so weak ones.
    private fun authenticators(): Int =
        (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) BIOMETRIC_STRONG else BIOMETRIC_WEAK) or DEVICE_CREDENTIAL

    companion object {
        private const val KEY = "enabled"
        private const val MIN_SDK = Build.VERSION_CODES.P
        const val LOCK_AFTER_MS = 30_000L
    }
}
