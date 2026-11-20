package com.gpstracking.nativeapp.data

import android.content.Context
import android.os.Build
import com.gpstracking.nativeapp.BuildConfig
import com.gpstracking.core.ApiClient
import com.gpstracking.core.CrashIn
import kotlinx.coroutines.CancellationException
import org.json.JSONObject
import java.io.File
import java.io.PrintWriter
import java.io.StringWriter
import java.time.Instant

/**
 * The last crash, kept on the phone so it can be shared from Settings: a
 * crash only shows on a device, and a customer cannot attach a debugger.
 * Installed first thing in App.onCreate; it records the stack trace, then
 * hands over to Android's own handler, which closes the app as before.
 */
class CrashLog(context: Context) {
    private val file = File(context.filesDir, "last_crash.txt")

    /** The crash waiting to be sent to the server (at most one; a newer crash replaces it). */
    private val pending = File(context.filesDir, "pending_crash.json")

    fun install() {
        val previous = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, error ->
            runCatching { file.writeText(describe(thread, error)) }
            runCatching { pending.writeText(pendingJson(error)) }
            previous?.uncaughtException(thread, error)
        }
    }

    /**
     * Sends the crash saved by the last run, once: called when the app is signed in and online.
     * It is kept (and tried again next start) if the server cannot be reached or says too many;
     * dropped once sent, or after a week. Only the error, its stack trace and the app, Android
     * and phone model are sent -- nothing typed or shown on screen.
     */
    suspend fun sendPending(api: ApiClient) {
        val raw = runCatching { pending.takeIf { it.isFile }?.readText() }.getOrNull() ?: return
        val saved = runCatching { JSONObject(raw) }.getOrNull()
        if (saved == null || System.currentTimeMillis() - saved.optLong("at") > WEEK_MS) {
            pending.delete()
            return
        }
        val report = CrashIn(
            appVersion = saved.optString("app_version"),
            androidVersion = saved.optString("android_version"),
            deviceModel = saved.optString("device_model"),
            error = saved.optString("error").ifBlank { "Unknown crash" },
            trace = saved.optString("trace").ifBlank { null },
        )
        try {
            api.reportCrash(report)
            pending.delete()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            // Kept for the next start.
        }
    }

    private fun pendingJson(error: Throwable): String {
        val trace = StringWriter().also { error.printStackTrace(PrintWriter(it)) }.toString()
        return JSONObject()
            .put("at", System.currentTimeMillis())
            .put("error", "${error.javaClass.name}: ${error.message ?: ""}".take(500))
            .put("trace", trace.take(8000))
            .put("app_version", BuildConfig.VERSION_NAME)
            .put("android_version", "${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})")
            .put("device_model", "${Build.MANUFACTURER} ${Build.MODEL}".take(80))
            .toString()
    }

    /** The recorded crash, or null if there is none. */
    fun read(): String? = runCatching { file.takeIf { it.isFile }?.readText() }.getOrNull()

    fun clear() {
        file.delete()
    }

    private companion object {
        const val WEEK_MS = 7L * 24 * 3600 * 1000
    }

    private fun describe(thread: Thread, error: Throwable): String {
        val trace = StringWriter().also { error.printStackTrace(PrintWriter(it)) }
        return buildString {
            appendLine("GPS Tracking ${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})")
            appendLine("Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT}), ${Build.MANUFACTURER} ${Build.MODEL}")
            appendLine("At ${Instant.now()} on thread ${thread.name}")
            appendLine()
            append(trace)
        }
    }
}
