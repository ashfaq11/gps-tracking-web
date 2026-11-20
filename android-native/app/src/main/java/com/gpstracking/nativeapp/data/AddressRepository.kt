package com.gpstracking.nativeapp.data

import android.content.Context
import com.gpstracking.core.ApiClient
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.Json
import java.util.Locale

/**
 * Street addresses under positions ("MG Road, Koramangala, Bengaluru"): the answer of `GET /addresses`,
 * which looks each spot up once for everyone (free OpenStreetMap, cached on the server).
 *
 * A screen asks with [request]; requests made within 300 ms go out as one call of up to 20 spots, and
 * the answers arrive in [known] (key -> address). A spot the server has not looked up yet comes back
 * empty and is asked for again after a minute, three times at most; a failed call is silent. The
 * answers are kept on the phone, so a restart does not ask again.
 */
class AddressRepository(context: Context, private val api: ApiClient, private val scope: CoroutineScope) {
    private val prefs = context.getSharedPreferences("addresses", Context.MODE_PRIVATE)
    private val json = Json { ignoreUnknownKeys = true }
    private val mapSerializer = MapSerializer(String.serializer(), String.serializer())
    private val state = MutableStateFlow<Map<String, String>>(load())
    private val lock = Any()
    private val queued = LinkedHashSet<String>()
    private val tries = HashMap<String, Pair<Int, Long>>()
    private var job: Job? = null

    /** Address by [key]; a spot not in it is not known (yet). */
    val known: StateFlow<Map<String, String>> = state.asStateFlow()

    /** The key the server's cache uses too: coordinates to 4 decimals, about 11 m. */
    fun key(latitude: Double, longitude: Double): String =
        String.format(Locale.ENGLISH, "%.4f,%.4f", latitude, longitude)

    /** Worth asking for: a real position with a GPS lock (not 0,0, not "no lock"). */
    fun usable(latitude: Double?, longitude: Double?, gpsFixed: Boolean?): Boolean =
        latitude != null && longitude != null && gpsFixed != false &&
            latitude.isFinite() && longitude.isFinite() && !(latitude == 0.0 && longitude == 0.0)

    fun request(latitude: Double, longitude: Double) {
        val key = key(latitude, longitude)
        if (state.value.containsKey(key)) return
        synchronized(lock) {
            val (count, at) = tries[key] ?: (0 to 0L)
            if (key in queued || count >= MAX_TRIES || System.currentTimeMillis() - at < RETRY_MS) return
            queued.add(key)
            if (job?.isActive != true) job = scope.launch { delay(BATCH_MS); flush() }
        }
    }

    private suspend fun flush() {
        while (true) {
            val batch = synchronized(lock) {
                val taken = queued.take(BATCH_SIZE)
                taken.forEach { queued.remove(it) }
                val now = System.currentTimeMillis()
                taken.forEach { tries[it] = ((tries[it]?.first ?: 0) + 1) to now }
                taken
            }
            if (batch.isEmpty()) return
            try {
                val answers = api.addresses(batch)
                val found = batch.zip(answers).mapNotNull { (key, answer) -> answer.address?.let { key to it } }.toMap()
                if (found.isNotEmpty()) {
                    state.value = (state.value + found).entries.toList().takeLast(MAX_SAVED).associate { it.key to it.value }
                    save()
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                // Silent: asked for again on a later look.
            }
            if (synchronized(lock) { queued.isEmpty() }) return
            delay(BATCH_MS)
        }
    }

    private fun load(): Map<String, String> =
        runCatching { json.decodeFromString(mapSerializer, prefs.getString(SAVED, null) ?: "{}") }.getOrDefault(emptyMap())

    private fun save() {
        runCatching { prefs.edit().putString(SAVED, json.encodeToString(mapSerializer, state.value)).apply() }
    }

    private companion object {
        const val SAVED = "known"
        const val MAX_SAVED = 500
        const val BATCH_MS = 300L
        const val BATCH_SIZE = 20
        const val RETRY_MS = 60_000L
        const val MAX_TRIES = 3
    }
}
