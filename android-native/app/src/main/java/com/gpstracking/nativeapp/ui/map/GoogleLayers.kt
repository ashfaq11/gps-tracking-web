package com.gpstracking.nativeapp.ui.map

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.util.LruCache
import android.view.View
import com.google.android.gms.maps.CameraUpdate
import com.google.android.gms.maps.CameraUpdateFactory
import com.google.android.gms.maps.GoogleMap
import com.google.android.gms.maps.model.BitmapDescriptor
import com.google.android.gms.maps.model.BitmapDescriptorFactory
import com.google.android.gms.maps.model.Dash
import com.google.android.gms.maps.model.Gap
import com.google.android.gms.maps.model.JointType
import com.google.android.gms.maps.model.LatLngBounds
import com.google.android.gms.maps.model.Marker
import com.google.android.gms.maps.model.MarkerOptions
import com.google.android.gms.maps.model.PatternItem
import com.google.android.gms.maps.model.Polygon
import com.google.android.gms.maps.model.PolygonOptions
import com.google.android.gms.maps.model.Polyline
import com.google.android.gms.maps.model.PolylineOptions
import com.google.android.gms.maps.model.RoundCap
import com.gpstracking.core.DeviceStatus
import com.gpstracking.core.Fix
import com.gpstracking.core.HALT_CLUSTER_NEAR_M
import com.gpstracking.core.SpeedBands
import com.gpstracking.core.Stop
import com.gpstracking.core.clusterHalts
import com.gpstracking.core.formatDurationMin
import com.gpstracking.core.gapIndices
import com.gpstracking.core.gapKey
import com.gpstracking.core.haltBadgeText
import com.gpstracking.core.haltPinCaption
import java.util.WeakHashMap
import kotlin.math.PI
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt
import com.google.android.gms.maps.model.LatLng as GLatLng
import org.maplibre.android.geometry.LatLng as LibreLatLng

/**
 * What the app draws on Google's map -- the Google counterpart of [MapLayers], with the same look:
 * the vehicles (their own artwork turned to their heading, the green heading caret and blue ring while
 * moving, the name below and the speed above), a day's route (white-cased blue line, dashed grey
 * connectors over signal gaps, direction chevrons, green start and red end pins, the blue P halts and
 * "P · 45m" capsules), the other vehicles' thin coloured trails, the top-speed mark, every raw fix
 * for an admin, and a geofence's outline and corners.
 *
 * Google draws markers and lines as objects that live on the map, so each call here updates the
 * objects it drew last time instead of a GeoJSON source. Everything is keyed by the map, and dropped
 * with it ([forget]).
 */
object GoogleLayers {
    /** A vehicle's marker (and its label): taps hand this to the screen. */
    data class VehicleTag(val id: String)

    /** A halt badge: `stop` is the longest halt it stands for, `members` all of them (indexes into the stops). */
    data class HaltTag(val stop: Int, val members: List<Int>)

    private const val ROUTE_BLUE = 0xFF1A73E8.toInt()
    /** The route's thin dark outline (slate, 60%), so it reads on light maps and satellite. */
    private const val ROUTE_OUTLINE = 0x990F172A.toInt()
    private const val GAP_GREY = 0xFF64748B.toInt()
    /** A gap drawn along the likely road: route blue at 45%, so it reads as a guess beside the recorded route. */
    private const val ROAD_GAP_BLUE = 0x731A73E8
    private const val RING_BLUE = 0xFF4285F4.toInt()
    private const val WHITE = 0xFFFFFFFF.toInt()

    /** Below this zoom the route's chevrons are left out, as on the MapLibre maps. */
    private const val ARROWS_MIN_ZOOM = 11f

    /** Chevrons are this many dp apart along the route, as MapLibre's symbol spacing. */
    private const val ARROW_SPACING_DP = 110.0

    /** More chevrons than this over the whole route: only those in (and near) view are drawn. */
    private const val MAX_ARROWS = 250

    private data class RouteSnapshot(val route: List<Fix>, val stops: List<Stop>, val radius: Double, val hidden: Int, val speedLimit: Int?, val roadPaths: Map<String, List<List<Double>>>)

    private class DrawnVehicle(var marker: MapLayers.VehicleMarker, val icon: Marker, var label: Marker?)

    private class HaltBadge(val lat: Double, val lng: Double, val label: String, val capsule: String, val long: Boolean, val marker: Marker)

    /** Everything drawn on one map. */
    private class Drawn(val view: View, val context: Context) {
        val density: Float = context.resources.displayMetrics.density
        val vehicles = LinkedHashMap<String, DrawnVehicle>()
        var otherRoutes: List<Polyline> = emptyList()
        var otherSnapshot: List<Pair<String, List<LibreLatLng>>>? = null
        var routeLines: List<Polyline> = emptyList()
        var routeSnapshot: RouteSnapshot? = null
        var stretches: List<List<GLatLng>> = emptyList()
        var arrows: List<Marker> = emptyList()
        var arrowKey: String? = null
        var halts: List<HaltBadge> = emptyList()
        var haltScale = 0f
        var ends: List<Marker> = emptyList()
        var top: Marker? = null
        var topSnapshot: Triple<Double?, Double?, String>? = null
        var points: List<Marker> = emptyList()
        var pointsSnapshot: Pair<List<Fix>, Set<Long>>? = null
        var fence: Polygon? = null
        var fenceLine: Polyline? = null
        var corners: List<Marker> = emptyList()
        var fenceSnapshot: Pair<List<LibreLatLng>, List<LibreLatLng>>? = null
    }

    private val drawn = WeakHashMap<GoogleMap, Drawn>()

    /** Marker images, by what they show. Valid for every map once Google's SDK is up. */
    private val icons = LruCache<String, BitmapDescriptor>(300)

    /** Called by [GoogleMapView] once the map exists. */
    fun attach(map: GoogleMap, view: View, context: Context) {
        drawn[map] = Drawn(view, context.applicationContext)
    }

    /** Called by [GoogleMapView] when the map goes away. */
    fun forget(map: GoogleMap) {
        drawn.remove(map)
    }

    /** The route's chevrons and the halt pins' size follow the zoom; [GoogleMapView] calls this when the camera settles. */
    fun onCameraIdle(map: GoogleMap) {
        val d = drawn[map] ?: return
        runCatching { refreshArrows(map, d) }
        runCatching { refreshHaltScale(map, d) }
    }

    // ---- Vehicles ----

    /** Every vehicle in `markers`, updated in place; vehicles no longer listed are removed. */
    fun setVehicles(map: GoogleMap, markers: List<MapLayers.VehicleMarker>) {
        val d = drawn[map] ?: return
        val keep = markers.mapTo(HashSet()) { it.id }
        d.vehicles.entries.removeAll { (id, v) ->
            if (id in keep) {
                false
            } else {
                v.icon.remove()
                v.label?.remove()
                true
            }
        }
        markers.forEach { m ->
            val existing = d.vehicles[m.id]
            if (existing != null && existing.marker == m) return@forEach
            val position = GLatLng(m.lat, m.lng)
            val iconKey = vehicleIconKey(m)
            val labelKey = labelKey(m)
            if (existing == null) {
                val icon = map.addMarker(
                    MarkerOptions()
                        .position(position)
                        .icon(vehicleIcon(d, m))
                        .anchor(0.5f, 0.5f)
                        .flat(true)
                        .rotation((m.bearing ?: 0.0).toFloat())
                        .zIndex(10f),
                ) ?: return@forEach
                icon.tag = VehicleTag(m.id)
                d.vehicles[m.id] = DrawnVehicle(m, icon, addLabel(map, d, m))
            } else {
                val old = existing.marker
                if (old.lat != m.lat || old.lng != m.lng) {
                    existing.icon.position = position
                    existing.label?.position = position
                }
                if (old.bearing != m.bearing) existing.icon.rotation = (m.bearing ?: 0.0).toFloat()
                if (vehicleIconKey(old) != iconKey) existing.icon.setIcon(vehicleIcon(d, m))
                if (labelKey(old) != labelKey) {
                    existing.label?.remove()
                    existing.label = addLabel(map, d, m)
                }
                existing.marker = m
            }
        }
    }

    /** One vehicle where an event happened -- the halt, crossing and alert maps. `parked` draws it standing. */
    fun setVehicleHere(
        map: GoogleMap,
        label: String,
        vehicleType: String,
        lat: Double,
        lng: Double,
        parked: Boolean,
        bearing: Double? = null,
    ) {
        setVehicles(
            map,
            listOf(
                MapLayers.VehicleMarker(
                    id = "here",
                    label = label,
                    lat = lat,
                    lng = lng,
                    bearing = bearing,
                    moving = !parked,
                    status = DeviceStatus.LIVE,
                    vehicleType = vehicleType,
                ),
            ),
        )
    }

    /** Moving with a heading: the green caret and the blue ring (MapLayers' moving icon). */
    private fun movingLook(m: MapLayers.VehicleMarker) = m.status != DeviceStatus.OFFLINE && m.moving && m.bearing != null

    private fun vehicleIconKey(m: MapLayers.VehicleMarker) = "veh|${m.vehicleType}|${movingLook(m)}"

    private fun labelKey(m: MapLayers.VehicleMarker) = "${m.label}|${m.speedText}"

    private fun addLabel(map: GoogleMap, d: Drawn, m: MapLayers.VehicleMarker): Marker? {
        if (m.label.isEmpty() && m.speedText.isEmpty()) return null
        val (descriptor, anchorY) = vehicleLabel(d, m.label, m.speedText)
        return map.addMarker(
            MarkerOptions()
                .position(GLatLng(m.lat, m.lng))
                .icon(descriptor)
                .anchor(0.5f, anchorY)
                .zIndex(9f),
        )?.also { it.tag = VehicleTag(m.id) }
    }

    /** The vehicle's artwork over its status halo (and the blue ring while moving), nose up; the marker turns it. */
    private fun vehicleIcon(d: Drawn, m: MapLayers.VehicleMarker): BitmapDescriptor {
        val key = vehicleIconKey(m) + "|${d.density}"
        icons.get(key)?.let { return it }
        val density = d.density
        val moving = movingLook(m)
        val size = (44 * density).toInt()
        val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        val c = size / 2f
        val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        if (moving) {
            val ring = 20f * density
            paint.color = withAlpha(RING_BLUE, 0.18f)
            canvas.drawCircle(c, c, ring, paint)
            paint.style = Paint.Style.STROKE
            paint.strokeWidth = 1.5f * density
            paint.color = withAlpha(RING_BLUE, 0.5f)
            canvas.drawCircle(c, c, ring, paint)
        }
        canvas.drawBitmap(MapLayers.halo(density, MapLayers.MOVING_GREEN, pointer = moving), 0f, 0f, null)
        val art = BitmapFactory.decodeResource(d.context.resources, MapLayers.vehicleArt(m.vehicleType))
        if (art != null) {
            val artSize = (30 * density).toInt()
            val outlined = MapLayers.outlined(Bitmap.createScaledBitmap(art, artSize, artSize, true), density)
            canvas.drawBitmap(outlined, c - outlined.width / 2f, c - outlined.height / 2f, null)
        }
        return BitmapDescriptorFactory.fromBitmap(bitmap).also { icons.put(key, it) }
    }

    /**
     * The upright caption of a vehicle: its speed above (blue, only while moving) and its name below,
     * clear of the 44 dp icon between them. Returns the image and the anchor's height in it (the
     * vehicle's spot, between the two texts).
     */
    private fun vehicleLabel(d: Drawn, label: String, speed: String): Pair<BitmapDescriptor, Float> {
        val density = d.density
        val namePaint = textPaint(density, 11f, 0xFF0F172A.toInt(), bold = false)
        val speedPaint = textPaint(density, 10f, ROUTE_BLUE, bold = true)
        val gap = 21f * density
        val pad = 3f * density
        val nameH = if (label.isEmpty()) 0f else namePaint.fontMetrics.let { it.descent - it.ascent }
        val speedH = if (speed.isEmpty()) 0f else speedPaint.fontMetrics.let { it.descent - it.ascent }
        val w = max(namePaint.measureText(label), speedPaint.measureText(speed)) + 2 * pad
        val centre = pad + speedH + gap
        val h = centre + gap + nameH + pad
        val key = "label|$label|$speed|$density"
        val anchor = centre / h
        icons.get(key)?.let { return it to anchor }
        val bitmap = Bitmap.createBitmap(max(1, w.toInt()), max(1, h.toInt()), Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        if (speed.isNotEmpty()) haloText(canvas, speed, w / 2f, pad - speedPaint.fontMetrics.ascent, speedPaint, density)
        if (label.isNotEmpty()) haloText(canvas, label, w / 2f, centre + gap - namePaint.fontMetrics.ascent, namePaint, density)
        val descriptor = BitmapDescriptorFactory.fromBitmap(bitmap)
        icons.put(key, descriptor)
        return descriptor to anchor
    }

    // ---- Lines ----

    /** The other vehicles' thin trails: (colour like "#2563EB", points); an empty list clears them. */
    fun setOtherRoutes(map: GoogleMap, routes: List<Pair<String, List<LibreLatLng>>>) {
        val d = drawn[map] ?: return
        if (d.otherSnapshot == routes) return
        val wanted = routes.filter { it.second.size >= 2 }
        val lines = d.otherRoutes.toMutableList()
        while (lines.size > wanted.size) lines.removeAt(lines.lastIndex).remove()
        wanted.forEachIndexed { i, (hex, points) ->
            val color = withAlpha(parseColor(hex), 0.8f)
            val g = points.map { it.g() }
            if (i < lines.size) {
                lines[i].points = g
                lines[i].color = color
            } else {
                lines += map.addPolyline(
                    PolylineOptions()
                        .addAll(g)
                        .color(color)
                        .width(3f * d.density)
                        .startCap(RoundCap())
                        .endCap(RoundCap())
                        .jointType(JointType.ROUND)
                        .zIndex(1f),
                )
            }
        }
        d.otherRoutes = lines
        d.otherSnapshot = routes
    }

    /**
     * A day's route and its halts -- the vehicle page, a tapped vehicle's live trail, an overspeed's
     * stretch. Halts a few metres apart are one badge, as on the MapLibre map. `hidden` (an index into
     * `stops`) is left off -- the halt the replayed vehicle stands in; the badges' tags still index `stops`.
     */
    /**
     * Draws the route speed-coloured (SpeedBands); [speedLimitKmh] set starts full red above it.
     * [roadPaths] (by [gapKey], from `GET /road-paths`): gaps drawn faintly along the likely road
     * instead of as a straight dashed connector.
     */
    fun setRoute(
        map: GoogleMap,
        route: List<Fix>,
        stops: List<Stop>,
        haltRadiusM: Double = HALT_CLUSTER_NEAR_M,
        hidden: Int = -1,
        speedLimitKmh: Int? = null,
        roadPaths: Map<String, List<List<Double>>> = emptyMap(),
    ) {
        val d = drawn[map] ?: return
        val snapshot = RouteSnapshot(route, stops, haltRadiusM, hidden, speedLimitKmh, roadPaths)
        if (d.routeSnapshot == snapshot) return
        d.routeLines.forEach { it.remove() }
        d.ends.forEach { it.remove() }
        d.halts.forEach { it.marker.remove() }
        val density = d.density
        // One solid line per stretch the tracker reported through; the breaks are the dashed connectors.
        val breaks = gapIndices(route)
        // Each stretch as speed-coloured runs, thinned so a 500 km day stays smooth: one thin dark
        // outline under the whole stretch, then a line per run in its band's colour.
        val runsPerStretch = ArrayList<List<SpeedBands.Run>>()
        var from = 0
        (breaks + route.size).forEach { end ->
            if (end - from >= 2) {
                val stretch = route.subList(from, end)
                runsPerStretch += SpeedBands.runs(stretch, speedLimitKmh)
            }
            from = end
        }
        fun gl(fixes: List<Fix>) = fixes.map { GLatLng(it.latitude, it.longitude) }
        val stretches = runsPerStretch.map { gl(SpeedBands.join(it)) }
        val lines = ArrayList<Polyline>()
        stretches.forEach { points -> lines += map.addPolyline(roundLine(points, ROUTE_OUTLINE, 8f * density, 2f)) }
        runsPerStretch.flatten().forEach { run ->
            val color = if (run.band >= 0) SpeedBands.COLORS[run.band] else ROUTE_BLUE
            lines += map.addPolyline(roundLine(gl(run.fixes), color, 6f * density, 3f))
        }
        val dashed: List<PatternItem> = listOf(Dash(9f * density), Gap(9f * density))
        breaks.forEach { i ->
            val road = roadPaths[gapKey(route[i - 1], route[i])]
            if (road != null) {
                lines += map.addPolyline(roundLine(road.map { GLatLng(it[0], it[1]) }, ROAD_GAP_BLUE, 5f * density, 2.5f))
                return@forEach
            }
            lines += map.addPolyline(
                PolylineOptions()
                    .add(GLatLng(route[i - 1].latitude, route[i - 1].longitude), GLatLng(route[i].latitude, route[i].longitude))
                    .color(GAP_GREY)
                    .width(4.5f * density)
                    .pattern(dashed)
                    .zIndex(2.5f),
            )
        }
        d.routeLines = lines
        d.stretches = stretches
        d.arrowKey = null

        val scale = haltScaleFor(map.cameraPosition.zoom)
        d.haltScale = scale
        val keptStops = stops.indices.filter { it != hidden }
        val clusters = clusterHalts(keptStops.map { stops[it] }, haltRadiusM).map { c ->
            c.copy(members = c.members.map { keptStops[it] }, longest = keptStops[c.longest])
        }
        d.halts = clusters.mapNotNull { cluster ->
            // Every halt is the same small P pin, long and merged ones too, captioned above.
            val total = haltPinCaption(formatDurationMin(cluster.totalMinutes), cluster.count)
            val capsule = haltBadgeText(formatDurationMin(cluster.totalMinutes), cluster.count)
            val long = false
            val marker = map.addMarker(
                MarkerOptions()
                    .position(GLatLng(cluster.lat, cluster.lng))
                    .icon(if (long) capsuleIcon(d, capsule) else haltIcon(d, total, scale))
                    .anchor(0.5f, if (long) 0.5f else 1f)
                    .zIndex(5f),
            ) ?: return@mapNotNull null
            marker.tag = HaltTag(cluster.longest, cluster.members)
            HaltBadge(cluster.lat, cluster.lng, total, capsule, long, marker)
        }
        d.ends = if (route.size >= 2) {
            listOf(route.first() to 0xFF34A853.toInt(), route.last() to 0xFFEA4335.toInt()).mapNotNull { (fix, color) ->
                map.addMarker(
                    MarkerOptions()
                        .position(GLatLng(fix.latitude, fix.longitude))
                        .icon(pinIcon(d, color))
                        .anchor(0.5f, 1f)
                        .zIndex(6f),
                )
            }
        } else {
            emptyList()
        }
        d.routeSnapshot = snapshot
        runCatching { refreshArrows(map, d) }
    }

    private fun roundLine(points: List<GLatLng>, color: Int, width: Float, z: Float) =
        PolylineOptions()
            .addAll(points)
            .color(color)
            .width(width)
            .startCap(RoundCap())
            .endCap(RoundCap())
            .jointType(JointType.ROUND)
            .zIndex(z)

    /**
     * The route's direction chevrons, every [ARROW_SPACING_DP] of screen along each stretch, turned
     * with it; none zoomed far out. Redrawn only when the zoom (or, on a long route, the view) changes.
     */
    private fun refreshArrows(map: GoogleMap, d: Drawn) {
        val camera = map.cameraPosition
        if (d.stretches.isEmpty() || camera.zoom < ARROWS_MIN_ZOOM) {
            if (d.arrows.isNotEmpty()) {
                d.arrows.forEach { it.remove() }
                d.arrows = emptyList()
            }
            d.arrowKey = null
            return
        }
        val zoomStep = (camera.zoom * 2).toInt()
        val metresPerDp = 156_543.03392 * cos(Math.toRadians(camera.target.latitude)) / 2.0.pow(zoomStep / 2.0)
        val spacing = ARROW_SPACING_DP * metresPerDp
        if (spacing <= 0.0 || spacing.isNaN()) return
        val all = ArrayList<Pair<GLatLng, Float>>()
        d.stretches.forEach { points ->
            var next = spacing / 2
            var travelled = 0.0
            for (i in 1 until points.size) {
                val a = points[i - 1]
                val b = points[i]
                val step = metres(a, b)
                if (step <= 0.0) continue
                while (travelled + step >= next) {
                    val t = (next - travelled) / step
                    all += GLatLng(a.latitude + (b.latitude - a.latitude) * t, a.longitude + (b.longitude - a.longitude) * t) to bearing(a, b)
                    next += spacing
                }
                travelled += step
            }
        }
        val visible = runCatching { map.projection.visibleRegion.latLngBounds }.getOrNull()
        val (shown, key) = if (all.size <= MAX_ARROWS || visible == null) {
            all to "all|$zoomStep"
        } else {
            val near = widen(visible)
            all.filter { near.contains(it.first) }.take(MAX_ARROWS) to
                "view|$zoomStep|${"%.3f".format(near.southwest.latitude)}|${"%.3f".format(near.southwest.longitude)}|${"%.3f".format(near.northeast.latitude)}|${"%.3f".format(near.northeast.longitude)}"
        }
        if (key == d.arrowKey) return
        d.arrows.forEach { it.remove() }
        val icon = arrowIcon(d)
        d.arrows = shown.mapNotNull { (at, heading) ->
            // The chevron image points east; a flat marker turns it to the line's heading.
            map.addMarker(
                MarkerOptions()
                    .position(at)
                    .icon(icon)
                    .anchor(0.5f, 0.5f)
                    .flat(true)
                    .rotation(heading - 90f)
                    .zIndex(3.5f),
            )
        }
        d.arrowKey = key
    }

    /** The visible area and half as much again on every side, so a small pan needs no redraw. */
    private fun widen(b: LatLngBounds): LatLngBounds {
        val dLat = (b.northeast.latitude - b.southwest.latitude) / 2
        val dLng = (b.northeast.longitude - b.southwest.longitude) / 2
        return LatLngBounds(
            GLatLng((b.southwest.latitude - dLat).coerceAtLeast(-85.0), b.southwest.longitude - dLng),
            GLatLng((b.northeast.latitude + dLat).coerceAtMost(85.0), b.northeast.longitude + dLng),
        )
    }

    /** The P pin is small zoomed out and grows as the map zooms in, as on the MapLibre maps. */
    private fun haltScaleFor(zoom: Float): Float = when {
        zoom < 12f -> 0.25f
        zoom < 15f -> 0.32f
        else -> 0.42f
    }

    private fun refreshHaltScale(map: GoogleMap, d: Drawn) {
        val scale = haltScaleFor(map.cameraPosition.zoom)
        if (scale == d.haltScale) return
        d.haltScale = scale
        d.halts.filter { !it.long }.forEach { it.marker.setIcon(haltIcon(d, it.label, scale)) }
    }

    /** Every fix as a dot, `kept` marking the ones the route was drawn through (blue), the rest grey; empty hides them. */
    fun setAllPoints(map: GoogleMap, fixes: List<Fix>, kept: Set<Long>) {
        val d = drawn[map] ?: return
        val snapshot = fixes to kept
        if (d.pointsSnapshot == snapshot) return
        d.points.forEach { it.remove() }
        val blue = dotIcon(d, ROUTE_BLUE)
        val grey = dotIcon(d, 0xFF94A3B8.toInt())
        d.points = fixes.mapNotNull { fix ->
            map.addMarker(
                MarkerOptions()
                    .position(GLatLng(fix.latitude, fix.longitude))
                    .icon(if (fix.id in kept) blue else grey)
                    .anchor(0.5f, 0.5f)
                    .flat(true)
                    .zIndex(4f),
            )
        }
        d.pointsSnapshot = snapshot
    }

    fun setTopSpeed(map: GoogleMap, fix: Fix?, label: String) = setMark(map, fix?.latitude, fix?.longitude, label)

    /** One labelled red point -- the day's top speed; none for nulls. */
    fun setMark(map: GoogleMap, lat: Double?, lng: Double?, label: String) {
        val d = drawn[map] ?: return
        val snapshot = Triple(lat, lng, label)
        if (d.topSnapshot == snapshot) return
        d.top?.remove()
        d.top = null
        if (lat != null && lng != null) {
            val (icon, anchorY) = markIcon(d, label)
            d.top = map.addMarker(
                MarkerOptions()
                    .position(GLatLng(lat, lng))
                    .icon(icon)
                    .anchor(0.5f, anchorY)
                    .zIndex(7f),
            )
        }
        d.topSnapshot = snapshot
    }

    /** A geofence: `ring` its outline (closed or not), `corners` the points to mark. */
    fun setFence(map: GoogleMap, ring: List<LibreLatLng>, corners: List<LibreLatLng>) {
        val d = drawn[map] ?: return
        val snapshot = ring to corners
        if (d.fenceSnapshot == snapshot) return
        d.fence?.remove()
        d.fence = null
        d.fenceLine?.remove()
        d.fenceLine = null
        d.corners.forEach { it.remove() }
        val density = d.density
        when {
            ring.size >= 3 -> d.fence = map.addPolygon(
                PolygonOptions()
                    .addAll(ring.map { it.g() })
                    .fillColor(withAlpha(ROUTE_BLUE, 0.18f))
                    .strokeColor(ROUTE_BLUE)
                    .strokeWidth(2.5f * density)
                    .zIndex(1f),
            )
            ring.size == 2 -> d.fenceLine = map.addPolyline(
                PolylineOptions().addAll(ring.map { it.g() }).color(ROUTE_BLUE).width(2.5f * density).zIndex(1f),
            )
        }
        val corner = cornerIcon(d)
        d.corners = corners.mapNotNull {
            map.addMarker(MarkerOptions().position(it.g()).icon(corner).anchor(0.5f, 0.5f).zIndex(8f))
        }
        d.fenceSnapshot = snapshot
    }

    // ---- Camera ----

    /**
     * Frame these points; one point (or none) zooms to street level instead. The padding shrinks to fit
     * a small map, and a camera Google cannot compute falls back to the points' centre -- framing must
     * never be what brings the app down.
     */
    /** As MapLayers.fit: false when not really framed yet (no points, or the map not laid out). */
    fun fit(map: GoogleMap, points: List<LibreLatLng>, paddingPx: Int, animate: Boolean = false): Boolean {
        val distinct = points.distinct()
        var exact = true
        val update: CameraUpdate = when {
            distinct.isEmpty() -> return false
            distinct.size == 1 -> CameraUpdateFactory.newLatLngZoom(distinct[0].g(), 15f)
            else -> {
                val builder = LatLngBounds.builder()
                distinct.forEach { builder.include(it.g()) }
                val bounds = builder.build()
                val view = drawn[map]?.view
                val w = view?.width ?: 0
                val h = view?.height ?: 0
                if (w <= 0 || h <= 0) {
                    exact = false
                    CameraUpdateFactory.newLatLngZoom(bounds.center, 13f)
                } else {
                    // The map's own top padding (the basemap button's row) is already kept clear.
                    val pad = min(paddingPx, min(w, h) / 4)
                    CameraUpdateFactory.newLatLngBounds(bounds, w, h, pad)
                }
            }
        }
        runCatching { if (animate) map.animateCamera(update, 500, null) else map.moveCamera(update) }
            .onFailure {
                val centre = LatLngBounds.builder().apply { distinct.forEach { p -> include(p.g()) } }.build().center
                runCatching { map.moveCamera(CameraUpdateFactory.newLatLngZoom(centre, 13f)) }
            }
        return exact
    }

    /** Go to a spot, zooming in to at least `minZoom` (never out); `animate` glides there. */
    fun goTo(map: GoogleMap, lat: Double, lng: Double, minZoom: Float?, animate: Boolean, durationMs: Int = 600) {
        val target = GLatLng(lat, lng)
        val update = if (minZoom == null) {
            CameraUpdateFactory.newLatLng(target)
        } else {
            CameraUpdateFactory.newLatLngZoom(target, max(map.cameraPosition.zoom, minZoom))
        }
        runCatching { if (animate) map.animateCamera(update, durationMs, null) else map.moveCamera(update) }
    }

    /** True when the point is on screen. */
    fun inView(map: GoogleMap, lat: Double, lng: Double): Boolean =
        runCatching { map.projection.visibleRegion.latLngBounds.contains(GLatLng(lat, lng)) }.getOrDefault(true)

    // ---- Images ----

    private fun pinIcon(d: Drawn, color: Int): BitmapDescriptor = cached("pin|$color|${d.density}") {
        MapLayers.pin(d.density, color)
    }

    private fun arrowIcon(d: Drawn): BitmapDescriptor = cached("arrow|${d.density}") { MapLayers.arrow(d.density) }

    private fun cornerIcon(d: Drawn): BitmapDescriptor = cached("corner|${d.density}") {
        val density = d.density
        val size = (16 * density).toInt()
        val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        paint.color = WHITE
        canvas.drawCircle(size / 2f, size / 2f, 6f * density, paint)
        paint.style = Paint.Style.STROKE
        paint.strokeWidth = 2.5f * density
        paint.color = ROUTE_BLUE
        canvas.drawCircle(size / 2f, size / 2f, 6f * density, paint)
        bitmap
    }

    private fun dotIcon(d: Drawn, color: Int): BitmapDescriptor = cached("dot|$color|${d.density}") {
        val density = d.density
        val size = (8 * density).toInt()
        val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        paint.color = WHITE
        canvas.drawCircle(size / 2f, size / 2f, 3.8f * density, paint)
        paint.color = color
        canvas.drawCircle(size / 2f, size / 2f, 3f * density, paint)
        bitmap
    }

    /** A short halt: the blue P pin (scaled with the zoom) with its duration above, tip at the bottom on the spot. */
    private fun haltIcon(d: Drawn, label: String, scale: Float): BitmapDescriptor = cached("halt|$label|$scale|${d.density}") {
        val density = d.density
        val pin = MapLayers.parkingPin(density)
        val pw = max(1, (pin.width * scale).toInt())
        val ph = max(1, (pin.height * scale).toInt())
        val scaled = Bitmap.createScaledBitmap(pin, pw, ph, true)
        val paint = textPaint(density, 11f, 0xFF3730A3.toInt(), bold = true)
        val textH = paint.fontMetrics.let { it.descent - it.ascent }
        val pad = 2f * density
        val w = max(pw.toFloat(), paint.measureText(label) + 2 * pad)
        val h = textH + pad + ph
        val bitmap = Bitmap.createBitmap(w.toInt() + 1, h.toInt() + 1, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        haloText(canvas, label, bitmap.width / 2f, -paint.fontMetrics.ascent, paint, density)
        canvas.drawBitmap(scaled, (bitmap.width - pw) / 2f, bitmap.height - ph.toFloat(), null)
        bitmap
    }

    /** A long (or merged) halt: the blue "P · 45m" capsule with a white rim, centred on the spot. */
    private fun capsuleIcon(d: Drawn, text: String): BitmapDescriptor = cached("capsule|$text|${d.density}") {
        val density = d.density
        val paint = textPaint(density, 11f, WHITE, bold = false)
        val h = 22f * density
        val w = paint.measureText(text) + h * 0.9f
        val bitmap = Bitmap.createBitmap(w.toInt() + 2, h.toInt() + 2, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        val inset = 1f * density
        val box = RectF(inset, inset, bitmap.width - inset, bitmap.height - inset)
        val radius = box.height() / 2f
        val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xFF0A5CFF.toInt() }
        canvas.drawRoundRect(box, radius, radius, fill)
        fill.style = Paint.Style.STROKE
        fill.strokeWidth = 1.5f * density
        fill.color = WHITE
        canvas.drawRoundRect(box, radius, radius, fill)
        val baseline = box.centerY() - (paint.fontMetrics.ascent + paint.fontMetrics.descent) / 2f
        canvas.drawText(text, box.centerX(), baseline, paint)
        bitmap
    }

    /** The top-speed mark: a red dot ringed in white with its caption above; anchor at the dot. */
    private fun markIcon(d: Drawn, label: String): Pair<BitmapDescriptor, Float> {
        val density = d.density
        val paint = textPaint(density, 12f, 0xFFB91C1C.toInt(), bold = true)
        val textH = if (label.isEmpty()) 0f else paint.fontMetrics.let { it.descent - it.ascent }
        val r = 6f * density
        val ring = 2f * density
        val pad = 2f * density
        val w = max(2 * (r + ring) + 2 * pad, paint.measureText(label) + 2 * pad)
        val h = textH + pad + 2 * (r + ring) + pad
        val cy = textH + pad + r + ring
        val anchor = cy / h
        val descriptor = cached("mark|$label|$density") {
            val bitmap = Bitmap.createBitmap(w.toInt() + 1, h.toInt() + 1, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(bitmap)
            if (label.isNotEmpty()) haloText(canvas, label, w / 2f, -paint.fontMetrics.ascent, paint, density)
            val dot = Paint(Paint.ANTI_ALIAS_FLAG)
            dot.color = WHITE
            canvas.drawCircle(w / 2f, cy, r + ring, dot)
            dot.color = 0xFFDC2626.toInt()
            canvas.drawCircle(w / 2f, cy, r, dot)
            bitmap
        }
        return descriptor to anchor
    }

    private inline fun cached(key: String, make: () -> Bitmap): BitmapDescriptor {
        icons.get(key)?.let { return it }
        return BitmapDescriptorFactory.fromBitmap(make()).also { icons.put(key, it) }
    }

    private fun textPaint(density: Float, sizeDp: Float, color: Int, bold: Boolean) = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        textSize = sizeDp * density
        this.color = color
        textAlign = Paint.Align.CENTER
        typeface = Typeface.create(Typeface.DEFAULT, if (bold) Typeface.BOLD else Typeface.NORMAL)
    }

    /** Text with a white halo, as the map labels have, so it reads on any basemap. */
    private fun haltoStroke(paint: Paint, density: Float) = Paint(paint).apply {
        style = Paint.Style.STROKE
        strokeWidth = 3f * density
        strokeJoin = Paint.Join.ROUND
        color = WHITE
    }

    private fun haloText(canvas: Canvas, text: String, x: Float, baseline: Float, paint: Paint, density: Float) {
        canvas.drawText(text, x, baseline, haltoStroke(paint, density))
        canvas.drawText(text, x, baseline, paint)
    }

    // ---- Geometry ----

    private fun LibreLatLng.g() = GLatLng(latitude, longitude)

    private fun withAlpha(color: Int, alpha: Float): Int = ((alpha * 255).toInt().coerceIn(0, 255) shl 24) or (color and 0x00FFFFFF)

    private fun parseColor(hex: String): Int = runCatching { android.graphics.Color.parseColor(hex) }.getOrDefault(0xFF7B1FA2.toInt())

    private fun metres(a: GLatLng, b: GLatLng): Double {
        val r = 6_371_000.0
        val dLat = Math.toRadians(b.latitude - a.latitude)
        val dLng = Math.toRadians(b.longitude - a.longitude)
        val h = sin(dLat / 2).pow(2) + cos(Math.toRadians(a.latitude)) * cos(Math.toRadians(b.latitude)) * sin(dLng / 2).pow(2)
        return 2 * r * atan2(sqrt(h), sqrt(1 - h))
    }

    /** The compass heading from a to b, 0..360. */
    private fun bearing(a: GLatLng, b: GLatLng): Float {
        val lat1 = Math.toRadians(a.latitude)
        val lat2 = Math.toRadians(b.latitude)
        val dLng = Math.toRadians(b.longitude - a.longitude)
        val y = sin(dLng) * cos(lat2)
        val x = cos(lat1) * sin(lat2) - sin(lat1) * cos(lat2) * cos(dLng)
        return ((atan2(y, x) * 180 / PI + 360) % 360).toFloat()
    }
}
