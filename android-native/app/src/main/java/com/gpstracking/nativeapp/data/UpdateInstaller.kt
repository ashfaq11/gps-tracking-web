package com.gpstracking.nativeapp.data

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.provider.Settings
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.Call
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File

/**
 * The Update button: downloads the new APK inside the app and hands it to Android's package installer,
 * so there is no browser and no file manager in between.
 *
 * Android keeps its own check: only an APK signed with this app's key can replace it, whoever served the
 * file, and the person confirms the install on the system screen (once; on Android 12 and newer a later
 * update may go through without it). The result comes back to [InstallResultReceiver], which calls [report].
 */
class UpdateInstaller(private val context: Context, private val http: OkHttpClient, private val scope: CoroutineScope) {
    sealed interface State {
        data object Idle : State

        /** [percent] is -1 when the server does not say how big the file is. */
        data class Downloading(val percent: Int) : State

        data object Installing : State

        /** "Install unknown apps" is off for this app: ask for it, then carry on. */
        data object NeedsPermission : State

        data class Failed(val message: String, val failures: Int) : State
    }

    private val state = MutableStateFlow<State>(State.Idle)
    val status: StateFlow<State> = state.asStateFlow()

    private var job: Job? = null
    private var call: Call? = null
    private var failures = 0
    private var url: String? = null

    private val dir get() = File(context.cacheDir, "updates")

    fun canInstall(): Boolean = context.packageManager.canRequestPackageInstalls()

    /** Settings > Install unknown apps, for this app. */
    fun permissionSettings(): Intent =
        Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}"))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

    fun start(downloadUrl: String) {
        url = downloadUrl
        if (job?.isActive == true) return
        if (!canInstall()) {
            state.value = State.NeedsPermission
            return
        }
        job = scope.launch { runUpdate(downloadUrl) }
    }

    /** The person came back from the permission screen: carry on if they allowed it. */
    fun resumeAfterPermission() {
        if (state.value == State.NeedsPermission && canInstall()) url?.let { start(it) }
    }

    fun cancel() {
        job?.cancel()
        call?.cancel()
        cleanup()
        state.value = State.Idle
    }

    /** Back to the button (after an error, or a refused permission). */
    fun dismiss() {
        if (job?.isActive != true) state.value = State.Idle
    }

    fun cleanup() {
        runCatching { dir.deleteRecursively() }
    }

    /** What Android answered after the install was handed over. */
    fun report(status: Int, message: String?) {
        when (status) {
            PackageInstaller.STATUS_SUCCESS, PackageInstaller.STATUS_FAILURE_ABORTED -> {
                // Installed, or the person said no on the system screen: nothing went wrong.
                cleanup()
                state.value = State.Idle
            }
            else -> {
                failures++
                cleanup()
                state.value = State.Failed(message?.takeIf { it.isNotBlank() } ?: "Android could not install the update.", failures)
            }
        }
    }

    private suspend fun runUpdate(downloadUrl: String) {
        try {
            state.value = State.Downloading(0)
            val file = download(downloadUrl)
            state.value = State.Installing
            install(file)
            // Android takes over: the confirm screen, then the app is replaced and restarts.
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            failures++
            cleanup()
            state.value = State.Failed(e.message?.takeIf { it.isNotBlank() } ?: "The update could not be downloaded.", failures)
        }
    }

    private suspend fun download(downloadUrl: String): File = withContext(Dispatchers.IO) {
        dir.mkdirs()
        val part = File(dir, "gps-tracking.apk.part")
        val target = File(dir, "gps-tracking.apk")
        part.delete()
        target.delete()
        val running = http.newCall(Request.Builder().url(downloadUrl).get().build())
        call = running
        try {
            running.execute().use { response ->
                if (!response.isSuccessful) error("The download failed (HTTP ${response.code}).")
                val body = response.body ?: error("The download came back empty.")
                val total = body.contentLength()
                var done = 0L
                part.outputStream().use { out ->
                    body.byteStream().use { input ->
                        val buffer = ByteArray(64 * 1024)
                        while (true) {
                            ensureActive()
                            val n = input.read(buffer)
                            if (n < 0) break
                            out.write(buffer, 0, n)
                            done += n
                            state.value = State.Downloading(if (total > 0) (done * 100 / total).toInt().coerceIn(0, 100) else -1)
                        }
                    }
                }
                if (total > 0 && done != total) error("The download was cut short. Try again.")
                Unit
            }
            if (part.length() < MIN_APK_BYTES) error("The file is not an app update.")
            if (!part.renameTo(target)) error("The update could not be saved.")
            target
        } catch (e: Exception) {
            part.delete()
            throw e
        } finally {
            call = null
        }
    }

    private suspend fun install(file: File) = withContext(Dispatchers.IO) {
        val installer = context.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        params.setAppPackageName(context.packageName)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            // Lets a later update install without the confirm screen where Android allows it.
            params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        }
        val id = installer.createSession(params)
        installer.openSession(id).use { session ->
            file.inputStream().use { input ->
                session.openWrite("gps-tracking.apk", 0, file.length()).use { out ->
                    input.copyTo(out)
                    session.fsync(out)
                }
            }
            val intent = Intent(context, InstallResultReceiver::class.java).setAction(InstallResultReceiver.ACTION)
            // Mutable: Android adds the status and the confirm Intent to it.
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or
                (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0)
            session.commit(PendingIntent.getBroadcast(context, id, intent, flags).intentSender)
        }
    }

    private companion object {
        /** An APK of this app is megabytes; anything tiny is an error page, not an update. */
        const val MIN_APK_BYTES = 1_000_000L
    }
}
