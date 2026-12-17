package com.gpstracking.nativeapp.ui.vm

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.gpstracking.core.ApiException
import com.gpstracking.core.DeviceDriving
import com.gpstracking.core.DeviceReport
import com.gpstracking.core.Fix
import com.gpstracking.core.Stop
import com.gpstracking.core.byFixTime
import com.gpstracking.core.cleanRoute
import com.gpstracking.core.dayWindow
import com.gpstracking.core.drawingRoute
import com.gpstracking.core.findStops
import com.gpstracking.core.gapIndices
import com.gpstracking.core.gapKey
import com.gpstracking.core.gapQuery
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.ui.dayReports
import com.gpstracking.nativeapp.ui.offlineMessage
import com.gpstracking.nativeapp.ui.quietly
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.time.LocalDate
import javax.inject.Inject

/** What the vehicle page loads for one vehicle and day; the screen only renders it. */
data class VehicleState(
    val fixes: List<Fix>? = null,
    val route: List<Fix> = emptyList(),
    val dayStops: List<Stop> = emptyList(),
    val error: String? = null,
    /** The likely road across each gap in the drawn route, by gapKey. */
    val roadPaths: Map<String, List<List<Double>>> = emptyMap(),
    /** The server's figures for the day (the Reports page's rules). */
    val tripFigures: DeviceReport? = null,
    val drivingFigures: DeviceDriving? = null,
)

@HiltViewModel
class VehicleViewModel @Inject constructor(private val app: App) : ViewModel() {
    private val _state = MutableStateFlow(VehicleState())
    val state: StateFlow<VehicleState> = _state.asStateFlow()

    /** Mirrors the replay's `playing`: live fixes are held back while a replay plays. */
    @Volatile
    private var replayPlaying = false
    private val noRoad = HashSet<String>()
    /** Today's live feed must outlive the initial load, but stop when this vehicle screen leaves. */
    private var livePositionsJob: Job? = null

    /** Bumped when a day is (re)loaded, so a road-path answer for the old day is dropped. */
    private var generation = 0

    val user get() = app.session.user
    val devices get() = app.fleet.devices
    val latest get() = app.fleet.latest
    val speedLimitKmh get() = app.alerts.speedLimitKmh

    fun labelFor(deviceId: String): String = app.fleet.labelFor(deviceId)

    fun setReplayPlaying(playing: Boolean) {
        replayPlaying = playing
    }

    /** This vehicle in real time; the others come at most every 30 s. */
    fun setFocus(deviceId: String?) {
        app.fleet.setFocus(deviceId)
        if (deviceId == null) {
            livePositionsJob?.cancel()
            livePositionsJob = null
        }
    }

    /** Full screen hides the system bars. */
    fun setImmersive(on: Boolean) {
        app.immersive.value = on
    }

    /** The page left the screen: the next one starts empty. */
    fun reset() {
        livePositionsJob?.cancel()
        livePositionsJob = null
        _state.value = VehicleState()
        noRoad.clear()
        generation++
    }

    /**
     * The day's fixes, cleaned route and stops; for today it then keeps following the vehicle.
     * Runs in the caller's coroutine, so a new day replaces the load in flight.
     */
    suspend fun loadDay(deviceId: String, date: LocalDate, today: LocalDate) {
        livePositionsJob?.cancel()
        livePositionsJob = null
        _state.update { it.copy(fixes = null, route = emptyList(), dayStops = emptyList(), error = null, roadPaths = emptyMap()) }
        noRoad.clear()
        val loadGeneration = ++generation
        try {
            // The fixes, the cleaned route and the stops, off the main thread (a busy
            // tracker sends thousands of fixes a day) -- and already computed when
            // the day was prefetched or opened before.
            // A slow or stalled history request must never leave the map's loading
            // indicator running forever. The API has per-request timeouts, but a day
            // can involve many paged requests; bound the complete day load as well.
            val view = withTimeoutOrNull(DAY_VIEW_LOAD_TIMEOUT_MS) {
                app.fleet.dayView(deviceId, date)
            }
            if (generation != loadGeneration) return
            if (view == null) {
                _state.update {
                    it.copy(
                        fixes = emptyList(),
                        route = emptyList(),
                        dayStops = emptyList(),
                        error = "History is taking too long to load. Check your connection and retry.",
                    )
                }
                return
            }
            _state.update { it.copy(route = view.route, dayStops = view.stops, fixes = view.fixes) }

            // The initial history is now loaded. Follow today's live positions in a
            // separate ViewModel job so this function returns and the replay loader
            // can disappear instead of waiting forever for the socket flow to finish.
            // The screen cancels this job through setFocus(null) when it is left.
            if (date == today) {
                livePositionsJob = viewModelScope.launch {
                    var pending = emptyList<Fix>()
                    // Real positions only: a raw stale repeat of the halt spot pulled the line back there.
                    app.fleet.livePositions.collect { fix ->
                        if (generation != loadGeneration || fix.deviceId != deviceId) return@collect
                        pending = pending + fix
                        if (replayPlaying) return@collect
                        val current = _state.value.fixes.orEmpty()
                        val merged = (current + pending).distinctBy { it.id }
                        pending = emptyList()
                        val (c2, s2) = withContext(Dispatchers.Default) {
                            val ordered = merged.byFixTime()
                            val w = dayWindow(date)
                            cleanRoute(ordered) to findStops(ordered, since = w.since, until = w.until)
                        }
                        if (generation != loadGeneration) return@collect
                        _state.update { it.copy(route = c2, dayStops = s2, fixes = merged.byFixTime()) }
                    }
                }
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: ApiException) {
            if (generation == loadGeneration) _state.update { it.copy(error = e.message) }
        } catch (e: Exception) {
            if (generation == loadGeneration) _state.update { it.copy(error = offlineMessage()) }
        }
    }

    /**
     * The likely road across each gap in the drawn route (signal lost, or the tracker repeating an
     * old spot while it drives), from GET /road-paths. Kept for the day, so the live route's updates
     * only ask about new gaps.
     */
    suspend fun loadRoadPaths(route: List<Fix>) {
        val started = generation
        val drawn = drawingRoute(route)
        val gaps = gapIndices(drawn).map { drawn[it - 1] to drawn[it] }
        repeat(ROAD_PATH_TRIES) {
            val roadPaths = _state.value.roadPaths
            val wanted = gaps.filter { (a, b) -> gapKey(a, b) !in roadPaths && gapKey(a, b) !in noRoad }
            if (wanted.isEmpty()) return
            var waiting = false
            val found = HashMap(roadPaths)
            wanted.chunked(ROAD_PATH_BATCH).forEach { batch ->
                val answers = quietly { app.api.roadPaths(batch.map { (a, b) -> gapQuery(a, b) }) }
                batch.forEachIndexed { i, (a, b) ->
                    val answer = answers?.getOrNull(i)
                    when {
                        answer == null || answer.pending -> waiting = true
                        answer.path != null -> found[gapKey(a, b)] = answer.path!!
                        else -> noRoad += gapKey(a, b)
                    }
                }
            }
            // The day was reloaded meanwhile: these answers belong to the old one.
            if (generation != started) return
            _state.update { it.copy(roadPaths = found) }
            if (!waiting) return
            delay(ROAD_PATH_RETRY_MS)
        }
    }

    /** The server's figures for the day, beside the ones the route gives at once. */
    suspend fun loadFigures(deviceId: String, date: LocalDate, canDriving: Boolean) {
        _state.update { it.copy(tripFigures = null, drivingFigures = null) }
        val window = dayWindow(date)
        coroutineScope {
            // The day's whole-fleet report is shared with History (a past day is read once for both).
            val t = async { quietly { dayReports(app, date) } }
            val d = async { if (canDriving) quietly { app.api.drivingReport(window.since, window.until, app.alerts.speedLimitKmh.value) } else null }
            val trip = t.await()?.get(deviceId)
            val driving = d.await()?.devices?.firstOrNull { it.deviceId == deviceId }
            _state.update { it.copy(tripFigures = trip, drivingFigures = driving) }
        }
    }
}

/** Maximum time allowed for one vehicle/day history request and route preparation. */
private const val DAY_VIEW_LOAD_TIMEOUT_MS = 90_000L

/** The server routes at most this many gaps per request. */
private const val ROAD_PATH_BATCH = 30

/** Gaps still being routed are asked about again after this long, this many rounds at most. */
private const val ROAD_PATH_RETRY_MS = 3000L
private const val ROAD_PATH_TRIES = 8
