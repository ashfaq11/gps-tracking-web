package com.gpstracking.nativeapp.data

import android.content.Context
import com.gpstracking.nativeapp.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import okhttp3.OkHttpClient
import okhttp3.Request

/**
 * "New version available": reads `/app/latest.json` from the web site (Cloudflare, free: not the API
 * server) -- the version and build number of the newest APK -- and offers the download when it is
 * newer than this install. At most one look every 12 hours, and silent when it cannot be made.
 *
 * Android checks the signature before installing, so only an APK signed with this app's own key
 * can ever replace it, whoever serves the file.
 */
class UpdateChecker(context: Context, private val http: OkHttpClient) {
    @Serializable
    class Latest(val versionName: String, val versionCode: Int)

    private val prefs = context.getSharedPreferences("updates", Context.MODE_PRIVATE)
    private val json = Json { ignoreUnknownKeys = true }
    private val state = MutableStateFlow<Latest?>(null)

    /** The newer version on offer, or null (none, already dismissed, or not looked yet). */
    val available: StateFlow<Latest?> = state.asStateFlow()

    /** Where the APK is: opening it in the browser downloads it and Android offers to install. */
    val downloadUrl: String get() = BuildConfig.WEB_BASE_URL + "/app/gps-tracking.apk"

    /**
     * Looks for a newer version. [everyMs] is the shortest gap between two real looks: the app asks on
     * every opening (see AppRoot), so a new release is seen within half an hour of it going out.
     */
    suspend fun check(everyMs: Long = TWELVE_HOURS) {
        val now = System.currentTimeMillis()
        if (now - prefs.getLong(CHECKED_AT, 0) >= everyMs) {
            runCatching { fetch() }.onSuccess { latest ->
                prefs.edit().putLong(CHECKED_AT, now).putInt(CODE, latest.versionCode).putString(NAME, latest.versionName).apply()
            }
        }
        // Whatever was last learned, until the next look.
        val code = prefs.getInt(CODE, 0)
        val name = prefs.getString(NAME, null)
        state.value = if (name != null && code > BuildConfig.VERSION_CODE && prefs.getInt(DISMISSED, 0) != code) Latest(name, code) else null
    }

    /** The answer to a look the person asked for. */
    sealed interface Outcome {
        data object UpToDate : Outcome
        class Newer(val latest: Latest) : Outcome
        data object Failed : Outcome
    }

    /**
     * "Check for updates" in Settings: looks now, whatever the 12-hour wait and an earlier "Later" --
     * the person asked. A newer version is also put on the banner.
     */
    suspend fun checkNow(): Outcome {
        val latest = runCatching { fetch() }.getOrNull() ?: return Outcome.Failed
        prefs.edit()
            .putLong(CHECKED_AT, System.currentTimeMillis())
            .putInt(CODE, latest.versionCode)
            .putString(NAME, latest.versionName)
            .remove(DISMISSED)
            .apply()
        return if (latest.versionCode > BuildConfig.VERSION_CODE) {
            state.value = latest
            Outcome.Newer(latest)
        } else {
            state.value = null
            Outcome.UpToDate
        }
    }

    /**
     * Whether to download and install [latest] by itself, without the person tapping Update: once per
     * version only, so a "Cancel" on Android's install screen is not asked again and again (the
     * banner's Update button stays for that).
     */
    fun takeAutoInstall(latest: Latest): Boolean {
        if (prefs.getInt(AUTO_TRIED, 0) == latest.versionCode) return false
        prefs.edit().putInt(AUTO_TRIED, latest.versionCode).apply()
        return true
    }

    /** "Later": not for this version again; a newer one is offered afresh. */
    fun dismiss(latest: Latest) {
        prefs.edit().putInt(DISMISSED, latest.versionCode).apply()
        state.value = null
    }

    private suspend fun fetch(): Latest = withContext(Dispatchers.IO) {
        val request = Request.Builder().url(BuildConfig.WEB_BASE_URL + "/app/latest.json").get().build()
        http.newCall(request).execute().use { response ->
            if (!response.isSuccessful) error("HTTP ${response.code}")
            json.decodeFromString(Latest.serializer(), response.body?.string().orEmpty())
        }
    }

    companion object {
        const val CHECKED_AT = "checkedAt"
        const val CODE = "latestCode"
        const val NAME = "latestName"
        const val DISMISSED = "dismissedCode"
        const val AUTO_TRIED = "autoInstallTriedCode"
        const val TWELVE_HOURS = 12L * 3_600_000L
        /** On opening: at most one look per half hour. */
        const val ON_OPEN = 30L * 60_000L
    }
}
