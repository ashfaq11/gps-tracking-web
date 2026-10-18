package com.gpstracking.nativeapp.data

import android.content.Context
import android.os.Build
import com.gpstracking.nativeapp.BuildConfig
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

    fun install() {
        val previous = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, error ->
            runCatching { file.writeText(describe(thread, error)) }
            previous?.uncaughtException(thread, error)
        }
    }

    /** The recorded crash, or null if there is none. */
    fun read(): String? = runCatching { file.takeIf { it.isFile }?.readText() }.getOrNull()

    fun clear() {
        file.delete()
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
