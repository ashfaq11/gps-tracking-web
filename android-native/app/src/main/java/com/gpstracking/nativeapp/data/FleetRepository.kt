package com.gpstracking.nativeapp.data

import com.gpstracking.core.IST
import com.gpstracking.core.ALERT_GAP_MS
import com.gpstracking.core.alertPollMs
import com.gpstracking.core.AlertFeed
import com.gpstracking.core.ApiClient
import com.gpstracking.core.ApiException
import com.gpstracking.core.Device
import com.gpstracking.core.VehicleEvent
import com.gpstracking.core.toEvent
import com.gpstracking.core.Fix
import com.gpstracking.core.SeenPosition
import com.gpstracking.core.isLivePosition
import com.gpstracking.core.placeFix
import com.gpstracking.core.placeServerFix
import com.gpstracking.core.rememberPosition
import com.gpstracking.core.TripReport
import com.gpstracking.core.byFixTime
import com.gpstracking.nativeapp.ui.offlineMessage
import com.gpstracking.core.time
import com.gpstracking.core.Stop
import com.gpstracking.core.cleanRoute
import com.gpstracking.core.dayWindow
import com.gpstracking.core.findStops
import com.gpstracking.core.todayIst
import com.gpstracking.core.parseTime
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.time.Duration
import java.time.Instant
import java.time.LocalDate

/** Days of history kept in memory (vehicle and day each). */
private const val DAY_CACHE_ENTRIES = 6

/** How many vehicles' today-history is prefetched at a time. */
private const val PREFETCH_VEHICLES = 3

/** Cached fixes this recent are read again on a reopen (a slow repeat is judged up to 10 minutes later). */
private val RECHECK_RECENT: Duration = Duration.ofMinutes(15)

/** A past day read this long after it ended needs no new request on the next open. */
private val PAST_DAY_SETTLED: Duration = Duration.ofHours(1)

/** Today's trip report is asked for again after this long (it grows while vehicles drive). */
private val LAST24H_TTL: Duration = Duration.ofSeconds(50)

/** With the live socket up, the vehicle screens still re-read the fleet this often (see staleOnTick). */
private val LIVE_RECHECK: Duration = Duration.ofMinutes(3)

/** The unread count is re-read after every look that found an alert, and otherwise at most this often. */
private const val UNREAD_EVERY_MS = 5 * 60_000L

/** True when this report covers [day] (IST): it starts at that day's midnight. */
fun TripReport.isFor(day: LocalDate): Boolean = parseTime(since) == day.atStartOfDay(IST).toInstant()

/**
 * The fleet every screen shows: the vehicles this account can see and each
 * one's newest position, from `/devices` + `/devices/latest`, kept current
 * by the live socket while the app is open.
 */
/** How often batched live fixes are applied (see FleetRepository.queueLiveFix). */
private const val LIVE_BATCH_MS = 300L

class FleetRepository(
    private val api: ApiClient,
    private val session: Session,
    private val scope: CoroutineScope,
    private val cache: FleetCache? = null,
    /** Opened history days kept on the phone (Room), for a quick and offline History. */
    private val days: DayStore? = null,
    /** 3 while the battery saver is on, else 1: the one multiplier on every refresh delay. */
    private val slowFactor: () -> Int = { 1 },
) {
    private val devicesState = MutableStateFlow<List<Device>>(emptyList())
    /** Each vehicle's real positions of the last 30 minutes, to spot a stale repeat. */
    private val seenPositions = java.util.concurrent.ConcurrentHashMap<String, List<SeenPosition>>()
    private val latestState = MutableStateFlow<Map<String, Fix>>(emptyMap())
    private val loadingState = MutableStateFlow(false)
    private val errorState = MutableStateFlow<String?>(null)
    private val loadedAtState = MutableStateFlow<Instant?>(null)
    private val unreachableState = MutableStateFlow(false)
    private val liveState = MutableStateFlow(false)
    private val last24hState = MutableStateFlow<TripReport?>(null)
    private var last24hAt: Instant? = null
    private var last24hJob: Deferred<Unit>? = null

    init {
        // Open on the last saved list (if it is this account's) while the real one loads: read off
        // the main thread, so the app's start doesn't wait on the disk. Until it arrives the screens
        // show their first-load spinner, and anything the server answered first is kept.
        val userId = session.user.value?.id
        if (session.token != null && cache != null) scope.launch(kotlinx.coroutines.Dispatchers.IO) {
            val saved = cache.load(userId) ?: return@launch
            devicesState.compareAndSet(emptyList(), saved.devices)
            latestState.update { it.ifEmpty { saved.latest } }
            loadedAtState.compareAndSet(null, Instant.ofEpochMilli(saved.savedAtMillis))
            // Today's figures as last saved, if they are today's: shown at once while fresh ones load.
            last24hState.compareAndSet(null, saved.report?.takeIf { it.isFor(todayIst()) })
        }
    }

    val devices: StateFlow<List<Device>> = devicesState.asStateFlow()
    val latest: StateFlow<Map<String, Fix>> = latestState.asStateFlow()
    val loading: StateFlow<Boolean> = loadingState.asStateFlow()
    val error: StateFlow<String?> = errorState.asStateFlow()
    val loadedAt: StateFlow<Instant?> = loadedAtState.asStateFlow()

    /** True when the last refresh never reached the server (no network, server down); false once one does. */
    val unreachable: StateFlow<Boolean> = unreachableState.asStateFlow()

    /** True while the live socket is connected. */
    val live: StateFlow<Boolean> = liveState.asStateFlow()

    /**
     * The server's trip report for today (since midnight IST) -- distance and top
     * speed per vehicle, by the same rules as the Reports page. One request
     * covers the whole fleet, so the dashboard, the vehicle list and the
     * live map's card all read it from here instead of each asking.
     */
    val last24h: StateFlow<TripReport?> = last24hState.asStateFlow()

    /** [last24h] only while it is today's (IST): after midnight yesterday's figures are not today's. */
    fun todayReport(): TripReport? = last24hState.value?.takeIf { it.isFor(todayIst()) }

    /** A status the Vehicles list is filtered to (set by tapping a status on the Dashboard); null = all. */
    val statusFilter = MutableStateFlow<com.gpstracking.core.DeviceStatus?>(null)

    private var liveJob: Job? = null
    private var alertJob: Job? = null

    /** Poked by every live fix: an alert can only follow a new position. */
    private val alertNudge = Channel<Unit>(Channel.CONFLATED)

    private val eventsFlow = MutableSharedFlow<VehicleEvent>(extraBufferCapacity = 16)

    /** New alerts from the server's history noticed while the app is open, for an in-app banner. */
    val events: SharedFlow<VehicleEvent> = eventsFlow.asSharedFlow()

    private val unreadState = MutableStateFlow(0)

    /** Alerts this account has not read -- the server's count, so reading on the web clears it here. */
    val unreadAlerts: StateFlow<Int> = unreadState.asStateFlow()

    suspend fun refreshUnread() {
        try {
            // A read mark made while offline goes first; the count then reflects it.
            session.pendingSeenId?.let { pending ->
                api.markAlertsSeen(pending)
                session.pendingSeenId = null
            }
            unreadState.value = api.alertsUnread().unread
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            // Offline: the count stays as it was.
        }
    }

    /** Everything up to alert `id` counts as read, on every device. */
    suspend fun markAlertsSeen(id: Long) {
        try {
            unreadState.value = api.markAlertsSeen(id).unread
            session.pendingSeenId = null
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            // Offline: clear the badge here now, and send the mark when back online.
            session.pendingSeenId = maxOf(session.pendingSeenId ?: 0L, id)
            unreadState.value = 0
        }
    }

    /**
     * The vehicle being watched (open on the map or its own page), or null. The server
     * sends it in real time and every other vehicle at most every 30 s, which is
     * all a list or an overview needs -- most of the live traffic is saved.
     */
    private val focusState = MutableStateFlow<String?>(null)

    fun setFocus(deviceId: String?) {
        focusState.value = deviceId
    }

    /**
     * How long the vehicle lists wait before refreshing again: half a minute
     * while something is moving, three minutes when everything is parked --
     * positions arrive in between over the live socket either way.
     */
    fun refreshDelayMs(): Long {
        val now = java.time.Instant.now()
        val moving = latestState.value.values.any { fix ->
            (fix.speedKmh ?: 0) > 0 &&
                parseTime(fix.receivedAt)?.let { java.time.Duration.between(it, now).toMinutes() < 5 } == true
        }
        return (if (moving) 30_000L else 180_000L) * slowFactor().coerceAtLeast(1)
    }

    /**
     * The vehicle screens' one rule for their own timed refresh (Dashboard, Vehicles, the live map):
     * on opening, only when the last load is half a minute old; after that, only when the live socket
     * is down or the last load is over three minutes old -- the socket already brings every position.
     */
    fun staleOnOpen(): Boolean =
        loadedAtState.value?.let { Duration.between(it, Instant.now()).seconds >= 30 } ?: true

    fun staleOnTick(): Boolean =
        !liveState.value || (loadedAtState.value?.let { Duration.between(it, Instant.now()) > LIVE_RECHECK } ?: true)

    /** Opening a vehicle screen and its timer after that, while the app is in front (see [staleOnTick]). */
    suspend fun keepFresh(onFirstLoad: () -> Unit = {}) {
        if (staleOnOpen()) refresh()
        onFirstLoad()
        while (true) {
            delay(refreshDelayMs())
            if (staleOnTick()) refresh()
        }
    }

    private val liveFixesFlow = MutableSharedFlow<Fix>(extraBufferCapacity = 64)

    /** Every fix as the live socket delivers it -- the vehicle page keeps today's route current with it. */
    val liveFixes: SharedFlow<Fix> = liveFixesFlow.asSharedFlow()

    private val livePositionsFlow = MutableSharedFlow<Fix>(extraBufferCapacity = 64)

    /**
     * The live fixes that are real positions, late (buffered) ones included: no-lock fixes and a
     * tracker's stale repeats of a spot it has left (core/LivePosition.kt) are left out. The live
     * map's trails and today's History route join these; a raw repeat pulled their line back to the old halt.
     */
    val livePositions: SharedFlow<Fix> = livePositionsFlow.asSharedFlow()

    /**
     * Where to draw a vehicle: its newest fix, unless that fix has no GPS
     * lock (or reads 0,0) and a locked one is already known -- a tracker
     * without lock reports a stale or tower-based position that can be far
     * from the vehicle, and would drag the icon away from where it really is.
     * The newer fix's speed and time still count; only its position is
     * ignored. An older fix (a buffered one arriving late) never moves it back.
     */
    private fun placed(known: Fix?, fix: Fix): Fix {
        if (known != null && fix.time().isBefore(known.time())) return known
        // No lock or a stale repeat of the halt spot: keep the position shown (core/LivePosition.kt).
        val seen = seenPositions[fix.deviceId].orEmpty()
        seenPositions[fix.deviceId] = rememberPosition(seen, fix)
        return placeFix(known, fix, seen)
    }

    /** The vehicle type the owner picked for the map (car if none). */
    fun iconFor(deviceId: String): String =
        devicesState.value.firstOrNull { it.deviceId == deviceId }?.icon ?: "car"

    fun labelFor(deviceId: String): String =
        devicesState.value.firstOrNull { it.deviceId == deviceId }?.label ?: deviceId

    /** [force]: Refresh was asked for, so today's figures are re-read even when under a minute old. */
    suspend fun refresh(force: Boolean = false) {
        if (session.token == null) return
        // If a screen already started a refresh, wait for it rather than
        // returning early: pull-to-refresh must keep its spinner visible
        // until the in-flight request actually completes.
        if (loadingState.value) {
            loadingState.first { !it }
            return
        }
        loadingState.value = true
        try {
            val devices = api.devices()
            val latest = api.latestAll()
            devicesState.value = devices.sortedByDescending { it.lastSeen ?: "" }
            // The server's answer stands as each vehicle's position: it picks the latest from the
            // full history, skipping no-lock fixes and stale repeats of the halt spot. Keeping a
            // shown fix just because its time is newer let a stale repeat that came over the socket
            // (fresh time, old halt coordinates) pin the vehicle to its previous halt until it
            // moved again -- for a parked vehicle, indefinitely.
            // One exception, judged by what this phone saw: a repeat of a spot the vehicle has left
            // (parked at a new halt, the tracker resending the previous one) keeps the shown position.
            val shown = latestState.value
            val placed = latest.mapValues { (id, fix) ->
                val seen = seenPositions[id].orEmpty()
                seenPositions[id] = rememberPosition(seen, fix)
                placeServerFix(shown[id], fix, seen)
            }
            latestState.value = placed
            loadedAtState.value = Instant.now()
            errorState.value = null
            unreachableState.value = false
            saveSnapshot()
            refreshLast24h(force)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handle(e)
        } finally {
            loadingState.value = false
        }
    }

    /** Keeps the list and positions on the phone for the next start (off the main thread). */
    private fun saveSnapshot() {
        val cache = cache ?: return
        val userId = session.user.value?.id ?: return
        val snapshot = FleetCache.Snapshot(userId, System.currentTimeMillis(), devicesState.value, latestState.value, todayReport())
        scope.launch(kotlinx.coroutines.Dispatchers.IO) { cache.save(snapshot) }
    }

    /**
     * Re-reads [last24h], at most once in [LAST24H_TTL] however many screens ask, and right away
     * after midnight (IST). The request runs in the repository's own scope and is shared: a screen
     * that asked and then went away (a tap on another vehicle, a tab change) used to cancel it
     * mid-flight with the once-a-minute mark already set, so every ask for the next minute was
     * skipped and the card showed dashes until the next tap. A failure keeps the previous figures
     * (if they are today's) and the next ask tries again.
     */
    suspend fun refreshLast24h(force: Boolean = false) {
        // The trip report can be switched off for an account; the API would answer 403.
        if (session.user.value?.hasFeature("reports") == false) return
        last24hJob?.takeIf { it.isActive }?.let { it.await(); return }
        val now = Instant.now()
        val current = last24hState.value
        if (current != null && !current.isFor(todayIst(now))) last24hState.value = null
        val fresh = last24hAt?.let { Duration.between(it, now) < LAST24H_TTL } == true
        if (fresh && !force && last24hState.value != null) return
        last24hAt = now
        val job = scope.async {
            try {
                // Today since midnight IST, not a rolling 24 hours.
                val report = api.tripReport(todayIst(now).atStartOfDay(IST).toInstant(), now)
                last24hState.value = report
                saveSnapshot()
            } catch (e: CancellationException) {
                last24hAt = null
                throw e
            } catch (e: Exception) {
                last24hAt = null
            }
        }
        last24hJob = job
        job.await()
    }

    /**
     * The last few days opened, by vehicle and day. Reopening History used to
     * download the whole day again every time; now only what arrived since the
     * newest cached fix is asked for (received_at only moves forward, so the
     * delta is exact) and merged in. Short: a few thousand fixes per entry.
     */
    private val dayCache = object : LinkedHashMap<String, List<Fix>>(8, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, List<Fix>>?) = size > DAY_CACHE_ENTRIES
    }

    /** When each cached day was last read from the server (or saved on the phone). */
    private val dayFetchedAt = java.util.concurrent.ConcurrentHashMap<String, Instant>()

    /** A vehicle's day if it is already in memory (no download): for small previews like a sparkline. */
    fun cachedDay(deviceId: String, day: LocalDate): List<Fix>? = synchronized(dayCache) { dayCache["$deviceId|$day"] }

    private val dayFromPhoneState = MutableStateFlow<Instant?>(null)

    /**
     * Set when the last day History opened came from the phone's saved copy because the
     * server could not be reached: when that copy was saved. Null after a normal load.
     */
    val dayFromPhone: StateFlow<Instant?> = dayFromPhoneState.asStateFlow()

    init {
        // Days older than the offline window go once per start.
        days?.let { store -> scope.launch(Dispatchers.IO) { store.prune() } }
    }

    /** One IST day of a vehicle's positions, oldest first. */
    suspend fun day(deviceId: String, day: LocalDate): List<Fix> {
        val window = dayWindow(day)
        val key = "$deviceId|$day"
        val userId = session.user.value?.id
        // Not in memory: the copy saved on the phone (if any) is the starting point, so only
        // what arrived since it was saved is downloaded.
        var stored: Pair<Long, List<Fix>>? = null
        if (dayCache[key] == null && userId != null && days != null) {
            stored = withContext(Dispatchers.IO) { days.load(userId, deviceId, day) }
            stored?.let {
                dayCache[key] = it.second
                dayFetchedAt[key] = Instant.ofEpochMilli(it.first)
            }
        }
        val cached = dayCache[key]
        // A past day read well after it ended is settled: it is drawn from the copy, no request.
        val fetchedAt = dayFetchedAt[key]
        if (cached != null && day.isBefore(todayIst()) && fetchedAt != null &&
            !fetchedAt.isBefore(day.plusDays(1).atStartOfDay(IST).toInstant().plus(PAST_DAY_SETTLED))
        ) {
            dayFromPhoneState.value = null
            return cached
        }
        return try {
            val askedAt = Instant.now()
            val sorted = withContext(Dispatchers.Default) {
                val newest = cached?.maxOfOrNull { parseTime(it.receivedAt)?.toEpochMilli() ?: 0L } ?: 0L
                // Reopened: what arrived since the newest cached fix, by arrival -- from a little
                // before it, and those recent fixes replaced by the server's answer: a slow repeat
                // of a halt spot is only judged stale once the next position arrives (up to 10
                // minutes later), so a copy taken before then kept the old halt in today's route.
                val from = Instant.ofEpochMilli(newest).minus(RECHECK_RECENT)
                val fresh = when {
                    // First open: the day by GPS time, so fixes the tracker buffered and
                    // uploaded late (even after midnight) are in the day they belong to.
                    newest == 0L -> api.history(deviceId, window.since, window.until, byFixTime = true)
                    Instant.ofEpochMilli(newest).isBefore(window.until) -> api.history(deviceId, from, window.until)
                    // A late upload already reached past the day's end: nothing newer to ask for.
                    else -> null
                }
                val kept = if (fresh == null || newest == 0L) cached.orEmpty()
                    else cached.orEmpty().filter { (parseTime(it.receivedAt) ?: Instant.EPOCH).isBefore(from) }
                // Thousands of fixes on a busy day: merge and sort off the main thread.
                (kept + fresh.orEmpty()).distinctBy { it.id }.byFixTime()
            }
            dayCache[key] = sorted
            dayFetchedAt[key] = askedAt
            dayFromPhoneState.value = null
            if (userId != null && days != null && fresh(cached, sorted)) {
                scope.launch(Dispatchers.IO) { days.save(userId, deviceId, day, sorted) }
            }
            sorted
        } catch (e: ApiException) {
            if (e.isUnauthorized) session.clear()
            throw e
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            // No network (or the server is down): show what the phone has, if anything.
            if (cached.isNullOrEmpty()) throw e
            dayFromPhoneState.value = stored?.let { Instant.ofEpochMilli(it.first) } ?: Instant.now()
            cached
        }
    }

    /** True when `sorted` holds anything `before` did not (worth saving again). */
    private fun fresh(before: List<Fix>?, sorted: List<Fix>) =
        before == null || before.size != sorted.size || before.lastOrNull()?.id != sorted.lastOrNull()?.id ||
            before.sumOf { it.id } != sorted.sumOf { it.id }

    /** A day ready to draw: its fixes, the cleaned route and the stops found in it. */
    class DayView(val fixes: List<Fix>, val route: List<Fix>, val stops: List<Stop>)

    private val viewCache = object : LinkedHashMap<String, Triple<Int, Long, DayView>>(8, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Triple<Int, Long, DayView>>?) =
            size > DAY_CACHE_ENTRIES
    }

    /**
     * [day] plus the work History does with it -- cleaning the route and finding
     * the stops -- kept while the day's fixes are unchanged, so a day that was
     * prefetched (or opened before) is only drawn, not computed, when opened.
     */
    suspend fun dayView(deviceId: String, day: LocalDate): DayView {
        val fixes = day(deviceId, day)
        val key = "$deviceId|$day"
        // Not only the newest: a reopen can replace recent fixes (a stale repeat dropped) too.
        val last = fixes.sumOf { it.id } * 31 + (fixes.lastOrNull()?.id ?: 0L)
        viewCache[key]?.let { (count, lastId, view) -> if (count == fixes.size && lastId == last) return view }
        val view = withContext(Dispatchers.Default) {
            val window = dayWindow(day)
            DayView(fixes, cleanRoute(fixes), findStops(fixes, since = window.since, until = window.until))
        }
        viewCache[key] = Triple(fixes.size, last, view)
        return view
    }

    private var prefetchJob: Job? = null

    /**
     * Loads *today's* history for the first few of `deviceIds` in the background, so
     * History opens with it already there. Today only (yesterday and older are opened
     * rarely), a few vehicles, one after another -- a little data for a quicker screen.
     * A call while one is still running is ignored.
     */
    fun prefetchToday(deviceIds: List<String>) {
        if (session.token == null || prefetchJob?.isActive == true) return
        val today = todayIst()
        prefetchJob = scope.launch {
            for (id in deviceIds.take(PREFETCH_VEHICLES)) {
                try {
                    dayView(id, today)
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    // Only a head start: the screen itself reports a real failure.
                }
            }
        }
    }

    /** The one vehicle the user just picked, ahead of its History. */
    fun prefetchTodayOf(deviceId: String) {
        if (session.token == null) return
        scope.launch { runCatching { dayView(deviceId, todayIst()) } }
    }

    /** Live fixes waiting to be applied, newest per vehicle (see [queueLiveFix]). */
    private val pendingFixes = java.util.concurrent.ConcurrentHashMap<String, Fix>()
    private var liveFlush: Job? = null

    /**
     * Live fixes are applied in batches, every [LIVE_BATCH_MS]: each one used to
     * copy the whole fleet's map and device list (and redraw every screen
     * reading them), many times a second on a big fleet. Within a batch only
     * a vehicle's newest fix counts.
     */
    private fun queueLiveFix(fix: Fix) {
        pendingFixes[fix.deviceId] = fix
        if (liveFlush?.isActive == true) return
        liveFlush = scope.launch {
            delay(LIVE_BATCH_MS)
            val batch = pendingFixes.keys.toList().mapNotNull { pendingFixes.remove(it) }
            if (batch.isEmpty()) return@launch
            latestState.update { latest ->
                latest + batch.associate { f -> f.deviceId to placed(latest[f.deviceId], f) }
            }
            val seen = batch.associate { it.deviceId to it.receivedAt }
            devicesState.update { list ->
                list.map { d -> seen[d.deviceId]?.let { d.copy(lastSeen = it) } ?: d }
            }
        }
    }

    fun startLive() {
        if (liveJob?.isActive == true || session.token == null) return
        alertJob?.cancel()
        alertJob = scope.launch { watchAlerts() }
        liveJob = scope.launch {
            var backoff = 2_000L
            while (isActive && session.token != null) {
                try {
                    api.live(focusState).collect { fix ->
                        liveState.value = true
                        backoff = 2_000L
                        liveFixesFlow.tryEmit(fix)
                        if (fix.isLivePosition(seenPositions[fix.deviceId].orEmpty())) livePositionsFlow.tryEmit(fix)
                        alertNudge.trySend(Unit)
                        queueLiveFix(fix)
                    }
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    if (e is ApiException && e.isUnauthorized) {
                        session.clear()
                        break
                    }
                } finally {
                    liveState.value = false
                }
                delay(backoff)
                backoff = (backoff * 2).coerceAtMost(60_000L)
            }
        }
    }

    fun stopLive() {
        liveJob?.cancel()
        liveJob = null
        alertJob?.cancel()
        alertJob = null
    }

    /**
     * A network that reaches the internet took over while the app is in front (NetworkMonitor.back).
     * The live socket on the old network is dead, and the reconnect loop may be waiting out a backoff
     * of up to a minute: start it again now, and reload the list if it is old or the last load failed
     * (the screens' own timers would wait up to three minutes).
     */
    fun onNetworkBack() {
        if (session.token == null) return
        stopLive()
        startLive()
        if (errorState.value != null || unreachableState.value || staleOnOpen()) scope.launch { refresh() }
    }

    /**
     * New alerts while the app is open, for the banner and the unread
     * count: the alert service's looks (AlertFeed) at the server's history,
     * starting afresh each time the app comes to the front -- what happened
     * while it was away is the service's to announce, and is in the history.
     */
    private suspend fun watchAlerts() {
        val feed = AlertFeed { after, limit -> api.alerts(afterId = after, size = limit).entries }
        var quiet = 0
        var unreadAt = 0L
        while (true) {
            var found = false
            try {
                val fresh = feed.check().mapNotNull { it.toEvent() }
                found = fresh.isNotEmpty()
                fresh.forEach(eventsFlow::tryEmit)
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                // Offline: the next look tells.
            }
            // A look that found nothing leaves the count as it was, unless it was read elsewhere:
            // re-read it then only every few minutes (and at once with a read mark still to send).
            val now = System.currentTimeMillis()
            if (found || session.pendingSeenId != null || now - unreadAt >= UNREAD_EVERY_MS) {
                unreadAt = now
                refreshUnread()
            }
            delay(ALERT_GAP_MS)
            val nudged = withTimeoutOrNull(alertPollMs(quiet)) { alertNudge.receive() } != null
            quiet = if (nudged || found) 0 else quiet + 1
        }
    }

    /** The alerts list's first page as last loaded for this account, for when the server cannot be reached. */
    fun cachedAlerts(): FleetCache.AlertsSnapshot? = cache?.loadAlerts(session.user.value?.id)

    fun cacheAlerts(entries: List<com.gpstracking.core.ServerAlert>, total: Int) {
        val cache = cache ?: return
        val userId = session.user.value?.id ?: return
        val snapshot = FleetCache.AlertsSnapshot(userId, System.currentTimeMillis(), total, entries)
        scope.launch(kotlinx.coroutines.Dispatchers.IO) { cache.saveAlerts(snapshot) }
    }

    /** Forget everything -- on sign-out, so the next account starts empty. */
    fun clear() {
        stopLive()
        unreadState.value = 0
        devicesState.value = emptyList()
        latestState.value = emptyMap()
        seenPositions.clear()
        loadedAtState.value = null
        errorState.value = null
        unreachableState.value = false
        last24hJob?.cancel()
        last24hJob = null
        last24hState.value = null
        last24hAt = null
        dayCache.clear()
        viewCache.clear()
        dayFromPhoneState.value = null
        cache?.delete()
        days?.let { store -> scope.launch(Dispatchers.IO) { store.clear() } }
    }

    private fun handle(e: Exception) {
        if (e is ApiException && e.isUnauthorized) {
            session.clear()
            clear()
            return
        }
        unreachableState.value = e !is ApiException
        errorState.value = when (e) {
            is ApiException -> e.message
            else -> offlineMessage()
        }
    }
}
