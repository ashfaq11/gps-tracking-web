package com.gpstracking.nativeapp.data

import android.content.Context
import com.gpstracking.core.apiErrorDetail
import com.gpstracking.nativeapp.App
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import okhttp3.Interceptor
import okhttp3.Response
import java.io.IOException

/** One banner: what happened, and whether it went wrong. `id` lets the same text show again. */
data class Notice(val text: String, val isError: Boolean, val id: Long = System.nanoTime())

/**
 * A banner at the top after every change sent to the server -- renaming a
 * vehicle, picking an icon, renewing a subscription, approving a tracker,
 * placing an order...: green when it was saved, red with the reason when it
 * was not, so nobody is left wondering whether a tap worked. One place for
 * every screen: it watches the API's writes. Reads, sign-in/out, push
 * registration and marking alerts read stay silent, and so does an expired session (that signs out);
 * signing up only speaks up when it fails. Forms also post their own, for
 * fields to fix before anything is sent ([show]).
 */
class SavedNotice(private val context: Context) : Interceptor {
    private val state = MutableStateFlow<Notice?>(null)
    val current: StateFlow<Notice?> = state.asStateFlow()

    /** Bottom sheets open: they sit above the screen, so they show the banner themselves. */
    val sheets = MutableStateFlow(0)

    fun dismiss(notice: Notice) {
        state.compareAndSet(notice, null)
    }

    /** A banner of the screen's own: a form with fields to fix, say. */
    fun show(text: String, isError: Boolean) = post(text, isError)

    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        val path = request.url.encodedPath
        val signInOut = path.endsWith("/auth/login") || path.endsWith("/auth/logout")
        // Marking alerts read happens by itself whenever the notifications are looked at.
        // "I'm open" and crash reports are the app talking to the server by itself, not a change someone made.
        val byItself = path.endsWith("/auth/active") || path.endsWith("/crashes")
        val quiet = request.method == "GET" || signInOut || byItself || "/push/" in path || "/ingest/" in path || path.endsWith("/alerts/seen")
        // A new account opens the app: only a refusal needs saying.
        val failuresOnly = path.endsWith("/auth/signup")
        val response = try {
            chain.proceed(request)
        } catch (e: IOException) {
            if (!quiet) post(t("native.notice.offline", "Cannot reach the server. Nothing was saved."), isError = true)
            throw e
        }
        if (!quiet) {
            when {
                response.isSuccessful -> if (!failuresOnly) noticeFor(request.method, path).let { (key, fallback) -> post(t(key, fallback), isError = false) }
                response.code != 401 -> post(reason(response) ?: t("native.notice.failed", "Not saved. Please try again."), isError = true)
            }
        }
        return response
    }

    private fun post(text: String, isError: Boolean) = state.update { Notice(text, isError) }

    private fun t(key: String, fallback: String) = (context.applicationContext as App).i18n.t(key, fallback)

    /** The API's own explanation (`detail`), when it gave one -- a refused field's included. */
    private fun reason(response: Response): String? = runCatching {
        apiErrorDetail(Json.parseToJsonElement(response.peekBody(16_384).string()).jsonObject["detail"])
    }.getOrNull()

    private fun noticeFor(method: String, path: String): Pair<String, String> = when {
        path.endsWith("/relay") || "/tracker/" in path -> "native.notice.sent" to "Command sent"
        path.endsWith("/cancel") -> "native.notice.cancelled" to "Cancelled"
        method == "POST" && path.endsWith("/shop/orders") -> "native.notice.ordered" to "Order placed"
        // Lifting metering is a change to the subscription, not a removal
        // (and saving a device's dates ends with one).
        method == "DELETE" && path.endsWith("/subscription") -> "native.notice.saved" to "Saved"
        method == "DELETE" -> "native.notice.removed" to "Removed"
        else -> "native.notice.saved" to "Saved"
    }
}
