package com.gpstracking.core

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.withContext
import kotlinx.serialization.KSerializer
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonPrimitive
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import java.io.IOException
import java.time.Instant
import java.util.concurrent.TimeUnit

/** A failed API call, with the message the API itself gave where there is one. */
class ApiException(val status: Int, message: String) : IOException(message) {
    val isUnauthorized: Boolean get() = status == 401
}

/**
 * The FastAPI service, `/api/v1` -- the same endpoints the web dashboard
 * uses, so the two apps can never see different data. Bearer token auth;
 * `token` is read for every call so a sign-out takes effect at once.
 */
class ApiClient(
    baseUrl: String,
    private val token: () -> String?,
    private val http: OkHttpClient = defaultHttp(),
) {
    private val api: HttpUrl = "${baseUrl.trimEnd('/')}/api/v1/".toHttpUrl()

    val json = Json { ignoreUnknownKeys = true; explicitNulls = false }

    suspend fun login(username: String, password: String): LoginResponse =
        post("auth/login", json.encodeToString(LoginRequest.serializer(), LoginRequest(username.trim(), password)), LoginResponse.serializer())

    suspend fun logout() {
        runCatching { post<Unit>("auth/logout", "{}", null) }
    }

    suspend fun me(): User = get(url("auth/me"), User.serializer())

    suspend fun devices(): List<Device> = get(url("devices"), ListSerializer(Device.serializer()))

    /** Every visible vehicle's newest fix, keyed by device id. */
    suspend fun latestAll(): Map<String, Fix> =
        get(url("devices/latest"), MapSerializer(String.serializer(), Fix.serializer()))

    /**
     * Every fix in [since, until], newest first, walking back page by page
     * (the API clamps one request to its own page size) -- each page's
     * oldest fix is the next page's `until`; the one-row overlap that
     * creates is removed by id.
     */
    suspend fun history(deviceId: String, since: Instant, until: Instant, pageSize: Int = 1000, maxPages: Int = 50): List<Fix> {
        val all = LinkedHashMap<Long, Fix>()
        var upper = until.toApi()
        repeat(maxPages) {
            val page = get(
                url("devices/$deviceId/locations") {
                    addQueryParameter("limit", pageSize.toString())
                    addQueryParameter("since", since.toApi())
                    addQueryParameter("until", upper)
                },
                ListSerializer(Fix.serializer()),
            )
            page.forEach { all.putIfAbsent(it.id, it) }
            if (page.size < pageSize) return all.values.toList()
            upper = page.last().receivedAt
        }
        return all.values.toList()
    }

    /**
     * Every new fix for the vehicles this account can see, pushed the moment
     * it lands (`/ws/live`). The token goes in the query: the server takes
     * it there because a browser socket cannot send headers. Ends (normally
     * or with an error) when the socket closes; the caller reconnects.
     */
    fun live(): Flow<Fix> = callbackFlow {
        val wsUrl = url("ws/live") { addQueryParameter("token", token().orEmpty()) }
            .toString()
            .replaceFirst("http", "ws")
        val socket = http.newWebSocket(
            Request.Builder().url(wsUrl).build(),
            object : WebSocketListener() {
                override fun onMessage(webSocket: WebSocket, text: String) {
                    runCatching { json.decodeFromString(Fix.serializer(), text) }.onSuccess { trySend(it) }
                }

                override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                    if (code == 4401) close(ApiException(401, "Session expired")) else close()
                }

                override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                    close(t)
                }
            },
        )
        awaitClose { socket.close(1000, null) }
    }

    private fun url(path: String, build: HttpUrl.Builder.() -> Unit = {}): HttpUrl =
        api.resolve(path)!!.newBuilder().apply(build).build()

    private suspend fun <T> get(url: HttpUrl, serializer: KSerializer<T>): T =
        call(Request.Builder().url(url).get(), serializer)

    private suspend fun <T> post(path: String, body: String, serializer: KSerializer<T>?): T =
        call(Request.Builder().url(url(path)).post(body.toRequestBody(JSON)), serializer)

    @Suppress("UNCHECKED_CAST")
    private suspend fun <T> call(builder: Request.Builder, serializer: KSerializer<T>?): T = withContext(Dispatchers.IO) {
        token()?.let { builder.header("Authorization", "Bearer $it") }
        http.newCall(builder.build()).execute().use { response ->
            val text = response.body?.string().orEmpty()
            if (!response.isSuccessful) throw ApiException(response.code, errorMessage(response.code, text))
            if (serializer == null) Unit as T else json.decodeFromString(serializer, text)
        }
    }

    private fun errorMessage(status: Int, text: String): String {
        val detail = runCatching { json.decodeFromString(ErrorBody.serializer(), text).detail }.getOrNull()
        val fromApi = (detail as? JsonPrimitive)?.content
        return when {
            !fromApi.isNullOrBlank() -> fromApi
            status == 401 -> "Wrong username or password, or your session has ended."
            status >= 500 -> "The server had a problem. Try again in a moment."
            else -> "Request failed ($status)."
        }
    }

    companion object {
        private val JSON = "application/json".toMediaType()

        fun defaultHttp(): OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            // Keeps the live socket from being dropped silently by NAT.
            .pingInterval(25, TimeUnit.SECONDS)
            .build()
    }
}
