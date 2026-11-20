package com.gpstracking.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class TileFallbackTest {
    private class MemoryStore : SourceStore {
        val data = mutableMapOf<String, String>()
        override fun get(key: String) = data[key]
        override fun set(key: String, value: String) { data[key] = value }
        override fun remove(key: String) { data.remove(key) }
    }

    @Test
    fun staysPutOnAFewFailedTiles() {
        val fb = TileFallback(listOf("a", "b", "c"))
        repeat(FAIL_LIMIT - 1) { assertNull(fb.report(TileEvent.FAIL, 1000L + it)) }
        assertEquals("a", fb.current)
    }

    @Test
    fun switchesOnTheEighthFailureInsideTheWindow() {
        val fb = TileFallback(listOf("a", "b", "c"))
        var switched: String? = null
        repeat(FAIL_LIMIT) { switched = fb.report(TileEvent.FAIL, 1000L + it * 100L) }
        assertEquals("b", switched)
        assertEquals("b", fb.current)
    }

    @Test
    fun aSuccessClearsTheCountSoMixedTilesNeverSwitch() {
        val fb = TileFallback(listOf("a", "b"))
        repeat(5) { round ->
            repeat(FAIL_LIMIT - 1) { assertNull(fb.report(TileEvent.FAIL, round * 1000L + it)) }
            assertNull(fb.report(TileEvent.OK, round * 1000L + 500))
        }
        assertEquals("a", fb.current)
    }

    @Test
    fun failuresOlderThanTheWindowDoNotCount() {
        val fb = TileFallback(listOf("a", "b"))
        repeat(FAIL_LIMIT - 1) { fb.report(TileEvent.FAIL, it.toLong()) }
        assertNull(fb.report(TileEvent.FAIL, FAIL_WINDOW_MS + 5000))
        assertEquals("a", fb.current)
    }

    @Test
    fun aFatalEventSwitchesAtOnce() {
        assertEquals("leaflet", TileFallback(listOf("maplibre", "leaflet")).report(TileEvent.FATAL, 0))
    }

    @Test
    fun onlyMovesForwardAndStaysOnTheLastSourceWhenEverythingFailed() {
        val fb = TileFallback(listOf("a", "b"))
        assertEquals("b", fb.report(TileEvent.FATAL, 0))
        assertTrue(fb.exhausted)
        assertNull(fb.report(TileEvent.FATAL, 10))
        repeat(FAIL_LIMIT * 2) { assertNull(fb.report(TileEvent.FAIL, 20L + it)) }
        assertEquals("b", fb.current)
    }

    @Test
    fun canStartPartWayAlongTheChain() {
        val fb = TileFallback(listOf("a", "b", "c"), startAt = 1)
        assertEquals("b", fb.current)
        assertEquals("c", fb.report(TileEvent.FATAL, 0))
    }

    @Test
    fun rasterChainsStartWithThePreferredSourceAndNeverRepeat() {
        for (name in listOf("Streets", "Light", "Dark", "Satellite", "Terrain", "Anything")) {
            val chain = rasterChain(name)
            assertEquals(name, chain.first())
            assertEquals(chain.size, chain.toSet().size)
            assertTrue(chain.size > 1)
        }
        assertEquals(listOf("Streets", "Light", "Satellite", "Terrain"), rasterChain("Streets"))
    }

    @Test
    fun rememberedFor30MinutesThenThePreferredSourceIsTriedAgain() {
        val store = MemoryStore()
        val chain = listOf("Streets", "Light", "Satellite")
        rememberSource(store, "Streets", "Light", 1_000)
        assertEquals("Light", rememberedSource(store, "Streets", 1_000 + REMEMBER_MS - 1, chain))
        assertNull(rememberedSource(store, "Streets", 1_000 + REMEMBER_MS + 1, chain))
    }

    @Test
    fun rememberingIsPerPreferredSourceAndIgnoresStrangersAndGarbage() {
        val store = MemoryStore()
        rememberSource(store, "Streets", "Gone", 0)
        assertNull(rememberedSource(store, "Streets", 10, listOf("Streets", "Light")))
        assertNull(rememberedSource(store, "Dark", 10, listOf("Dark", "Streets")))
        store.set("mapSource.Streets", "garbage")
        assertNull(rememberedSource(store, "Streets", 10, listOf("Streets", "Light")))
    }

    @Test
    fun canBeForgotten() {
        val store = MemoryStore()
        rememberSource(store, "Streets", "Light", 0)
        forgetSource(store, "Streets")
        assertFalse(store.data.containsKey("mapSource.Streets"))
    }
}
