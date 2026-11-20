package com.gpstracking.core

/**
 * Automatic fallback for map sources -- the Kotlin twin of the web dashboard's
 * src/app/shared/map/tile-fallback.ts, with the same rules.
 *
 * Every basemap is a free, key-less provider (OpenFreeMap, Esri, OpenTopoMap, OpenStreetMap) and any of
 * them can start refusing us. This decides, from a stream of "loaded / failed" events, when to give up on
 * the source on screen and move to the next in a fixed chain; the map only reports events and acts on the
 * answer.
 *
 * - Switch when, within a rolling 10 s window, there are at least 8 failures and no success since the
 *   first of them. A blip, or a few slow tiles among good ones, never switches.
 * - [TileEvent.FATAL] (the style, or a whole source, would not load at all) switches at once.
 * - The chain only moves forward, so a session never flips back and forth between two sources.
 * - The last source stays when everything has failed.
 * - What worked is remembered for 30 minutes per preferred source ([rememberSource]); after that the
 *   preferred source is tried again.
 */
enum class TileEvent { OK, FAIL, FATAL }

const val FAIL_WINDOW_MS = 10_000L
const val FAIL_LIMIT = 8
const val REMEMBER_MS = 30 * 60_000L

class TileFallback(val chain: List<String>, startAt: Int = 0) {
    private var index = startAt.coerceIn(0, maxOf(chain.size - 1, 0))
    private val failures = ArrayDeque<Long>()

    /** The source in use now. */
    val current: String get() = chain[index]

    /** Nothing left to fall back to. */
    val exhausted: Boolean get() = index >= chain.size - 1

    /** Feed one event; returns the source to switch to now, or null to stay. */
    fun report(event: TileEvent, at: Long): String? {
        when (event) {
            TileEvent.OK -> {
                failures.clear()
                return null
            }
            TileEvent.FAIL -> {
                while (failures.isNotEmpty() && at - failures.first() > FAIL_WINDOW_MS) failures.removeFirst()
                failures.addLast(at)
                if (failures.size < FAIL_LIMIT) return null
            }
            TileEvent.FATAL -> Unit
        }
        return advance()
    }

    private fun advance(): String? {
        failures.clear()
        if (exhausted) return null
        index += 1
        return chain[index]
    }
}

/**
 * The raster basemaps' chains, preferred first (the web's `leafletChain`): all key-less, and each ends on
 * something other than where it starts, so one provider being blocked never takes the whole chain with it.
 * "Streets" is OpenStreetMap's raster tiles.
 */
fun rasterChain(preferred: String): List<String> =
    when (preferred) {
        "Streets" -> listOf("Streets", "Light", "Satellite", "Terrain")
        "Light" -> listOf("Light", "Streets", "Satellite")
        "Dark" -> listOf("Dark", "Streets", "Satellite")
        "Satellite" -> listOf("Satellite", "Streets", "Light")
        "Terrain" -> listOf("Terrain", "Streets", "Light")
        else -> listOf(preferred, "Streets", "Light")
    }.distinct()

/** Where a switch is remembered (SharedPreferences in the app, a map in a test). */
interface SourceStore {
    fun get(key: String): String?
    fun set(key: String, value: String)
    fun remove(key: String)
}

private fun memoryKey(preferred: String) = "mapSource.$preferred"

/** Note that `preferred` failed and `source` is what worked instead. */
fun rememberSource(store: SourceStore, preferred: String, source: String, at: Long) {
    store.set(memoryKey(preferred), "$source|$at")
}

/** What worked instead of `preferred` in the last 30 minutes, if it is still one of `chain`; else null. */
fun rememberedSource(store: SourceStore, preferred: String, at: Long, chain: List<String>): String? {
    val parts = store.get(memoryKey(preferred))?.split("|") ?: return null
    val source = parts.getOrNull(0) ?: return null
    val savedAt = parts.getOrNull(1)?.toLongOrNull() ?: return null
    if (at < savedAt || at - savedAt > REMEMBER_MS) return null
    return source.takeIf { it in chain && it != preferred }
}

/** Forget it, e.g. because the person chose a map themselves. */
fun forgetSource(store: SourceStore, preferred: String) = store.remove(memoryKey(preferred))
