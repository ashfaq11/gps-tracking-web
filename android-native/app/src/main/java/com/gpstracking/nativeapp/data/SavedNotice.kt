package com.gpstracking.nativeapp.data

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.widget.Toast
import com.gpstracking.nativeapp.App
import okhttp3.Interceptor
import okhttp3.Response

/**
 * A short "Saved" popup after every change the server accepted -- renaming a
 * vehicle, picking an icon, renewing a subscription, approving a tracker,
 * placing an order... -- so nobody is left wondering whether a tap worked.
 * One place for every screen: it watches the API's successful writes. Reads,
 * sign-in/out and push registration stay silent; failures are already shown
 * by each screen.
 */
class SavedNotice(private val context: Context) : Interceptor {
    private val main = Handler(Looper.getMainLooper())

    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        val response = chain.proceed(request)
        if (request.method != "GET" && response.isSuccessful) {
            noticeFor(request.method, request.url.encodedPath)?.let { (key, fallback) ->
                main.post {
                    val i18n = (context.applicationContext as App).i18n
                    Toast.makeText(context, i18n.t(key, fallback), Toast.LENGTH_SHORT).show()
                }
            }
        }
        return response
    }

    private fun noticeFor(method: String, path: String): Pair<String, String>? = when {
        "/auth/" in path || "/push/" in path || "/ingest/" in path -> null
        path.endsWith("/relay") || "/tracker/" in path -> "native.notice.sent" to "Command sent"
        path.endsWith("/cancel") -> "native.notice.cancelled" to "Cancelled"
        method == "POST" && path.endsWith("/shop/orders") -> "native.notice.ordered" to "Order placed"
        method == "DELETE" -> "native.notice.removed" to "Removed"
        else -> "native.notice.saved" to "Saved"
    }
}
