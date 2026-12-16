package com.gpstracking.core

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.KSerializer
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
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
import java.time.Duration
import java.time.Instant
import java.util.concurrent.TimeUnit

/**
 * The API's own words for a refusal, from its `detail`: the text itself, or
 * -- for a request its validation turned down (422, a list) -- the first
 * field it named, put so a person can act on it. Null if it gave nothing usable.
 */
fun apiErrorDetail(detail: JsonElement?): String? {
    if (detail is JsonPrimitive) return detail.contentOrNull?.takeIf { it.isNotBlank() }
    val first = (detail as? JsonArray)?.firstOrNull() as? JsonObject ?: return null
    // Two shapes: stock FastAPI ({loc: [...], msg}) and this API's own 422 body (api/errors.py:
    // {field: "body.parked_s", error, type}). Without the second, a refused value showed only
    // "Not saved. Please try again."
    val msg = ((first["msg"] ?: first["error"]) as? JsonPrimitive)?.contentOrNull?.takeIf { it.isNotBlank() } ?: return null
    val places = (first["loc"] as? JsonArray).orEmpty()
        .mapNotNull { (it as? JsonPrimitive)?.takeIf { p -> p.isString }?.content }
        .ifEmpty { ((first["field"] as? JsonPrimitive)?.contentOrNull ?: "").split('.') }
    val field = places
        .lastOrNull { it.isNotBlank() && it != "body" && it != "query" && it != "path" }
        ?.replace('_', ' ')?.replaceFirstChar(Char::uppercase)
    return when {
        // The API's own rules (the password's, say) are already in words.
        msg.startsWith("Value error, ") -> msg.removePrefix("Value error, ")
        field == null -> msg
        // Not the pattern itself: nobody can act on a regular expression.
        msg.startsWith("String should match pattern") -> "$field is not valid."
        else -> "$field: ${msg.replaceFirstChar(Char::lowercase)}"
    }
}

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

    /**
     * Ends the session `token` names on the server. Never fails: signing out
     * an already-dead session is what the caller wanted anyway. Takes the
     * token explicitly so the phone can forget it first and tell the server
     * afterwards, without waiting on the network.
     */
    suspend fun logout(token: String? = this.token()) {
        if (token == null) return
        runCatching {
            call<Unit>(
                Request.Builder().url(url("auth/logout")).header("Authorization", "Bearer $token").post("{}".toRequestBody(JSON)),
                null,
            )
        }
    }

    suspend fun me(): User = get(url("auth/me"), User.serializer())

    /** Admin support: a 30-minute read-only session that shows the app as this account sees it. */
    suspend fun viewAs(userId: Long): LoginResponse =
        send("POST", "users/$userId/view-as", "{}", LoginResponse.serializer())

    suspend fun signup(request: SignupRequest): LoginResponse =
        send("POST", "auth/signup", body(SignupRequest.serializer(), request), LoginResponse.serializer())

    /** "Delete my account": removes the account and its data; every session ends with it. */
    suspend fun deleteMe(currentPassword: String) {
        send<Unit>("DELETE", "auth/me", body(DeleteAccountRequest.serializer(), DeleteAccountRequest(currentPassword)), null)
    }

    suspend fun updateMe(update: SelfUpdate): User =
        send("PATCH", "auth/me", body(SelfUpdate.serializer(), update), User.serializer())

    // --- devices --------------------------------------------------------

    suspend fun updateDevice(deviceId: String, update: DeviceProfileUpdate) {
        send<Unit>("PATCH", "devices/$deviceId", body(DeviceProfileUpdate.serializer(), update), null)
    }

    suspend fun claimDevice(deviceId: String): Device =
        send("POST", "devices/claim", body(DeviceClaimRequest.serializer(), DeviceClaimRequest(deviceId.trim())), Device.serializer())

    suspend fun subscription(deviceId: String): DeviceSubscription =
        get(url("devices/$deviceId/subscription"), DeviceSubscription.serializer())

    suspend fun putSubscription(deviceId: String, update: DeviceSubscriptionUpdate): DeviceSubscription =
        send("PUT", "devices/$deviceId/subscription", body(DeviceSubscriptionUpdate.serializer(), update), DeviceSubscription.serializer())

    /** Admin: lift metering -- the device never expires. Its installed and SIM dates stay. */
    suspend fun clearSubscription(deviceId: String): DeviceSubscription =
        send("DELETE", "devices/$deviceId/subscription", null, DeviceSubscription.serializer())

    /**
     * Admin: set a device's installed and/or SIM expiry date (YYYY-MM-DD,
     * null leaves one as it is) without touching its subscription. The API
     * only takes them with an end date, and a missing end date means "renew
     * for a year" -- so the current one is sent back, and an unmetered device
     * is put back to unmetered straight after.
     */
    suspend fun setDeviceDates(deviceId: String, current: DeviceSubscription, installedOn: String?, simExpiresOn: String?): DeviceSubscription {
        fun day(d: String?) = d?.let { java.time.LocalDate.parse(it).atStartOfDay().toInstant(java.time.ZoneOffset.UTC).toString() }
        val updated = putSubscription(
            deviceId,
            DeviceSubscriptionUpdate(subscriptionEndDate = current.subscriptionEndDate, installedAt = day(installedOn), simExpiryDate = day(simExpiresOn)),
        )
        return if (current.subscriptionEndDate == null) clearSubscription(deviceId) else updated
    }

    /** Admin: a new random share code (`code == null`) or a chosen one. */
    suspend fun setSecretCode(deviceId: String, code: String?): SecretCode =
        send("POST", "devices/$deviceId/secret-code", body(SecretCodeUpdate.serializer(), SecretCodeUpdate(code)), SecretCode.serializer())

    suspend fun relay(deviceId: String): RelayState = get(url("devices/$deviceId/relay"), RelayState.serializer())

    /** A cut needs the admin's own password; a restore never does. */
    suspend fun sendRelay(deviceId: String, action: String, password: String? = null): DeviceCommand =
        send("POST", "devices/$deviceId/relay", body(RelayCommandIn.serializer(), RelayCommandIn(action, password)), DeviceCommand.serializer())

    suspend fun setRelayEnabled(deviceId: String, enabled: Boolean): RelayState =
        send("PUT", "devices/$deviceId/relay/enabled", body(RelayEnabledIn.serializer(), RelayEnabledIn(enabled)), RelayState.serializer())

    suspend fun tracker(deviceId: String): TrackerState = get(url("devices/$deviceId/tracker"), TrackerState.serializer())

    suspend fun setTrackerInterval(deviceId: String, movingS: Int, parkedS: Int): DeviceCommand =
        send("POST", "devices/$deviceId/tracker/interval", body(TrackerIntervalIn.serializer(), TrackerIntervalIn(movingS, parkedS)), DeviceCommand.serializer())

    /** Admin: WHERE# -- the tracker answers with its position, which the server saves as a new fix. */
    suspend fun locate(deviceId: String): DeviceCommand =
        send("POST", "devices/$deviceId/locate", "{}", DeviceCommand.serializer())

    /** Admin: the newest WHERE# and the position it answered with (404 on an older server). */
    suspend fun locateResult(deviceId: String): LocateResult = get(url("devices/$deviceId/locate"), LocateResult.serializer())

    suspend fun readTrackerParams(deviceId: String): DeviceCommand =
        send("POST", "devices/$deviceId/tracker/params", "{}", DeviceCommand.serializer())

    /** CENTER,A,<number># -- the one number allowed to text the tracker; null removes it (CENTER,D#). */
    suspend fun setTrackerCenter(deviceId: String, number: String?): DeviceCommand {
        require(number == null || TRACKER_CENTER.matches(number)) { "Not a phone number" }
        val json = if (number == null) "{\"number\":null}" else "{\"number\":\"$number\"}"
        return send("POST", "devices/$deviceId/tracker/center", json, DeviceCommand.serializer())
    }

    /** Admin: the packets captured from one tracker, newest first; `afterId` fetches only newer ones (404 on an older server). */
    suspend fun trackerPackets(deviceId: String, afterId: Long = 0, limit: Int = 100): PacketLog =
        get(
            url("devices/$deviceId/packets") {
                addQueryParameter("limit", limit.toString())
                addQueryParameter("after_id", afterId.toString())
            },
            PacketLog.serializer(),
        )

    /** Admin: record this tracker's packets for a while; it switches itself off. */
    suspend fun startPacketCapture(deviceId: String, minutes: Int = 30): PacketLog =
        send("POST", "devices/$deviceId/packets/capture", body(PacketCaptureIn.serializer(), PacketCaptureIn(minutes)), PacketLog.serializer())

    suspend fun stopPacketCapture(deviceId: String): PacketLog =
        send("DELETE", "devices/$deviceId/packets/capture", null, PacketLog.serializer())

    // --- stats and reports ----------------------------------------------

    suspend fun summary(activeMinutes: Int = 15, recentHours: Int = 24): StatsSummary =
        get(
            url("stats/summary") {
                addQueryParameter("active_minutes", activeMinutes.toString())
                addQueryParameter("recent_hours", recentHours.toString())
            },
            StatsSummary.serializer(),
        )

    /** A report as a CSV file: `kind` is "report", "driving" or "engine-hours". */
    suspend fun csv(kind: String, since: Instant, until: Instant, extra: Map<String, String> = emptyMap()): ByteArray =
        withContext(Dispatchers.IO) {
            val request = Request.Builder().url(url("stats/$kind.csv") { window(since, until); extra.forEach { (k, v) -> addQueryParameter(k, v) } }).get()
            token()?.let { request.header("Authorization", "Bearer $it") }
            http.newCall(request.build()).execute().use { response ->
                val bytes = response.body?.bytes() ?: ByteArray(0)
                if (!response.isSuccessful) throw ApiException(response.code, errorMessage(response.code, String(bytes)))
                bytes
            }
        }

    /** Positions stored per IST day and per tracker (admin), `since`..`until` inclusive, at most 92 days. */
    suspend fun dailyPositions(since: java.time.LocalDate, until: java.time.LocalDate): DailyPositionReport =
        get(
            url("stats/positions/daily") {
                addQueryParameter("since", since.toString())
                addQueryParameter("until", until.toString())
            },
            DailyPositionReport.serializer(),
        )

    suspend fun trend(weeks: Int = 8): TrendReport =
        get(url("stats/trend") { addQueryParameter("weeks", weeks.toString()) }, TrendReport.serializer())

    suspend fun dailyReports(days: Int = 7): DailyReports =
        get(url("stats/daily-reports") { addQueryParameter("days", days.toString()) }, DailyReports.serializer())

    suspend fun dailyDistance(days: Int = 7): DailyDistance =
        get(url("stats/daily-distance") { addQueryParameter("days", days.toString()) }, DailyDistance.serializer())

    suspend fun tripReport(since: Instant, until: Instant): TripReport =
        get(url("stats/report") { window(since, until) }, TripReport.serializer())

    suspend fun drivingReport(since: Instant, until: Instant, speedLimitKmh: Int, idleCostPerHour: Double = 0.0): DrivingReport =
        get(
            url("stats/driving") {
                window(since, until)
                addQueryParameter("speed_limit_kmh", speedLimitKmh.toString())
                if (idleCostPerHour > 0) addQueryParameter("idle_cost_per_hour", idleCostPerHour.toString())
            },
            DrivingReport.serializer(),
        )

    suspend fun engineHours(since: Instant, until: Instant): EngineHoursReport =
        get(url("stats/engine-hours") { window(since, until) }, EngineHoursReport.serializer())

    // --- geofences ------------------------------------------------------

    suspend fun geofences(): List<Geofence> = get(url("geofences"), ListSerializer(Geofence.serializer()))

    suspend fun createGeofence(fence: GeofenceIn): Geofence =
        send("POST", "geofences", body(GeofenceIn.serializer(), fence), Geofence.serializer())

    suspend fun updateGeofence(id: Long, fence: GeofenceIn): Geofence =
        send("PATCH", "geofences/$id", body(GeofenceIn.serializer(), fence), Geofence.serializer())

    suspend fun deleteGeofence(id: Long) {
        send<Unit>("DELETE", "geofences/$id", null, null)
    }

    /**
     * Crossings, newest first; `deviceId` narrows to one vehicle, and
     * `afterId` to the ones newer than that event -- how alerts poll.
     */
    suspend fun geofenceEvents(
        since: Instant? = null,
        until: Instant? = null,
        limit: Int = 100,
        deviceId: String? = null,
        afterId: Long? = null,
    ): List<GeofenceEvent> =
        get(
            url("geofences/events") {
                addQueryParameter("limit", limit.toString())
                since?.let { addQueryParameter("since", it.toApi()) }
                until?.let { addQueryParameter("until", it.toApi()) }
                deviceId?.let { addQueryParameter("device_id", it) }
                afterId?.let { addQueryParameter("after_id", it.toString()) }
            },
            ListSerializer(GeofenceEvent.serializer()),
        )

    // --- alerts history -------------------------------------------------

    /**
     * The server's alerts history, newest first, a page at a time (`page`
     * 1 is the newest). `kinds` are server kinds (see AlertKind.serverKinds);
     * `afterId` returns only alerts newer than one already seen -- how alerts poll.
     */
    suspend fun alerts(
        since: Instant? = null,
        until: Instant? = null,
        kinds: List<String> = emptyList(),
        deviceId: String? = null,
        afterId: Long? = null,
        page: Int = 1,
        size: Int = 50,
    ): AlertPage =
        get(
            url("alerts") {
                addQueryParameter("page", page.toString())
                addQueryParameter("size", size.toString())
                since?.let { addQueryParameter("since", it.toApi()) }
                until?.let { addQueryParameter("until", it.toApi()) }
                kinds.forEach { addQueryParameter("kind", it) }
                deviceId?.let { addQueryParameter("device_id", it) }
                afterId?.let { addQueryParameter("after_id", it.toString()) }
            },
            AlertPage.serializer(),
        )

    suspend fun alertsUnread(): AlertUnread = get(url("alerts/unread"), AlertUnread.serializer())

    /** Everything up to `seenId` counts as read -- here and on the web. */
    suspend fun markAlertsSeen(seenId: Long): AlertUnread =
        send("PUT", "alerts/seen", body(SeenBody.serializer(), SeenBody(seenId)), AlertUnread.serializer())

    /** The overspeed limits that were set; a vehicle not listed has 80. */
    suspend fun speedLimits(): List<SpeedLimitEntry> =
        get(url("alerts/speed-limits"), ListSerializer(SpeedLimitEntry.serializer()))

    suspend fun setSpeedLimit(deviceId: String, limitKmh: Int): SpeedLimitEntry =
        send("PUT", "alerts/speed-limits/$deviceId", body(SpeedLimitBody.serializer(), SpeedLimitBody(limitKmh)), SpeedLimitEntry.serializer())

    /** Per geofence over the window; `deviceId` narrows everything to one vehicle. */
    suspend fun geofenceReport(since: Instant, until: Instant, deviceId: String? = null): GeofenceReport =
        get(
            url("geofences/report") {
                window(since, until)
                deviceId?.let { addQueryParameter("device_id", it) }
            },
            GeofenceReport.serializer(),
        )

    // --- Ask AI -----------------------------------------------------------

    /** Whether an administrator has configured the server-side Gemini key. The key is never sent to the phone. */
    suspend fun aiStatus(): AiStatus = get(url("ai/status"), AiStatus.serializer())

    /** Ask about this signed-in account's vehicles; the server enforces account scope. */
    suspend fun askAi(question: String, history: List<AskTurn> = emptyList()): AskResponse =
        send("POST", "ai/ask", body(AskRequest.serializer(), AskRequest(question.trim(), history.takeLast(10))), AskResponse.serializer())

    // --- server logs (admin) --------------------------------------------

    /** The weekly log files, newest first. */
    suspend fun logFiles(): List<LogFile> = get(url("logs"), ListSerializer(LogFile.serializer()))

    /** A page of one file's records, newest first; `level` ERROR/WARNING, `query` any text. */
    /** Admin: `GET /system/health`. */
    suspend fun systemHealth(): SystemHealth = get(url("system/health"), SystemHealth.serializer())

    /** Admin: `GET /system/slow` -- the slowest API routes since the API restarted. */
    suspend fun systemSlow(): SlowReport = get(url("system/slow"), SlowReport.serializer())

    /** Admin: `GET /system/usage`. */
    suspend fun systemUsage(): UsageReport = get(url("system/usage"), UsageReport.serializer())

    /** Street addresses for up to 20 `lat,lng` points, in order (null: not known yet). */
    suspend fun addresses(points: List<String>): List<AddressAnswer> =
        get(
            url("addresses") { addQueryParameter("points", points.joinToString("|")) },
            ListSerializer(AddressAnswer.serializer()),
        )

    /** The likely road across up to 30 gaps ([gapQuery] each), answers in the same order. */
    suspend fun roadPaths(gaps: List<String>): List<RoadPathAnswer> =
        get(
            url("road-paths") { addQueryParameter("gaps", gaps.joinToString("|")) },
            ListSerializer(RoadPathAnswer.serializer()),
        )

    /** Which maps the admin switched on (any signed-in account). */
    suspend fun mapSettings(): MapSettings = get(url("map-settings"), MapSettings.serializer())

    /** The notices showing now, critical first (any signed-in account). */
    suspend fun announcements(): List<Announcement> =
        get(url("announcements"), ListSerializer(Announcement.serializer()))

    /** Every notice, ended or not, newest first (admin only). */
    suspend fun allAnnouncements(): List<Announcement> =
        get(url("announcements/all"), ListSerializer(Announcement.serializer()))

    /** Writes a notice (admin only). */
    suspend fun createAnnouncement(notice: AnnouncementIn): Announcement =
        send("POST", "announcements", body(AnnouncementIn.serializer(), notice), Announcement.serializer())

    /** Ends a notice now (admin only); it stays in the admin's list. */
    suspend fun endAnnouncement(id: Long): Announcement =
        send("DELETE", "announcements/$id", null, Announcement.serializer())

    /**
     * "The app is open": the only thing besides signing in that moves the account's last-active time (the
     * server ignores ordinary requests, which include the background polling). 204; 403 in a view-as session.
     */
    suspend fun markActive(platform: String, version: String) {
        // Which build this is, so an admin can see who still runs an old one (older servers ignore the body).
        send<Unit>("POST", "auth/active", body(ActiveIn.serializer(), ActiveIn(platform, version)), null)
    }

    /** Tell the server the app crashed (any signed-in account; 204, or 429 from a phone in a crash loop). */
    suspend fun reportCrash(report: CrashIn) {
        send<Unit>("POST", "crashes", body(CrashIn.serializer(), report), null)
    }

    /** Admin: each kind of app crash once, newest first. */
    suspend fun crashReports(): List<CrashGroup> =
        get(url("crashes"), ListSerializer(CrashGroup.serializer()))

    /** The admin audit log, newest first (admin only): `action` is an exact action or a family with a trailing dot ("user."). */
    suspend fun auditEvents(page: Int = 1, size: Int = 50, action: String? = null): AuditPage =
        get(
            url("audit/events") {
                addQueryParameter("page", page.toString())
                addQueryParameter("size", size.toString())
                action?.let { addQueryParameter("action", it) }
            },
            AuditPage.serializer(),
        )

    /** Failed sign-ins in the last `hours`, by account and address (admin only). */
    suspend fun failedLogins(hours: Int = 24): List<FailedLogin> =
        get(
            url("audit/failed-logins") { addQueryParameter("hours", hours.toString()) },
            ListSerializer(FailedLogin.serializer()),
        )

    /** The engine cut-off log, newest first (admin only): `action` is "cut", "restore" or null for both. */
    suspend fun engineAudit(page: Int = 1, size: Int = 50, action: String? = null): EngineAuditPage =
        get(
            url("audit/engine") {
                addQueryParameter("page", page.toString())
                addQueryParameter("size", size.toString())
                action?.let { addQueryParameter("action", it) }
            },
            EngineAuditPage.serializer(),
        )

    suspend fun logEntries(name: String, page: Int = 1, size: Int = 50, level: String? = null, query: String? = null): LogPage =
        get(
            url("logs/$name/entries") {
                addQueryParameter("page", page.toString())
                addQueryParameter("size", size.toString())
                level?.let { addQueryParameter("level", it) }
                query?.takeIf { it.isNotBlank() }?.let { addQueryParameter("q", it.trim()) }
            },
            LogPage.serializer(),
        )

    suspend fun logLevel(): LogLevelState = get(url("logs/level"), LogLevelState.serializer())

    suspend fun setLogLevel(level: String): LogLevelState =
        send("PUT", "logs/level", body(LogLevelIn.serializer(), LogLevelIn(level)), LogLevelState.serializer())

    // --- shop -----------------------------------------------------------

    suspend fun products(): List<Product> = get(url("shop/products"), ListSerializer(Product.serializer()))

    suspend fun createProduct(product: ProductIn): Product =
        send("POST", "shop/products", body(ProductIn.serializer(), product), Product.serializer())

    suspend fun updateProduct(id: Long, product: ProductIn): Product =
        send("PATCH", "shop/products/$id", body(ProductIn.serializer(), product), Product.serializer())

    suspend fun orders(): List<Order> = get(url("shop/orders"), ListSerializer(Order.serializer()))

    suspend fun placeOrder(order: OrderCreate): Order =
        send("POST", "shop/orders", body(OrderCreate.serializer(), order), Order.serializer())

    suspend fun cancelOrder(id: Long): Order = send("POST", "shop/orders/$id/cancel", "{}", Order.serializer())

    suspend fun updateOrder(id: Long, update: OrderUpdate): Order =
        send("PATCH", "shop/orders/$id", body(OrderUpdate.serializer(), update), Order.serializer())

    // --- administration -------------------------------------------------

    suspend fun users(): List<User> = get(url("users"), ListSerializer(User.serializer()))

    suspend fun createUser(user: UserCreate): User = send("POST", "users", body(UserCreate.serializer(), user), User.serializer())

    suspend fun updateUser(id: Long, update: UserUpdate): User =
        send("PATCH", "users/$id", body(UserUpdate.serializer(), update), User.serializer())

    suspend fun allowedTrackers(): List<AllowedTracker> = get(url("trackers/allowlist"), ListSerializer(AllowedTracker.serializer()))

    suspend fun allowTracker(deviceId: String): AllowedTracker =
        send("POST", "trackers/allowlist", body(AllowTrackerIn.serializer(), AllowTrackerIn(deviceId.trim())), AllowedTracker.serializer())

    suspend fun removeTracker(deviceId: String) {
        send<Unit>("DELETE", "trackers/allowlist/$deviceId", null, null)
    }

    suspend fun loginAttempts(): List<LoginAttempt> = get(url("trackers/attempts"), ListSerializer(LoginAttempt.serializer()))

    suspend fun dismissAttempt(deviceId: String) {
        send<Unit>("DELETE", "trackers/attempts/$deviceId", null, null)
    }

    suspend fun trackerSettings(): TrackerSettings = get(url("trackers/settings"), TrackerSettings.serializer())

    suspend fun setTrackerSettings(autoApprove: Boolean): TrackerSettings =
        send("PUT", "trackers/settings", body(TrackerSettingsIn.serializer(), TrackerSettingsIn(autoApprove)), TrackerSettings.serializer())

    suspend fun devices(): List<Device> = get(url("devices"), ListSerializer(Device.serializer()))

    /** Admin: `GET /tracker-intervals` -- every tracker's report interval: confirmed, waiting, or failed. */
    suspend fun trackerIntervals(): List<TrackerIntervalRow> =
        get(url("tracker-intervals"), ListSerializer(TrackerIntervalRow.serializer()))

    /** Admin: `POST /tracker-intervals` -- queue one driving interval for several trackers. */
    suspend fun setTrackerIntervals(deviceIds: List<String>, movingS: Int): TrackerIntervalsResult =
        send(
            "POST",
            "tracker-intervals",
            body(TrackerIntervalsIn.serializer(), TrackerIntervalsIn(deviceIds, movingS)),
            TrackerIntervalsResult.serializer(),
        )

    /** Admin: the vehicles that were archived (hidden from the lists and the map), to restore one. */
    suspend fun archivedDevices(): List<Device> =
        get(url("devices") { addQueryParameter("archived", "true") }, ListSerializer(Device.serializer()))

    /** Admin: hide a vehicle from the lists and the map (`archived = true`), or bring it back. */
    suspend fun setDeviceArchived(deviceId: String, archived: Boolean): DeviceArchived =
        send("PUT", "devices/$deviceId/archived", body(DeviceArchivedIn.serializer(), DeviceArchivedIn(archived)), DeviceArchived.serializer())

    /** Where a vehicle stood 10+ minutes over the last `days` (1..30), longest total first (404 on an older server). */
    /** A vehicle's trips and halts in [since, until], adding up to the trip report (404 on an older server). */
    suspend fun dayTimeline(deviceId: String, since: Instant, until: Instant): DayTimeline =
        get(url("devices/$deviceId/timeline") { window(since, until) }, DayTimeline.serializer())

    suspend fun topPlaces(deviceId: String, days: Int): List<TopPlace> =
        get(url("devices/$deviceId/top-places") { addQueryParameter("days", days.toString()) }, ListSerializer(TopPlace.serializer()))

    /** The vehicles in anti-theft mode that this account can see (404 on an older server). */
    suspend fun antiTheftIds(): List<String> =
        get(url("anti-theft"), AntiTheftList.serializer()).deviceIds

    /** Tickets: your own, or everybody's for an admin; `status` is "open" or "closed" (404 on an older server). */
    suspend fun supportTickets(status: String? = null): List<SupportTicket> =
        get(url("support/tickets") { if (status != null) addQueryParameter("status", status) }, ListSerializer(SupportTicket.serializer()))

    suspend fun supportTicket(id: Long): SupportTicketDetail =
        get(url("support/tickets/$id"), SupportTicketDetail.serializer())

    suspend fun openSupportTicket(input: SupportTicketIn): SupportTicketDetail =
        send("POST", "support/tickets", body(SupportTicketIn.serializer(), input), SupportTicketDetail.serializer())

    suspend fun replySupport(id: Long, text: String): SupportMessage =
        send("POST", "support/tickets/$id/messages", body(SupportReplyIn.serializer(), SupportReplyIn(text)), SupportMessage.serializer())

    suspend fun setSupportStatus(id: Long, status: String): SupportTicketDetail =
        send("PATCH", "support/tickets/$id", body(SupportStatusIn.serializer(), SupportStatusIn(status)), SupportTicketDetail.serializer())

    /** The support numbers (404 on an older server: treat as none). */
    suspend fun supportContact(): SupportContact = get(url("support/contact"), SupportContact.serializer())

    /** Admin: replace the support numbers; an empty list removes them. */
    suspend fun setSupportContact(phones: List<String>): SupportContact =
        send("PUT", "support/contact", body(SupportContact.serializer(), SupportContact(phones)), SupportContact.serializer())

    suspend fun supportUnread(): Int = get(url("support/unread"), SupportUnreadOut.serializer()).unread

    /** The account's saved places, plus the ones an admin shared (404 on an older server). */
    suspend fun savedPlaces(): List<SavedPlace> =
        get(url("saved-places"), ListSerializer(SavedPlace.serializer()))

    suspend fun addSavedPlace(input: SavedPlaceIn): SavedPlace =
        send("POST", "saved-places", body(SavedPlaceIn.serializer(), input), SavedPlace.serializer())

    suspend fun updateSavedPlace(id: Long, input: SavedPlaceIn): SavedPlace =
        send("PUT", "saved-places/$id", body(SavedPlaceIn.serializer(), input), SavedPlace.serializer())

    suspend fun deleteSavedPlace(id: Long) {
        send<Unit>("DELETE", "saved-places/$id", null, null)
    }

    /** The account's vehicles whose ignition wire looks wrong (healthy ones are absent); 404 on an older server. */
    suspend fun ignitionProblems(): List<IgnitionHealthOut> =
        get(url("ignition-health"), ListSerializer(IgnitionHealthOut.serializer()))

    /** Admin: every tracker with something to fix (ignition wire, battery, SIM). */
    suspend fun trackersAttention(): List<TrackerAttention> =
        get(url("trackers/attention"), ListSerializer(TrackerAttention.serializer()))

    /** Does this tracker's ignition wire look connected? "ok", "unknown", "stuck_off" or "stuck_on" (404 on an older server). */
    suspend fun ignitionHealth(deviceId: String): String =
        get(url("devices/$deviceId/ignition-health"), IgnitionHealthOut.serializer()).status

    /** Arm or disarm one vehicle: it alerts when it moves with its ignition off. */
    suspend fun setAntiTheft(deviceId: String, enabled: Boolean): AntiTheftOut =
        send("PUT", "devices/$deviceId/anti-theft", body(AntiTheftIn.serializer(), AntiTheftIn(enabled)), AntiTheftOut.serializer())

    /** Every visible vehicle's newest fix, keyed by device id. */
    suspend fun latestAll(): Map<String, Fix> =
        get(url("devices/latest"), MapSerializer(String.serializer(), Fix.serializer()))

    /**
     * Every fix in [since, until], newest first, walking back page by page
     * (the API clamps one request to its own page size) -- each page's
     * oldest fix is the next page's `until`; the one-row overlap that
     * creates is removed by id. A long window (a day)
     * is cut into [slice]-long pieces fetched at the same time, each paged
     * as usual: pages of one window can only be walked one after another
     * (each starts where the last ended), so a busy day used to cost a round
     * trip per thousand fixes in a row. `slice = null` walks it as one.
     */
    suspend fun history(
        deviceId: String,
        since: Instant,
        until: Instant,
        pageSize: Int = 1000,
        maxPages: Int = 50,
        slice: Duration? = HISTORY_SLICE,
        byFixTime: Boolean = false,
    ): List<Fix> {
        val pieces = historyPieces(since, until, slice)
        if (pieces.size == 1) return historyPaged(deviceId, since, until, pageSize, maxPages, byFixTime)
        val all = coroutineScope {
            pieces.map { (from, to) -> async { historyPaged(deviceId, from, to, pageSize, maxPages, byFixTime) } }.awaitAll()
        }
        // The pieces share their boundary instant (both ends are inclusive): once, by id.
        val unique = all.flatten().distinctBy { it.id }
        return if (byFixTime) {
            unique.sortedWith(compareByDescending<Fix> { it.time() }.thenByDescending { it.id })
        } else {
            unique.sortedWith(compareByDescending<Fix> { it.receivedAt }.thenByDescending { it.id })
        }
    }

    /**
     * One window, walked back a page at a time: each page's oldest fix is where the next ends.
     * [byFixTime]: the window and the order are the tracker's GPS time (`by=fix`), so a
     * backlog it uploaded late lands in the day it belongs to; pages then end at the
     * oldest fix's [time], not its arrival.
     */
    private suspend fun historyPaged(
        deviceId: String,
        since: Instant,
        until: Instant,
        pageSize: Int,
        maxPages: Int,
        byFixTime: Boolean = false,
    ): List<Fix> {
        val all = LinkedHashMap<Long, Fix>()
        var upper = until.toApi()
        repeat(maxPages) {
            val page = get(
                url("devices/$deviceId/locations") {
                    addQueryParameter("limit", pageSize.toString())
                    addQueryParameter("since", since.toApi())
                    addQueryParameter("until", upper)
                    if (byFixTime) addQueryParameter("by", "fix")
                },
                ListSerializer(Fix.serializer()),
            )
            page.forEach { all.putIfAbsent(it.id, it) }
            if (page.size < pageSize) return all.values.toList()
            upper = if (byFixTime) page.last().time().toApi() else page.last().receivedAt
        }
        return all.values.toList()
    }

    /**
     * Every new fix for the vehicles this account can see, pushed the moment
     * it lands (`/ws/live`). The token goes in the query: the server takes
     * it there because a browser socket cannot send headers. Ends (normally
     * or with an error) when the socket closes; the caller reconnects.
     */
    fun live(focus: kotlinx.coroutines.flow.StateFlow<String?>? = null): Flow<Fix> = callbackFlow {
        val wsUrl = url("ws/live") { addQueryParameter("token", token().orEmpty()) }
            .toString()
            .replaceFirst("http", "ws")
        val socket = http.newWebSocket(
            Request.Builder().url(wsUrl).build(),
            object : WebSocketListener() {
                override fun onMessage(webSocket: WebSocket, text: String) {
                    runCatching { json.decodeFromString(Fix.serializer(), text) }.onSuccess { trySend(it) }
                }

                // The server closes with 4401 when the token stops working (signed out,
                // password changed, deactivated, expired). OkHttp reports the server's
                // close in onClosing; answer it there rather than waiting for onClosed.
                override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                    webSocket.close(code, null)
                    if (code == 4401) close(ApiException(401, "Session expired")) else close()
                }

                override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                    if (code == 4401) close(ApiException(401, "Session expired")) else close()
                }

                override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                    close(t)
                }
            },
        )
        // Tell the server which vehicle is being watched: it sends that one in real
        // time and the others at most every 30 s. No focus flow = every fix.
        if (focus != null) {
            launch {
                focus.collect { id ->
                    val message = if (id == null) """{"focus":null}""" else """{"focus":${JsonPrimitive(id)}}"""
                    socket.send(message)
                }
            }
        }
        awaitClose { socket.close(1000, null) }
    }

    private fun url(path: String, build: HttpUrl.Builder.() -> Unit = {}): HttpUrl =
        api.resolve(path)!!.newBuilder().apply(build).build()

    private suspend fun <T> get(url: HttpUrl, serializer: KSerializer<T>): T =
        call(Request.Builder().url(url).get(), serializer)

    private suspend fun <T> post(path: String, body: String, serializer: KSerializer<T>?): T =
        call(Request.Builder().url(url(path)).post(body.toRequestBody(JSON)), serializer)

    private suspend fun <T> send(method: String, path: String, body: String?, serializer: KSerializer<T>?): T =
        call(Request.Builder().url(url(path)).method(method, body?.toRequestBody(JSON)), serializer)

    private fun <T> body(serializer: KSerializer<T>, value: T): String = json.encodeToString(serializer, value)

    private fun HttpUrl.Builder.window(since: Instant, until: Instant) {
        addQueryParameter("since", since.toApi())
        addQueryParameter("until", until.toApi())
    }

    @Suppress("UNCHECKED_CAST")
    private suspend fun <T> call(builder: Request.Builder, serializer: KSerializer<T>?): T = withContext(Dispatchers.IO) {
        // A request that names its own token (logout) keeps it.
        if (builder.build().header("Authorization") == null) token()?.let { builder.header("Authorization", "Bearer $it") }
        http.newCall(builder.build()).execute().use { response ->
            val text = response.body?.string().orEmpty()
            if (!response.isSuccessful) throw ApiException(response.code, errorMessage(response.code, text))
            if (serializer == null || text.isBlank()) Unit as T else json.decodeFromString(serializer, text)
        }
    }

    private fun errorMessage(status: Int, text: String): String {
        val detail = runCatching { json.decodeFromString(ErrorBody.serializer(), text).detail }.getOrNull()
        val fromApi = apiErrorDetail(detail)
        return when {
            !fromApi.isNullOrBlank() -> fromApi
            status == 401 -> "Wrong username or password, or your session has ended."
            status >= 500 -> "The server had a problem. Try again in a moment."
            else -> "Request failed ($status)."
        }
    }

    companion object {
        private val JSON = "application/json".toMediaType()

        /**
         * How long a piece of a history window is, when a window is fetched in
         * pieces: about a page of fixes for a tracker reporting every 10 s.
         */
        val HISTORY_SLICE: Duration = Duration.ofHours(2)

        /** A window no longer than this is not worth splitting. */
        private val HISTORY_SPLIT_OVER: Duration = Duration.ofHours(3)

        /** The pieces of [since, until]: the window itself when it is short (or `slice` is null). */
        internal fun historyPieces(since: Instant, until: Instant, slice: Duration?): List<Pair<Instant, Instant>> {
            if (slice == null || Duration.between(since, until) <= HISTORY_SPLIT_OVER) return listOf(since to until)
            val pieces = mutableListOf<Pair<Instant, Instant>>()
            var from = since
            while (from.isBefore(until)) {
                val to = minOf(from.plus(slice), until)
                pieces += from to to
                from = to
            }
            return pieces
        }

        fun defaultHttp(): OkHttpClient = OkHttpClient.Builder()
            // A day's history is fetched in pieces at once; OkHttp's default
            // is 5 at a time to one host.
            .dispatcher(okhttp3.Dispatcher().apply { maxRequestsPerHost = 8 })
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            // Keeps the live socket from being dropped silently by NAT.
            .pingInterval(25, TimeUnit.SECONDS)
            .addInterceptor(RetryGetOnce)
            .build()
    }
}

/**
 * Asks a GET once more, a second later, when the connection itself failed (a dropped
 * packet on a weak signal), so a refresh doesn't show an error for one lost request.
 * Never a write, which could repeat a change, and never the live socket's handshake.
 */
internal object RetryGetOnce : okhttp3.Interceptor {
    override fun intercept(chain: okhttp3.Interceptor.Chain): Response {
        val request = chain.request()
        if (request.method != "GET" || request.header("Upgrade") != null) return chain.proceed(request)
        return try {
            chain.proceed(request)
        } catch (e: IOException) {
            if (chain.call().isCanceled()) throw e
            try { Thread.sleep(1_000) } catch (_: InterruptedException) { throw e }
            chain.proceed(request)
        }
    }
}

/** What the API accepts as a tracker's authorised number. */
val TRACKER_CENTER = Regex("^\\+?\\d{5,20}$")
