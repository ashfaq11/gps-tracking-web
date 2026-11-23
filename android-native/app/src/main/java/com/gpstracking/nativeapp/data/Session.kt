package com.gpstracking.nativeapp.data

import android.content.Context
import com.gpstracking.core.AlertKind
import com.gpstracking.core.LoginResponse
import com.gpstracking.core.User
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.json.Json

/**
 * The signed-in account: the API's bearer token and who it belongs to, kept
 * in app-private storage so the app opens signed in. Cleared on sign-out and
 * whenever the API answers 401 (expired, or the account was switched off).
 */
class Session(context: Context) {
    private val prefs = context.getSharedPreferences("session", Context.MODE_PRIVATE)
    private val json = Json { ignoreUnknownKeys = true }
    private val current: MutableStateFlow<User?>

    init {
        // A token saved by an older version is plain: write it back encrypted, once.
        prefs.getString(KEY_TOKEN, null)?.takeIf { !TokenVault.isEncrypted(it) }?.let { plain ->
            TokenVault.encrypt(plain)?.let { prefs.edit().putString(KEY_TOKEN, it).apply() }
        }
        current = MutableStateFlow(restore())
    }

    val user: StateFlow<User?> = current.asStateFlow()

    /**
     * An admin looking in as another account (read-only): the view's token lives in memory only, and the
     * admin's own account is kept aside. Nothing of the view is ever written to storage, so a view cannot
     * become the saved sign-in -- if the app is killed during one, the admin simply comes back as themselves.
     */
    private var viewToken: String? = null
    private var asideUser: User? = null
    private val viewingState = MutableStateFlow(false)
    val viewing: StateFlow<Boolean> = viewingState.asStateFlow()

    fun startView(login: LoginResponse) {
        if (viewToken == null) asideUser = current.value
        viewToken = login.token
        current.value = login.user
        viewingState.value = true
    }

    /** Back to the admin's own account. */
    fun endView() {
        viewToken = null
        current.value = asideUser ?: restore()
        asideUser = null
        viewingState.value = false
    }

    /**
     * An "alerts read up to here" mark that could not reach the server (offline):
     * kept on the phone and sent with the next successful refresh, so reading
     * alerts in a tunnel still clears the badge everywhere once back online.
     */
    var pendingSeenId: Long?
        get() = prefs.getLong(KEY_PENDING_SEEN, 0L).takeIf { it > 0 }
        set(value) = prefs.edit().putLong(KEY_PENDING_SEEN, value ?: 0L).apply()

    /** The sign-in token, decrypted; null when signed out (or when it can no longer be read, which means the same). */
    val token: String? get() = viewToken ?: prefs.getString(KEY_TOKEN, null)?.let(TokenVault::decrypt)

    fun save(login: LoginResponse) {
        prefs.edit()
            // Encrypted with a Keystore key; plain only if the Keystore refuses, so signing in never fails for it.
            .putString(KEY_TOKEN, TokenVault.encrypt(login.token) ?: login.token)
            .putString(KEY_USER, json.encodeToString(User.serializer(), login.user))
            .apply()
        current.value = login.user
    }

    /** The account as the server has it now -- after an admin changed it, say. */
    fun update(user: User) {
        if (current.value?.id != user.id || token == null) return
        if (viewToken != null) {
            current.value = user // a view never writes to storage
            return
        }
        prefs.edit().putString(KEY_USER, json.encodeToString(User.serializer(), user)).apply()
        current.value = user
    }

    fun clear() {
        // Signing out of (or losing) a view only ends the view; the admin stays signed in as themselves.
        if (viewToken != null) {
            endView()
            return
        }
        prefs.edit().clear().apply()
        current.value = null
    }

    private fun restore(): User? {
        if (token == null) return null
        val stored = prefs.getString(KEY_USER, null) ?: return null
        return runCatching { json.decodeFromString(User.serializer(), stored) }.getOrNull()
    }

    private companion object {
        const val KEY_TOKEN = "token"
        const val KEY_USER = "user"
        const val KEY_PENDING_SEEN = "pending_seen_id"
    }
}

/**
 * Alert preferences: whether alerts run in the background (the
 * AlertService), which kinds are announced, the speed limit the driving
 * report starts from (each vehicle's overspeed *alert* limit is the
 * server's), and how far the service has got through the alerts history.
 */
class AlertsSettings(context: Context) {
    private val prefs = context.getSharedPreferences("alerts", Context.MODE_PRIVATE)
    private val state: MutableStateFlow<Boolean>
    private val kindsState: MutableStateFlow<Set<AlertKind>>
    private val limitState = MutableStateFlow(prefs.getInt(KEY_LIMIT, 80))

    init {
        // Everything on by default. Once, on this version: alerts that an expired
        // session had switched off (it did, until now) and kinds left off come
        // back on; Settings can still switch any of them off afterwards.
        if (!prefs.getBoolean(KEY_DEFAULT_ON, false)) {
            prefs.edit().putBoolean(KEY, true).remove(KEY_KINDS_OFF).remove(KEY_KINDS).putBoolean(KEY_DEFAULT_ON, true).apply()
        }
        state = MutableStateFlow(prefs.getBoolean(KEY, true))
        kindsState = MutableStateFlow(loadKinds())
    }

    val enabled: StateFlow<Boolean> = state.asStateFlow()
    val kinds: StateFlow<Set<AlertKind>> = kindsState.asStateFlow()
    val speedLimitKmh: StateFlow<Int> = limitState.asStateFlow()

    private val silentState = MutableStateFlow(prefs.getBoolean(KEY_SILENT, false))

    /** Alerts still appear, but without sound or vibration (they use the silent notification channel). */
    val silent: StateFlow<Boolean> = silentState.asStateFlow()

    fun setSilent(on: Boolean) {
        prefs.edit().putBoolean(KEY_SILENT, on).apply()
        silentState.value = on
    }

    private val quietOnState = MutableStateFlow(prefs.getBoolean(KEY_QUIET_ON, false))
    private val quietFromState = MutableStateFlow(prefs.getInt(KEY_QUIET_FROM, 22))
    private val quietToState = MutableStateFlow(prefs.getInt(KEY_QUIET_TO, 6))

    /** Quiet hours: between [quietFrom] and [quietTo] (whole hours, may wrap past midnight) alerts arrive silently. */
    val quietEnabled: StateFlow<Boolean> = quietOnState.asStateFlow()
    val quietFrom: StateFlow<Int> = quietFromState.asStateFlow()
    val quietTo: StateFlow<Int> = quietToState.asStateFlow()

    fun setQuiet(on: Boolean) {
        prefs.edit().putBoolean(KEY_QUIET_ON, on).apply()
        quietOnState.value = on
    }

    fun setQuietHours(from: Int, to: Int) {
        val f = ((from % 24) + 24) % 24
        val t = ((to % 24) + 24) % 24
        prefs.edit().putInt(KEY_QUIET_FROM, f).putInt(KEY_QUIET_TO, t).apply()
        quietFromState.value = f
        quietToState.value = t
    }

    /** Whether it is quiet hours at [hour] (0-23). From equal to To means no quiet window. */
    fun isQuiet(hour: Int = java.time.LocalTime.now().hour): Boolean {
        if (!quietOnState.value) return false
        val from = quietFromState.value
        val to = quietToState.value
        return when {
            from == to -> false
            from < to -> hour in from until to
            else -> hour >= from || hour < to
        }
    }

    fun set(on: Boolean) {
        val edit = prefs.edit().putBoolean(KEY, on)
        // Back on later, alerts start from then: those while alerts were off
        // are not announced (they are in the history).
        if (!on) edit.remove(KEY_ALERT_CURSOR)
        edit.apply()
        state.value = on
    }

    fun setKind(kind: AlertKind, on: Boolean) {
        val next = if (on) kindsState.value + kind else kindsState.value - kind
        val off = AlertKind.entries.filterNot { it in next }.map { it.name }.toSet()
        prefs.edit().putStringSet(KEY_KINDS_OFF, off).remove(KEY_KINDS).apply()
        kindsState.value = next
    }

    /**
     * The newest alert the alert service has looked at (an alert id), so a
     * restart -- the phone rebooting, Android stopping the service --
     * catches up instead of missing a vehicle stopping overnight.
     * Null: start from now.
     */
    var alertCursor: Long?
        get() = if (prefs.contains(KEY_ALERT_CURSOR)) prefs.getLong(KEY_ALERT_CURSOR, 0L) else null
        set(value) {
            val edit = prefs.edit()
            if (value == null) edit.remove(KEY_ALERT_CURSOR) else edit.putLong(KEY_ALERT_CURSOR, value)
            edit.apply()
        }

    /** Whether first start has asked for the app's permissions yet. */
    val permissionsAsked: Boolean get() = prefs.getBoolean(KEY_ASKED, false)

    fun markPermissionsAsked() {
        prefs.edit().putBoolean(KEY_ASKED, true).apply()
    }

    fun wants(kind: AlertKind): Boolean = kind in kindsState.value

    // Every kind on by default. Saved as the kinds switched off, so one an
    // update adds starts on; earlier builds saved the ones switched on.
    private fun loadKinds(): Set<AlertKind> {
        val off = prefs.getStringSet(KEY_KINDS_OFF, null)
            ?: prefs.getStringSet(KEY_KINDS, null)?.let { on -> OLD_KINDS - on }
            ?: emptySet()
        return AlertKind.entries.filterNot { it.name in off }.toSet()
    }

    private companion object {
        const val KEY = "enabled"
        const val KEY_KINDS = "kinds"
        const val KEY_KINDS_OFF = "kinds_off"
        const val KEY_LIMIT = "speed_limit_kmh"
        const val KEY_ALERT_CURSOR = "alert_cursor"
        const val KEY_ASKED = "permissions_asked"
        const val KEY_SILENT = "silent"
        const val KEY_QUIET_ON = "quiet_on"
        const val KEY_QUIET_FROM = "quiet_from"
        const val KEY_QUIET_TO = "quiet_to"
        const val KEY_DEFAULT_ON = "default_on_v1"

        /** The kinds there were when [KEY_KINDS] was saved. */
        val OLD_KINDS = setOf("MOTION", "IGNITION", "OVERSPEED", "HARSH")
    }
}
