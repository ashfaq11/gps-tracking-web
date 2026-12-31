package com.gpstracking.nativeapp.ui.map

import androidx.compose.foundation.layout.size
import android.content.Context
import android.view.Gravity
import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.gpstracking.nativeapp.ui.AppLoadingMark
import com.gpstracking.nativeapp.ui.LocalDarkTheme
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gpstracking.core.SourceStore
import com.gpstracking.core.TileEvent
import com.gpstracking.core.TileFallback
import com.gpstracking.core.forgetSource
import com.gpstracking.core.rasterChain
import com.gpstracking.core.rememberSource
import com.gpstracking.core.rememberedSource
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.data.MapEngine
import com.gpstracking.nativeapp.data.MapStyle
import com.gpstracking.nativeapp.data.libreTwin
import com.gpstracking.nativeapp.ui.tr
import kotlinx.coroutines.delay
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.maps.MapView
import org.maplibre.android.maps.Style

/** OpenFreeMap's free vector styles -- the same ones the web app uses. */
private const val OFM = "https://tiles.openfreemap.org/styles"
const val STYLE_LIGHT = "$OFM/liberty"
const val STYLE_DARK = "$OFM/dark"
const val STYLE_STREETS = "$OFM/bright"
const val STYLE_POSITRON = "$OFM/positron"

private const val ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services"
private const val OSM_CREDIT = "© OpenStreetMap contributors"

/** How long a vector map may take to load before the next source in its chain replaces it. */
private const val VECTOR_TIMEOUT_MS = 12_000L

/**
 * One map source in a fallback chain (see core TileFallback): its id, what the notice calls it, its style
 * and the credit its tiles ask for.
 */
private class MapSource(val id: String, val label: String, val style: String, val credit: String?)

/** A raster source by its chain name (the web's basemap names); "Streets" is OpenStreetMap's own tiles. */
private fun rasterSource(name: String, dark: Boolean): MapSource? = when (name) {
    "Light" -> MapSource(name, "Esri", MapStyle.ESRI_LIGHT.url(false), MapStyle.ESRI_LIGHT.attribution())
    "Dark" -> MapSource(name, "Esri", MapStyle.ESRI_DARK.url(true), MapStyle.ESRI_DARK.attribution())
    "Satellite" -> MapSource(name, "Esri Satellite", MapStyle.SATELLITE.url(dark), MapStyle.SATELLITE.attribution())
    "Terrain" -> MapSource(name, "OpenTopoMap", MapStyle.TERRAIN.url(dark), MapStyle.TERRAIN.attribution())
    "Streets" -> MapSource(
        name, "OpenStreetMap",
        rasterStyle("https://tile.openstreetmap.org/{z}/{x}/{y}.png", 19, OSM_CREDIT), OSM_CREDIT,
    )
    else -> null
}

/**
 * The chain for the chosen map, preferred first. Every source is free and key-less, and each can start
 * refusing us one day, so a vector style falls back to Esri's gray raster map, then OpenStreetMap's; a
 * raster basemap to the same ordering as the web's.
 */
private fun sourcesFor(picked: MapStyle, dark: Boolean): List<MapSource> {
    val selected = picked.libreTwin()
    if (selected.engine != MapEngine.LEAFLET) {
        val label = "OpenFreeMap"
        val vector = MapSource("vector:${selected.name}", label, selected.url(dark), null)
        return listOf(vector) + listOfNotNull(rasterSource(if (dark) "Dark" else "Light", dark), rasterSource("Streets", dark))
    }
    val name = when (selected) {
        MapStyle.ESRI_DARK -> "Dark"
        MapStyle.SATELLITE -> "Satellite"
        MapStyle.TERRAIN -> "Terrain"
        else -> "Light"
    }
    return rasterChain(name).mapNotNull { rasterSource(it, dark) }
}

/** Where the 30-minute memory of a switch lives. */
private class PrefsSourceStore(context: Context) : SourceStore {
    private val prefs = context.getSharedPreferences("map_fallback", Context.MODE_PRIVATE)
    override fun get(key: String): String? = prefs.getString(key, null)
    override fun set(key: String, value: String) = prefs.edit().putString(key, value).apply()
    override fun remove(key: String) = prefs.edit().remove(key).apply()
}

/** Who a Leaflet basemap's tiles come from, as each provider asks to be credited; null for MapLibre's. */
fun MapStyle.attribution(): String? = when (this) {
    MapStyle.ESRI_LIGHT, MapStyle.ESRI_DARK -> "Tiles © Esri, HERE, Garmin, © OpenStreetMap contributors"
    MapStyle.SATELLITE -> "Imagery © Esri, Maxar, Earthstar Geographics"
    MapStyle.TERRAIN -> "© OpenStreetMap contributors, SRTM © OpenTopoMap"
    else -> null
}

/** A vector style's URL, or for a Leaflet basemap a raster style document (begins with "{"). */
fun MapStyle.url(darkTheme: Boolean): String = when (this) {
    MapStyle.AUTO -> if (darkTheme) STYLE_DARK else STYLE_LIGHT
    MapStyle.STREETS -> STYLE_STREETS
    MapStyle.LIGHT -> STYLE_POSITRON
    MapStyle.DARK -> STYLE_DARK
    MapStyle.ESRI_LIGHT -> rasterStyle(
        "$ESRI/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}", 16, attribution()!!,
        labels = "$ESRI/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
    )
    MapStyle.ESRI_DARK -> rasterStyle(
        "$ESRI/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}", 16, attribution()!!,
        labels = "$ESRI/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
    )
    // 17, not 19: past the imagery an area has, Esri sends a "Map data not
    // yet available" placeholder (around many Indian towns from 18 on);
    // MapLibre enlarges level 17 instead.
    MapStyle.SATELLITE -> rasterStyle("$ESRI/World_Imagery/MapServer/tile/{z}/{y}/{x}", 17, attribution()!!)
    MapStyle.TERRAIN -> rasterStyle("https://a.tile.opentopomap.org/{z}/{x}/{y}.png", 17, attribution()!!)
    MapStyle.GOOGLE_ROAD, MapStyle.GOOGLE_SATELLITE, MapStyle.GOOGLE_HYBRID, MapStyle.GOOGLE_TERRAIN ->
        libreTwin().url(darkTheme)
}

/**
 * A MapLibre style made of raster tiles -- the Leaflet look. Glyphs come
 * from OpenFreeMap so the app's own labels (vehicle names, halt times) still
 * draw; maxzoom is where the tiles stop, MapLibre upscales past it.
 */
private fun rasterStyle(tiles: String, maxZoom: Int, attribution: String, labels: String? = null): String {
    fun source(url: String) = """{"type":"raster","tiles":["$url"],"tileSize":256,"maxzoom":$maxZoom,"attribution":"$attribution"}"""
    val sources = buildString {
        append(""""base":${source(tiles)}""")
        if (labels != null) append(""","labels":${source(labels)}""")
    }
    val layers = buildString {
        append("""{"id":"base","type":"raster","source":"base"}""")
        if (labels != null) append(""",{"id":"labels","type":"raster","source":"labels"}""")
    }
    return """{"version":8,"glyphs":"$OFM_FONTS","sources":{$sources},"layers":[$layers]}"""
}

/** The closest the map zooms: street level, roads and junctions clear, nothing blurred. The web maps stop at the same place. Google maps use it too. */
internal const val MAX_ZOOM = 17.0

private const val OFM_FONTS = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf"


/**
 * A MapLibre map in Compose. MapLibre is a classic Android View with its
 * own lifecycle calls, forwarded here from the screen's lifecycle. `onReady`
 * runs once the style has loaded -- the point from which sources and layers
 * can be added -- and again whenever the style changes (dark mode, or the
 * basemap picked with the button in the corner, which every map shares).
 */
@Composable
fun MapLibreView(
    modifier: Modifier = Modifier,
    // The screen is still fetching what goes on the map: a spinner over it
    // until then, as there is until the basemap itself has loaded.
    // false: the screen shows its own MapLayersButton among its map buttons instead of the corner picker.
    stylePicker: Boolean = true,
    loading: Boolean = false,
    onReady: (MapLibreMap, Style) -> Unit,
) {
    val context = LocalContext.current
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val prefs = (context.applicationContext as App).map
    val mapStyle by prefs.style.collectAsStateWithLifecycle()
    val allowed by prefs.allowed.collectAsStateWithLifecycle()
    val dark = LocalDarkTheme.current
    val app = context.applicationContext as App
    // A map source that is blocked or down is replaced by the next in its chain, so the screen is never an
    // empty grey box and nobody has to do anything. Temporary: the saved choice is untouched, the switch is
    // remembered for 30 minutes, and picking a map yourself starts that map's chain afresh.
    val store = remember { PrefsSourceStore(context) }
    val sources = remember(mapStyle, dark) { sourcesFor(mapStyle, dark) }
    val ids = remember(sources) { sources.map { it.id } }
    val startAt = remember(sources) {
        rememberedSource(store, ids.first(), System.currentTimeMillis(), ids)?.let { ids.indexOf(it) } ?: 0
    }
    val fallback = remember(sources) { TileFallback(ids, startAt) }
    var activeIndex by remember(sources) { mutableIntStateOf(startAt) }
    val active = sources[activeIndex]
    val styleUrl = active.style
    val mapView = remember { MapView(context).apply { onCreate(null) } }
    val ready by rememberUpdatedState(onReady)
    var styleReady by remember { mutableStateOf(false) }
    // If every configured source fails before its style loads, stop showing an
    // endless spinner and expose an unavailable state instead.
    var styleFailed by remember(sources) { mutableStateOf(false) }
    val density = LocalDensity.current
    val styleReadyNow by rememberUpdatedState(styleReady)
    val report: (TileEvent) -> Unit = { event ->
        val next = fallback.report(event, System.currentTimeMillis())
        val index = if (next == null) -1 else sources.indexOfFirst { it.id == next }
        if (index >= 0) {
            styleFailed = false
            rememberSource(store, ids.first(), next!!, System.currentTimeMillis())
            activeIndex = index
            Toast.makeText(
                context,
                app.i18n.t("map.fallback.notice", "Map source unavailable. Switched to {name}.", "name" to sources[index].label),
                Toast.LENGTH_LONG,
            ).show()
        } else if (!styleReadyNow) {
            // No remaining source can render this map. Do not leave the loading
            // mark spinning forever when the configured provider is unavailable.
            styleFailed = true
        }
    }
    val reportNow by rememberUpdatedState(report)

    DisposableEffect(lifecycle, mapView) {
        var state = Lifecycle.State.CREATED
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_START -> { mapView.onStart(); state = Lifecycle.State.STARTED }
                Lifecycle.Event.ON_RESUME -> { mapView.onResume(); state = Lifecycle.State.RESUMED }
                Lifecycle.Event.ON_PAUSE -> { mapView.onPause(); state = Lifecycle.State.STARTED }
                Lifecycle.Event.ON_STOP -> { mapView.onStop(); state = Lifecycle.State.CREATED }
                else -> Unit
            }
        }
        lifecycle.addObserver(observer)
        onDispose {
            lifecycle.removeObserver(observer)
            if (state == Lifecycle.State.RESUMED) mapView.onPause()
            if (state != Lifecycle.State.CREATED) mapView.onStop()
            mapView.onDestroy()
        }
    }

    // The map's own signals: a failed load before the style is ready is fatal to this source; after it,
    // each failure counts toward the rule (8 in 10 s with no success); a source that changed is a success.
    DisposableEffect(mapView) {
        val failed = MapView.OnDidFailLoadingMapListener { _ ->
            reportNow(if (styleReadyNow) TileEvent.FAIL else TileEvent.FATAL)
        }
        val changed = MapView.OnSourceChangedListener { _ -> reportNow(TileEvent.OK) }
        mapView.addOnDidFailLoadingMapListener(failed)
        mapView.addOnSourceChangedListener(changed)
        onDispose {
            mapView.removeOnDidFailLoadingMapListener(failed)
            mapView.removeOnSourceChangedListener(changed)
        }
    }

    // A vector style that has not loaded after VECTOR_TIMEOUT_MS: the server is down or unreachable.
    LaunchedEffect(styleUrl) {
        if (!styleUrl.startsWith("{")) {
            delay(VECTOR_TIMEOUT_MS)
            if (!styleReady) reportNow(TileEvent.FATAL)
        }
    }

    LaunchedEffect(styleUrl) {
        styleReady = false
        styleFailed = false
        mapView.getMapAsync { map ->
            // Two fingers turn the map; the compass (shown only while it is
            // turned) is the way back to north. Tilting stays off: a flat map
            // is what every screen's overlays are drawn for. The compass sits
            // below the buttons some screens float at the top right.
            map.uiSettings.isRotateGesturesEnabled = true
            map.uiSettings.isTiltGesturesEnabled = false
            map.uiSettings.isCompassEnabled = true
            map.uiSettings.compassGravity = Gravity.TOP or Gravity.END
            with(density) { map.uiSettings.setCompassMargins(0, 112.dp.roundToPx(), 12.dp.roundToPx(), 0) }
            val leaflet = styleUrl.startsWith("{")
            // A Leaflet basemap is classic tiles: no MapLibre logo, and no
            // (i) opening MapLibre's own dialog -- the tile providers are
            // credited on the map itself instead, as Leaflet does (below).
            map.uiSettings.isLogoEnabled = !leaflet
            map.uiSettings.isAttributionEnabled = !leaflet
            // Street level and no closer, or sooner where the tiles stop (a raster style says where): beyond that the map
            // is only enlarged, soft or blank.
            map.setMaxZoomPreference(
                minOf(
                    if (leaflet) Regex(""""maxzoom":(\d+)""").find(styleUrl)?.groupValues?.get(1)?.toDouble() ?: MAX_ZOOM else MAX_ZOOM,
                    MAX_ZOOM,
                ),
            )
            val builder = if (leaflet) Style.Builder().fromJson(styleUrl) else Style.Builder().fromUri(styleUrl)
            map.setStyle(builder) { style ->
                if (!leaflet) widenRoads(style)
                styleFailed = false
                styleReady = true
                ready(map, style)
            }
        }
    }

    Box(modifier) {
        AndroidView(factory = { mapView }, modifier = Modifier.fillMaxSize())
        if (loading || (!styleReady && !styleFailed)) {
            AppLoadingMark(Modifier.align(Alignment.Center))
        } else if (styleFailed) {
            Surface(
                modifier = Modifier.align(Alignment.Center).padding(16.dp),
                shape = RoundedCornerShape(12.dp),
                color = MaterialTheme.colorScheme.surface.copy(alpha = 0.94f),
                shadowElevation = 3.dp,
            ) {
                Text(
                    tr("map.unavailable", "Map unavailable. Check your connection or choose another map source."),
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurface,
                )
            }
        }
        if (stylePicker) StylePicker(
            mapStyle, allowed,
            { picked ->
                // Your own pick is shown as chosen: forget any fallback remembered for it.
                forgetSource(store, sourcesFor(picked, dark).first().id)
                prefs.set(picked)
            },
            Modifier.align(Alignment.TopStart).padding(8.dp),
        )
        // The Leaflet maps' mark, where the MapLibre logo sits on the others,
        // and their tile credit bottom-right, as Leaflet shows it on the web --
        // also on a raster map a failed vector source fell back to.
        if (mapStyle.engine == MapEngine.LEAFLET) {
            LeafletMark(Modifier.align(Alignment.BottomStart).padding(4.dp))
        }
        if (styleUrl.startsWith("{")) {
            active.credit?.let { TileCredit(it, Modifier.align(Alignment.BottomEnd)) }
        }
    }
}

/** A Leaflet map's tile credit: small grey text on a pale strip, in the corner. Lets taps through. */
@Composable
private fun TileCredit(text: String, modifier: Modifier = Modifier) {
    Text(
        text,
        style = MaterialTheme.typography.labelSmall,
        color = Color(0xFF333333),
        maxLines = 2,
        modifier = modifier
            .widthIn(max = 240.dp)
            .background(Color.White.copy(alpha = 0.8f), RoundedCornerShape(topStart = 4.dp))
            .padding(horizontal = 5.dp, vertical = 1.dp),
    )
}

/** "Leaflet" with its leaf, small, as the web dashboard's Leaflet map credits it. Lets taps through. */
@Composable
private fun LeafletMark(modifier: Modifier = Modifier) {
    Text(
        "\uD83C\uDF43 Leaflet",
        style = MaterialTheme.typography.labelSmall,
        fontWeight = FontWeight.SemiBold,
        color = Color(0xFF199900),
        modifier = modifier
            .background(Color.White.copy(alpha = 0.85f), RoundedCornerShape(4.dp))
            .padding(horizontal = 5.dp, vertical = 2.dp),
    )
}

@Composable
internal fun StylePicker(
    current: MapStyle,
    allowed: List<MapEngine>,
    onPick: (MapStyle) -> Unit,
    modifier: Modifier = Modifier,
    // Google's maps only: its live traffic, switched on and off here (null: not offered).
    traffic: Boolean? = null,
    onTraffic: (Boolean) -> Unit = {},
    // A round layers button (beside the other map buttons) instead of the named pill.
    asButton: Boolean = false,
) {
    var open by remember { mutableStateOf(false) }
    Box(modifier) {
        if (asButton) com.gpstracking.nativeapp.ui.GlassButton(onClick = { open = true }) {
            androidx.compose.material3.Icon(com.gpstracking.nativeapp.ui.LayersIcon, contentDescription = tr("native.map.layers", "Map type"), modifier = Modifier.size(20.dp))
        } else Surface(
            onClick = { open = true },
            shape = RoundedCornerShape(16.dp),
            color = MaterialTheme.colorScheme.surface.copy(alpha = 0.92f),
            shadowElevation = 2.dp,
        ) {
            Text(
                "${tr(current.key, current.fallback)} ▾",
                style = MaterialTheme.typography.labelMedium,
                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
            )
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            // Only the maps the admin switched on (website Settings > Map).
            allowed.sortedBy { it != MapEngine.GOOGLE }.forEach { engine ->
                DropdownMenuItem(
                    text = { Text(tr(engine.key, engine.fallback), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary) },
                    onClick = {},
                    enabled = false,
                )
                MapStyle.entries.filter { it.engine == engine }.forEach { s ->
                    DropdownMenuItem(
                        text = { Text((if (s == current) "✓ " else "    ") + tr(s.key, s.fallback)) },
                        onClick = { onPick(s); open = false },
                    )
                }
            }
            if (traffic != null && current.engine == MapEngine.GOOGLE) {
                DropdownMenuItem(
                    text = { Text((if (traffic) "✓ " else "    ") + tr("native.map.traffic", "Live traffic")) },
                    onClick = { onTraffic(!traffic); open = false },
                )
            }
            DropdownMenuItem(
                text = { Text(tr("native.map.freeNote", "All maps are free. Satellite and terrain use more mobile data."), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) },
                onClick = {},
                enabled = false,
            )
        }
    }
}

/**
 * The basemap picker as a round layers button, for a screen that places it among its own map
 * buttons (with stylePicker = false on its map). Same choices and rules as the corner picker.
 */
@Composable
fun MapLayersButton(modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val prefs = (context.applicationContext as App).map
    val mapStyle by prefs.style.collectAsStateWithLifecycle()
    val allowed by prefs.allowed.collectAsStateWithLifecycle()
    val traffic by prefs.traffic.collectAsStateWithLifecycle()
    val dark = LocalDarkTheme.current
    val store = remember { PrefsSourceStore(context) }
    StylePicker(
        mapStyle,
        allowed,
        { picked ->
            if (picked.engine != MapEngine.GOOGLE) forgetSource(store, sourcesFor(picked, dark).first().id)
            prefs.set(picked)
        },
        modifier,
        traffic = traffic,
        onTraffic = { prefs.setTraffic(it) },
        asButton = true,
    )
}
