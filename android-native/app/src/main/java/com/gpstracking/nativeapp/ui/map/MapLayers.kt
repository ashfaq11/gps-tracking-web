package com.gpstracking.nativeapp.ui.map

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import com.gpstracking.core.DeviceStatus
import com.gpstracking.core.Fix
import com.gpstracking.core.HALT_CLUSTER_NEAR_M
import com.gpstracking.core.SpeedBands
import com.gpstracking.core.Stop
import com.gpstracking.core.clusterHalts
import com.gpstracking.core.gapIndices
import com.gpstracking.core.gapKey
import com.gpstracking.core.formatDurationMin
import com.gpstracking.core.haltBadgeText
import com.gpstracking.core.haltPinCaption
import com.gpstracking.nativeapp.R
import org.maplibre.android.camera.CameraUpdateFactory
import org.maplibre.android.geometry.LatLng
import org.maplibre.android.geometry.LatLngBounds
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.maps.ImageContent
import org.maplibre.android.maps.ImageStretches
import org.maplibre.android.maps.Style
import org.maplibre.android.style.expressions.Expression
import org.maplibre.android.style.layers.CircleLayer
import org.maplibre.android.style.layers.FillLayer
import org.maplibre.android.style.layers.Layer
import org.maplibre.android.style.layers.LineLayer
import org.maplibre.android.style.layers.Property
import org.maplibre.android.style.layers.PropertyFactory
import org.maplibre.android.style.layers.SymbolLayer
import org.maplibre.android.style.sources.GeoJsonOptions
import org.maplibre.android.style.sources.GeoJsonSource
import org.maplibre.geojson.Feature
import org.maplibre.geojson.FeatureCollection
import org.maplibre.geojson.LineString
import org.maplibre.geojson.MultiLineString
import org.maplibre.geojson.Point
import org.maplibre.geojson.Polygon

/**
 * Sources, layers and marker images, shared by the live map and the
 * vehicle page. Everything is a GeoJSON source drawn by MapLibre's GPU
 * renderer, so updating a marker's position every frame during a replay is
 * just replacing one small source -- no views move.
 */
object MapLayers {
    const val VEHICLES = "vehicles"
    const val ROUTE = "route"
    const val STOPS = "stops"
    const val TOP = "top-speed"
    const val POINTS = "all-points"
    private const val GAPS = "route-gaps"
    private const val ROAD_GAPS = "route-road-gaps"
    /** The route again, split into speed-coloured runs (SpeedBands); ROUTE itself carries the casing and arrows. */
    private const val SPEED = "route-speed"
    const val ENDS = "trip-ends"
    private const val OTHER_ROUTES = "other-routes"
    private const val PULSE = "vehicles-pulse"
    private const val PULSE_HALT = "vehicles-pulse-halt"
    private const val RING = "vehicles-ring"
    /** Bubbles for vehicles grouped together at low zoom (live map only, [addVehicles] with cluster). */
    const val CLUSTERS = "vehicles-clusters"
    private const val CLUSTER_COUNT = "vehicles-cluster-count"
    private const val GOOGLE_BLUE = "#4285F4"
    private const val HALT_INDIGO = "#6366F1"
    const val FENCE = "fence"
    const val FENCE_POINTS = "fence-points"

    private const val IMG_MOVING = "veh-moving"
    private const val IMG_PARKED = "veh-parked"
    private const val IMG_OFFLINE = "veh-offline"
    private const val IMG_ARROW = "route-arrow"
    private const val IMG_PIN_RED = "pin-red"
    private const val IMG_PIN_GREEN = "pin-green"
    private const val IMG_PARK = "park-sign"
    private const val IMG_CAPSULE = "park-capsule"

    /** The layer of long halts' capsules; tapped like [STOPS]. */
    const val STOPS_LONG = "stops-long"

    private val FONT = arrayOf("Noto Sans Regular")

    // A style owns its own cached GeoJSON. Weak keys let MapLibre style reloads
    // release the old feature snapshots instead of retaining them for the app lifetime.
    private val vehicleFeatures = java.util.WeakHashMap<Style, Map<String, Pair<VehicleMarker, Feature>>>()
    private val routeSnapshots = java.util.WeakHashMap<Style, Pair<Triple<List<Fix>, List<Stop>, Int?>, Map<String, List<List<Double>>>>>()
    private val otherRouteSnapshots = java.util.WeakHashMap<Style, List<Pair<String, List<LatLng>>>>()

    /**
     * Marker images: a status-coloured disc (with a heading pointer when
     * moving) that turns with the vehicle, and on top of it, upright, the
     * vehicle type each owner picked (car, bike, auto, van, truck, bus).
     */
    fun addImages(context: Context, style: Style) {
        val density = context.resources.displayMetrics.density
        style.addImage(IMG_MOVING, halo(density, MOVING_GREEN, pointer = true))
        style.addImage(IMG_PARKED, halo(density, PARKED_AMBER, pointer = false))
        style.addImage(IMG_OFFLINE, halo(density, OFFLINE_GREY, pointer = false))
        style.addImage(IMG_ARROW, arrow(density))
        style.addImage(IMG_PIN_RED, pin(density, 0xFFEA4335.toInt()))
        style.addImage(IMG_PIN_GREEN, pin(density, 0xFF34A853.toInt()))
        style.addImage(IMG_PARK, parkingPin(density))
        // The capsule stretches with its text: only the flat middle grows, so the round ends keep their shape.
        val capsule = parkingCapsule(density)
        val end = capsule.height / 2f
        style.addImage(
            IMG_CAPSULE,
            capsule,
            false,
            listOf(ImageStretches(end, capsule.width - end)),
            listOf(ImageStretches(end - 1f, end + 1f)),
            ImageContent(end * 0.8f, 3f * density, capsule.width - end * 0.8f, capsule.height - 3f * density),
        )
        // The web dashboard's own top-down artwork (res/drawable-nodpi), nose up.
        val size = (30 * density).toInt()
        VEHICLE_ART.forEach { (type, res) ->
            val art = BitmapFactory.decodeResource(context.resources, res) ?: return@forEach
            style.addImage("veh-$type", outlined(Bitmap.createScaledBitmap(art, size, size, true), density))
        }
    }

    /** Status colours: green on the move, amber parked, grey offline -- what fleet apps use. */
    internal val MOVING_GREEN = 0xFF16A34A.toInt()
    internal val PARKED_AMBER = 0xFFF59E0B.toInt()
    internal val OFFLINE_GREY = 0xFF94A3B8.toInt()

    private val VEHICLE_ART = mapOf(
        "car" to R.drawable.veh_car,
        "bike" to R.drawable.veh_bike,
        "auto" to R.drawable.veh_auto,
        "van" to R.drawable.veh_van,
        "truck" to R.drawable.veh_truck,
        "bus" to R.drawable.veh_bus,
    )

    /**
     * The vehicle itself, drawn over its status halo and turned to its
     * heading -- the nose points the way it is going (or last went, parked).
     */
    private fun glyphLayer(id: String, source: String) =
        SymbolLayer(id, source).withProperties(
            PropertyFactory.iconImage(Expression.concat(Expression.literal("veh-"), Expression.get("vtype"))),
            PropertyFactory.iconRotate(Expression.get("bearing")),
            PropertyFactory.iconRotationAlignment(Property.ICON_ROTATION_ALIGNMENT_MAP),
            PropertyFactory.iconAllowOverlap(true),
            PropertyFactory.iconIgnorePlacement(true),
        )

    /** All vehicles, labelled -- the live map. */
    fun addVehicles(style: Style, cluster: Boolean = false) {
        val empty = FeatureCollection.fromFeatures(emptyList())
        // A big fleet: vehicles close together at low zoom merge into one counted bubble, so the
        // map stays readable and smooth; from zoom 12 every vehicle is drawn on its own again.
        style.addSource(
            if (cluster) {
                GeoJsonSource(
                    VEHICLES, empty,
                    GeoJsonOptions().withCluster(true).withClusterMaxZoom(CLUSTER_MAX_ZOOM).withClusterRadius(45),
                )
            } else GeoJsonSource(VEHICLES, empty),
        )
        // Every vehicle layer leaves the cluster bubbles (features with point_count) alone.
        val single = Expression.not(Expression.has("point_count"))
        // Google-style moving look, under the vehicles: a steady translucent
        // blue ring plus a blue pulse that [pulse] keeps blinking outward.
        val moving = Expression.all(single, Expression.eq(Expression.get("icon"), Expression.literal(IMG_MOVING)))
        style.addLayer(
            CircleLayer(PULSE, VEHICLES).withProperties(
                PropertyFactory.circleColor(GOOGLE_BLUE),
                PropertyFactory.circleRadius(12f),
                PropertyFactory.circleOpacity(0f),
                PropertyFactory.circlePitchAlignment(Property.CIRCLE_PITCH_ALIGNMENT_MAP),
            ).withFilter(moving),
        )
        // A vehicle that is reporting but standing still (a halt) blinks too, in
        // the halted indigo: live means "this one is active", moving or not.
        style.addLayer(
            CircleLayer(PULSE_HALT, VEHICLES).withProperties(
                PropertyFactory.circleColor(HALT_INDIGO),
                PropertyFactory.circleRadius(10f),
                PropertyFactory.circleOpacity(0f),
                PropertyFactory.circlePitchAlignment(Property.CIRCLE_PITCH_ALIGNMENT_MAP),
            ).withFilter(
                Expression.all(
                    single,
                    Expression.eq(Expression.get("live"), Expression.literal(true)),
                    Expression.neq(Expression.get("icon"), Expression.literal(IMG_MOVING)),
                ),
            ),
        )
        style.addLayer(
            CircleLayer(RING, VEHICLES).withProperties(
                PropertyFactory.circleColor(GOOGLE_BLUE),
                PropertyFactory.circleRadius(20f),
                PropertyFactory.circleOpacity(0.18f),
                PropertyFactory.circleStrokeColor(GOOGLE_BLUE),
                PropertyFactory.circleStrokeWidth(1.5f),
                PropertyFactory.circleStrokeOpacity(0.5f),
            ).withFilter(moving),
        )
        style.addLayer(
            SymbolLayer(VEHICLES, VEHICLES).withProperties(
                PropertyFactory.iconImage(Expression.get("icon")),
                PropertyFactory.iconRotate(Expression.get("bearing")),
                PropertyFactory.iconRotationAlignment(Property.ICON_ROTATION_ALIGNMENT_MAP),
                PropertyFactory.iconAllowOverlap(true),
                PropertyFactory.iconIgnorePlacement(true),
                PropertyFactory.textField(Expression.get("label")),
                PropertyFactory.textFont(FONT),
                PropertyFactory.textSize(11f),
                PropertyFactory.textOffset(arrayOf(0f, 1.9f)),
                PropertyFactory.textAnchor(Property.TEXT_ANCHOR_TOP),
                PropertyFactory.textColor("#0F172A"),
                PropertyFactory.textHaloColor("#FFFFFF"),
                PropertyFactory.textHaloWidth(1.5f),
                PropertyFactory.textOptional(true),
            ).withFilter(single),
        )
        style.addLayer(glyphLayer("$VEHICLES-glyph", VEHICLES).withFilter(single))
        // A vehicle's speed while it moves, above it: small, and empty (so drawn as nothing) when it stands still.
        style.addLayer(
            SymbolLayer("$VEHICLES-speed", VEHICLES).withProperties(
                PropertyFactory.textField(Expression.get("speed")),
                PropertyFactory.textFont(FONT),
                PropertyFactory.textSize(10f),
                PropertyFactory.textOffset(arrayOf(0f, -2.1f)),
                PropertyFactory.textAnchor(Property.TEXT_ANCHOR_BOTTOM),
                PropertyFactory.textColor("#0369A1"),
                PropertyFactory.textHaloColor("#FFFFFF"),
                PropertyFactory.textHaloWidth(1.5f),
                PropertyFactory.textAllowOverlap(true),
                PropertyFactory.textIgnorePlacement(true),
            ).withFilter(Expression.all(single, Expression.neq(Expression.get("speed"), Expression.literal("")))),
        )
        if (cluster) addClusterLayers(style)
    }

    /** Zoom above which no vehicles are grouped. */
    const val CLUSTER_MAX_ZOOM = 11

    private fun addClusterLayers(style: Style) {
        val grouped = Expression.has("point_count")
        style.addLayer(
            CircleLayer(CLUSTERS, VEHICLES).withProperties(
                PropertyFactory.circleColor(GOOGLE_BLUE),
                PropertyFactory.circleOpacity(0.88f),
                // Bigger bubble for more vehicles: 10+ and 50+ step up.
                PropertyFactory.circleRadius(
                    Expression.step(
                        Expression.get("point_count"), Expression.literal(16f),
                        Expression.stop(10, 21f), Expression.stop(50, 27f),
                    ),
                ),
                PropertyFactory.circleStrokeColor("#FFFFFF"),
                PropertyFactory.circleStrokeWidth(2f),
            ).withFilter(grouped),
        )
        style.addLayer(
            SymbolLayer(CLUSTER_COUNT, VEHICLES).withProperties(
                PropertyFactory.textField(Expression.toString(Expression.get("point_count"))),
                PropertyFactory.textFont(FONT),
                PropertyFactory.textSize(12f),
                PropertyFactory.textColor("#FFFFFF"),
                PropertyFactory.textAllowOverlap(true),
                PropertyFactory.textIgnorePlacement(true),
            ).withFilter(grouped),
        )
    }

    /**
     * The thin lines of the vehicles that are not the tapped one -- the live map. Under `below` (its
     * vehicles) when given, and added BEFORE [addDay] so the tapped vehicle's route draws over them.
     */
    fun addOtherRoutes(style: Style, below: String? = null) {
        style.addSource(GeoJsonSource(OTHER_ROUTES, FeatureCollection.fromFeatures(emptyList())))
        val layer = LineLayer(OTHER_ROUTES, OTHER_ROUTES).withProperties(
            PropertyFactory.lineColor(Expression.toColor(Expression.get("color"))),
            PropertyFactory.lineWidth(3f),
            PropertyFactory.lineOpacity(0.8f),
            PropertyFactory.lineCap(Property.LINE_CAP_ROUND),
            PropertyFactory.lineJoin(Property.LINE_JOIN_ROUND),
        )
        if (below != null && style.getLayer(below) != null) style.addLayerBelow(layer, below) else style.addLayer(layer)
    }

    /** Each line as (colour like "#2563EB", its points); an empty list clears them. */
    fun setOtherRoutes(style: Style, routes: List<Pair<String, List<LatLng>>>) {
        val geoJson = source(style, OTHER_ROUTES) ?: return
        if (otherRouteSnapshots[style] == routes) return
        val features = routes.filter { it.second.size >= 2 }.map { (color, points) ->
            Feature.fromGeometry(LineString.fromLngLats(points.map { Point.fromLngLat(it.longitude, it.latitude) })).apply {
                addStringProperty("color", color)
            }
        }
        geoJson.setGeoJson(FeatureCollection.fromFeatures(features))
        otherRouteSnapshots[style] = routes
    }

    /**
     * A day's route, its halts and its top speed -- the vehicle page. The
     * replay marker is not a map layer: it is drawn over the map (ReplayMarker).
     */
    fun addDay(style: Style, below: String? = null) {
        // Under `below` (the live map's vehicles) when given, so the trail never covers them.
        fun add(layer: Layer) =
            if (below != null && style.getLayer(below) != null) style.addLayerBelow(layer, below) else style.addLayer(layer)
        style.addSource(GeoJsonSource(ROUTE, FeatureCollection.fromFeatures(emptyList())))
        style.addSource(GeoJsonSource(STOPS, FeatureCollection.fromFeatures(emptyList())))
        style.addSource(GeoJsonSource(TOP, FeatureCollection.fromFeatures(emptyList())))
        style.addSource(GeoJsonSource(POINTS, FeatureCollection.fromFeatures(emptyList())))
        style.addSource(GeoJsonSource(GAPS, FeatureCollection.fromFeatures(emptyList())))
        style.addSource(GeoJsonSource(ROAD_GAPS, FeatureCollection.fromFeatures(emptyList())))
        style.addSource(GeoJsonSource(SPEED, FeatureCollection.fromFeatures(emptyList())))
        style.addSource(GeoJsonSource(ENDS, FeatureCollection.fromFeatures(emptyList())))
        add(
            // A thin dark outline, so the route reads on light maps and satellite.
            LineLayer("$ROUTE-casing", ROUTE).withProperties(
                PropertyFactory.lineColor("#0F172A"),
                PropertyFactory.lineOpacity(0.6f),
                PropertyFactory.lineWidth(8f),
                PropertyFactory.lineCap(Property.LINE_CAP_ROUND),
                PropertyFactory.lineJoin(Property.LINE_JOIN_ROUND),
            ),
        )
        add(
            LineLayer(ROUTE, SPEED).withProperties(
                // Each run's band colour (SpeedBands); route blue where the route is drawn plain.
                PropertyFactory.lineColor(Expression.toColor(Expression.coalesce(Expression.get("color"), Expression.literal("#1A73E8")))),
                PropertyFactory.lineWidth(6f),
                PropertyFactory.lineCap(Property.LINE_CAP_ROUND),
                PropertyFactory.lineJoin(Property.LINE_JOIN_ROUND),
            ),
        )
        // Where the tracker had no signal and turned up somewhere else: a dashed grey
        // connector -- "it got from here to there somehow" -- not a road it did not report.
        add(
            LineLayer(GAPS, GAPS).withProperties(
                PropertyFactory.lineColor("#64748B"),
                PropertyFactory.lineWidth(4.5f),
                PropertyFactory.lineDasharray(arrayOf(2f, 2f)),
            ),
        )
        // The same gap where the server found the likely road: along that road, route blue but
        // faint, so it reads as a guess beside the recorded route (dasharray can't vary per feature).
        add(
            LineLayer(ROAD_GAPS, ROAD_GAPS).withProperties(
                PropertyFactory.lineColor("#1A73E8"),
                PropertyFactory.lineOpacity(0.45f),
                PropertyFactory.lineWidth(5f),
                PropertyFactory.lineCap(Property.LINE_CAP_ROUND),
                PropertyFactory.lineJoin(Property.LINE_JOIN_ROUND),
            ),
        )
        // Which way the route went: a small chevron every so often along the
        // line, turned with it -- as Google Maps draws a route. Spaced well
        // apart, dropped rather than crowded where the line bunches up, and
        // left out when zoomed far out, so the line stays clean.
        add(
            SymbolLayer("$ROUTE-arrows", ROUTE).withProperties(
                PropertyFactory.symbolPlacement(Property.SYMBOL_PLACEMENT_LINE),
                PropertyFactory.symbolSpacing(110f),
                PropertyFactory.iconImage(IMG_ARROW),
                PropertyFactory.iconRotationAlignment(Property.ICON_ROTATION_ALIGNMENT_MAP),
                PropertyFactory.iconAllowOverlap(false),
                PropertyFactory.iconIgnorePlacement(true),
                PropertyFactory.iconPadding(4f),
            ).apply { minZoom = 11f },
        )
        // Every fix the tracker sent (an admin's "show all points"): route blue where it was
        // drawn, grey where it was filtered out as no-lock, 0,0 or a spike. Under the pins.
        add(
            CircleLayer(POINTS, POINTS).withProperties(
                PropertyFactory.circleRadius(3f),
                PropertyFactory.circleColor(Expression.switchCase(Expression.get("kept"), Expression.toColor(Expression.literal("#0369A1")), Expression.toColor(Expression.literal("#94A3B8")))),
                PropertyFactory.circleStrokeColor("#FFFFFF"),
                PropertyFactory.circleStrokeWidth(0.8f),
            ),
        )
        // A halt is the blue P pin, tip on the spot, small when zoomed out and growing as
        // the map zooms in; a long halt is a "P · 45m" capsule instead. The trip's two ends
        // are Google-style teardrop pins (green start, red end), tip on the spot.
        val longHalt = Expression.eq(Expression.get("long"), Expression.literal(true))
        add(
            SymbolLayer(STOPS, STOPS).withProperties(
                PropertyFactory.iconImage(IMG_PARK),
                PropertyFactory.iconSize(
                    Expression.interpolate(
                        Expression.linear(), Expression.zoom(),
                        Expression.stop(10, 0.25f), Expression.stop(14, 0.32f), Expression.stop(17, 0.42f),
                    ),
                ),
                PropertyFactory.iconAnchor(Property.ICON_ANCHOR_BOTTOM),
                PropertyFactory.iconAllowOverlap(true),
                PropertyFactory.iconIgnorePlacement(true),
            ).withFilter(Expression.not(longHalt)),
        )
        add(
            SymbolLayer(STOPS_LONG, STOPS).withProperties(
                PropertyFactory.iconImage(IMG_CAPSULE),
                PropertyFactory.iconTextFit(Property.ICON_TEXT_FIT_BOTH),
                PropertyFactory.iconAllowOverlap(true),
                PropertyFactory.iconIgnorePlacement(true),
                PropertyFactory.textField(Expression.get("capsule")),
                PropertyFactory.textFont(FONT),
                PropertyFactory.textSize(11f),
                PropertyFactory.textColor("#FFFFFF"),
                PropertyFactory.textAllowOverlap(true),
                PropertyFactory.textIgnorePlacement(true),
            ).withFilter(longHalt),
        )
        add(
            SymbolLayer(ENDS, ENDS).withProperties(
                PropertyFactory.iconImage(Expression.get("pin")),
                PropertyFactory.iconAnchor(Property.ICON_ANCHOR_BOTTOM),
                PropertyFactory.iconAllowOverlap(true),
                PropertyFactory.iconIgnorePlacement(true),
            ),
        )
        add(
            SymbolLayer("$STOPS-labels", STOPS).withProperties(
                PropertyFactory.textField(Expression.get("label")),
                PropertyFactory.textFont(FONT),
                PropertyFactory.textSize(11f),
                // Above the pin (its tip is on the spot), where the vehicle marker does not
                // cover it; the gap follows the pin's size at each zoom.
                PropertyFactory.textOffset(
                    Expression.interpolate(
                        Expression.linear(), Expression.zoom(),
                        Expression.stop(10, Expression.literal(arrayOf<Any>(0f, -1.3f))),
                        Expression.stop(14, Expression.literal(arrayOf<Any>(0f, -1.6f))),
                        Expression.stop(17, Expression.literal(arrayOf<Any>(0f, -2.0f))),
                    ),
                ),
                PropertyFactory.textAnchor(Property.TEXT_ANCHOR_BOTTOM),
                PropertyFactory.textColor("#3730A3"),
                PropertyFactory.textHaloColor("#FFFFFF"),
                PropertyFactory.textHaloWidth(1.5f),
                PropertyFactory.textOptional(true),
            ).withFilter(Expression.not(longHalt)),
        )
        // Where the day's top speed was reached: a red dot, captioned above
        // (halt captions sit below their dots, so the two never collide).
        add(
            CircleLayer(TOP, TOP).withProperties(
                PropertyFactory.circleRadius(6f),
                PropertyFactory.circleColor("#DC2626"),
                PropertyFactory.circleStrokeColor("#FFFFFF"),
                PropertyFactory.circleStrokeWidth(2f),
            ),
        )
        add(
            SymbolLayer("$TOP-label", TOP).withProperties(
                PropertyFactory.textField(Expression.get("label")),
                PropertyFactory.textFont(FONT),
                PropertyFactory.textSize(12f),
                PropertyFactory.textOffset(arrayOf(0f, -1.1f)),
                PropertyFactory.textAnchor(Property.TEXT_ANCHOR_BOTTOM),
                PropertyFactory.textColor("#B91C1C"),
                PropertyFactory.textHaloColor("#FFFFFF"),
                PropertyFactory.textHaloWidth(1.5f),
                PropertyFactory.textAllowOverlap(true),
            ),
        )
    }

    /** A geofence being drawn: its outline and fill, and its corners. */
    fun addFence(style: Style) {
        style.addSource(GeoJsonSource(FENCE, FeatureCollection.fromFeatures(emptyList())))
        style.addSource(GeoJsonSource(FENCE_POINTS, FeatureCollection.fromFeatures(emptyList())))
        style.addLayer(
            FillLayer("$FENCE-fill", FENCE).withProperties(
                PropertyFactory.fillColor("#0369A1"),
                PropertyFactory.fillOpacity(0.18f),
            ),
        )
        style.addLayer(
            LineLayer("$FENCE-line", FENCE).withProperties(
                PropertyFactory.lineColor("#0369A1"),
                PropertyFactory.lineWidth(2.5f),
            ),
        )
        style.addLayer(
            CircleLayer(FENCE_POINTS, FENCE_POINTS).withProperties(
                PropertyFactory.circleRadius(6f),
                PropertyFactory.circleColor("#FFFFFF"),
                PropertyFactory.circleStrokeColor("#0369A1"),
                PropertyFactory.circleStrokeWidth(2.5f),
            ),
        )
    }

    /** `ring`: the outline (closed or not); `corners`: points to mark. */
    fun setFence(style: Style, ring: List<LatLng>, corners: List<LatLng>) {
        val shape = when {
            ring.size >= 3 -> {
                val points = (ring + ring.first()).map { Point.fromLngLat(it.longitude, it.latitude) }
                listOf(Feature.fromGeometry(Polygon.fromLngLats(listOf(points))))
            }
            ring.size == 2 -> listOf(Feature.fromGeometry(LineString.fromLngLats(ring.map { Point.fromLngLat(it.longitude, it.latitude) })))
            else -> emptyList()
        }
        source(style, FENCE)?.setGeoJson(FeatureCollection.fromFeatures(shape))
        val marks = corners.map { Feature.fromGeometry(Point.fromLngLat(it.longitude, it.latitude)) }
        source(style, FENCE_POINTS)?.setGeoJson(FeatureCollection.fromFeatures(marks))
    }

    /** A circle as a 72-sided ring, for drawing. */
    fun circleRing(center: LatLng, radiusM: Double): List<LatLng> {
        val r = 6_371_000.0
        val lat = Math.toRadians(center.latitude)
        val lng = Math.toRadians(center.longitude)
        val d = radiusM / r
        return (0 until 72).map { i ->
            val bearing = Math.toRadians(i * 5.0)
            val lat2 = Math.asin(Math.sin(lat) * Math.cos(d) + Math.cos(lat) * Math.sin(d) * Math.cos(bearing))
            val lng2 = lng + Math.atan2(Math.sin(bearing) * Math.sin(d) * Math.cos(lat), Math.cos(d) - Math.sin(lat) * Math.sin(lat2))
            LatLng(Math.toDegrees(lat2), Math.toDegrees(lng2))
        }
    }

    /**
     * A source of `style`, or null once that style is stale. MapLibre throws
     * if anything touches a style after a newer one started loading (a basemap
     * or dark-mode switch, a style reload); a screen's pending update to the
     * old one must be dropped, not crash the app -- the next style gets its
     * own update from onReady.
     */
    private fun source(style: Style, id: String): GeoJsonSource? =
        if (!style.isFullyLoaded) null else runCatching { style.getSourceAs<GeoJsonSource>(id) }.getOrNull()

    data class VehicleMarker(
        val id: String,
        val label: String,
        val lat: Double,
        val lng: Double,
        val bearing: Double?,
        val moving: Boolean,
        val status: DeviceStatus,
        val vehicleType: String = "car",
        /** "42 km/h" while it moves, else empty (nothing is drawn). */
        val speedText: String = "",
    )

    /** One frame of the moving vehicles' blue pulse; `phase` runs 0..1 and repeats. */
    fun pulse(style: Style, phase: Float) {
        runCatching { style.getLayerAs<CircleLayer>(PULSE) }.getOrNull()?.setProperties(
            PropertyFactory.circleRadius(12f + 24f * phase),
            PropertyFactory.circleOpacity(0.45f * (1f - phase)),
        )
        runCatching { style.getLayerAs<CircleLayer>(PULSE_HALT) }.getOrNull()?.setProperties(
            PropertyFactory.circleRadius(10f + 18f * phase),
            PropertyFactory.circleOpacity(0.35f * (1f - phase)),
        )
    }

    /** False when the style is not ready for it (yet): the caller tries again. */
    fun setVehicles(style: Style, markers: List<VehicleMarker>): Boolean {
        val vehicles = source(style, VEHICLES) ?: return false
        val previous = vehicleFeatures[style].orEmpty()
        var changed = previous.size != markers.size
        val next = LinkedHashMap<String, Pair<VehicleMarker, Feature>>(markers.size)
        val features = markers.map { marker ->
            val cached = previous[marker.id]
            val feature = if (cached?.first == marker) {
                cached.second
            } else {
                changed = true
                Feature.fromGeometry(Point.fromLngLat(marker.lng, marker.lat)).apply {
                    addStringProperty("id", marker.id)
                    addStringProperty("label", marker.label)
                    addStringProperty("icon", iconFor(marker.moving && marker.bearing != null, marker.status))
                    addNumberProperty("bearing", marker.bearing ?: 0.0)
                    addStringProperty("vtype", marker.vehicleType)
                    addBooleanProperty("live", marker.status == DeviceStatus.LIVE)
                    addStringProperty("speed", marker.speedText)
                }
            }
            next[marker.id] = marker to feature
            feature
        }
        if (changed) vehicles.setGeoJson(FeatureCollection.fromFeatures(features))
        vehicleFeatures[style] = next
        return true
    }

    /**
     * One vehicle where an event happened, drawn as the vehicle itself over
     * its status halo -- the popups for a halt, a geofence crossing and a
     * notification (needs addVehicles). `parked` uses the amber halo.
     */
    fun setVehicleHere(
        style: Style,
        label: String,
        vehicleType: String,
        lat: Double,
        lng: Double,
        parked: Boolean,
        bearing: Double? = null,
    ) {
        setVehicles(
            style,
            listOf(
                VehicleMarker(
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

    /**
     * Draws the route speed-coloured (SpeedBands: blue, light red, full red); [speedLimitKmh] set
     * starts full red above that limit. Each stretch is thinned, so a 500 km day stays smooth.
     */
    fun setRoute(
        style: Style,
        route: List<Fix>,
        stops: List<Stop>,
        haltRadiusM: Double = HALT_CLUSTER_NEAR_M,
        speedLimitKmh: Int? = null,
        roadPaths: Map<String, List<List<Double>>> = emptyMap(),
    ) {
        if (routeSnapshots[style] == Triple(route, stops, speedLimitKmh) to roadPaths) return
        // One solid line per stretch the tracker reported through; the breaks between
        // them are the dashed gap connectors.
        val breaks = gapIndices(route)
        val stretches = ArrayList<List<SpeedBands.Run>>()
        var from = 0
        (breaks + route.size).forEach { end ->
            if (end - from >= 2) {
                val stretch = route.subList(from, end)
                stretches += SpeedBands.runs(stretch, speedLimitKmh)
            }
            from = end
        }
        fun points(fixes: List<Fix>) = fixes.map { Point.fromLngLat(it.longitude, it.latitude) }
        val segments = stretches.map { points(SpeedBands.join(it)) }
        val line = if (segments.isEmpty()) emptyList() else listOf(Feature.fromGeometry(MultiLineString.fromLngLats(segments)))
        source(style, ROUTE)?.setGeoJson(FeatureCollection.fromFeatures(line))
        val runs = stretches.flatten().map { run ->
            Feature.fromGeometry(LineString.fromLngLats(points(run.fixes))).apply {
                if (run.band >= 0) addStringProperty("color", SpeedBands.HEX[run.band])
            }
        }
        source(style, SPEED)?.setGeoJson(FeatureCollection.fromFeatures(runs))
        // Where `GET /road-paths` found the likely road, the gap is drawn faintly along it
        // (ROAD_GAPS) instead of as a straight dashed connector.
        val (alongRoad, straight) = breaks.partition { roadPaths.containsKey(gapKey(route[it - 1], route[it])) }
        val roads = alongRoad.map { i ->
            val road = roadPaths.getValue(gapKey(route[i - 1], route[i]))
            Feature.fromGeometry(LineString.fromLngLats(road.map { Point.fromLngLat(it[1], it[0]) }))
        }
        source(style, ROAD_GAPS)?.setGeoJson(FeatureCollection.fromFeatures(roads))
        val connectors = straight.map { i ->
            Feature.fromGeometry(
                LineString.fromLngLats(
                    listOf(
                        Point.fromLngLat(route[i - 1].longitude, route[i - 1].latitude),
                        Point.fromLngLat(route[i].longitude, route[i].latitude),
                    ),
                ),
            )
        }
        source(style, GAPS)?.setGeoJson(FeatureCollection.fromFeatures(connectors))
        // Halts a few metres apart are one badge ("P × 3 · 6h 20m"); `members` lists the stops it stands for.
        val halts = clusterHalts(stops, haltRadiusM).map { cluster ->
            Feature.fromGeometry(Point.fromLngLat(cluster.lng, cluster.lat)).apply {
                val total = formatDurationMin(cluster.totalMinutes)
                // Every halt is the same small P pin, long and merged ones too, captioned above.
                addStringProperty("label", haltPinCaption(total, cluster.count))
                addStringProperty("capsule", haltBadgeText(total, cluster.count))
                addBooleanProperty("long", false)
                addNumberProperty("stop", cluster.longest)
                addStringProperty("members", cluster.members.joinToString(","))
            }
        }
        source(style, STOPS)?.setGeoJson(FeatureCollection.fromFeatures(halts))
        val ends = if (route.size >= 2) {
            listOf(route.first() to IMG_PIN_GREEN, route.last() to IMG_PIN_RED).map { (fix, pin) ->
                Feature.fromGeometry(Point.fromLngLat(fix.longitude, fix.latitude)).apply { addStringProperty("pin", pin) }
            }
        } else {
            emptyList()
        }
        source(style, ENDS)?.setGeoJson(FeatureCollection.fromFeatures(ends))
        routeSnapshots[style] = Triple(route, stops, speedLimitKmh) to roadPaths
    }

    /** The top-speed mark, or none when `fix` is null. */
    /** Every fix as a dot, `kept` marking the ones the route line was drawn through; empty hides them. */
    fun setAllPoints(style: Style, fixes: List<Fix>, kept: Set<Long>) {
        val features = fixes.map { fix ->
            Feature.fromGeometry(Point.fromLngLat(fix.longitude, fix.latitude)).apply {
                addBooleanProperty("kept", fix.id in kept)
            }
        }
        source(style, POINTS)?.setGeoJson(FeatureCollection.fromFeatures(features))
    }

    fun setTopSpeed(style: Style, fix: Fix?, label: String) = setMark(style, fix?.latitude, fix?.longitude, label)

    /** One labelled point on a day's map -- the top speed, or a geofence crossing; none for nulls. */
    fun setMark(style: Style, lat: Double?, lng: Double?, label: String) {
        val features = if (lat == null || lng == null) {
            emptyList()
        } else {
            listOf(
                Feature.fromGeometry(Point.fromLngLat(lng, lat)).apply {
                    addStringProperty("label", label)
                },
            )
        }
        source(style, TOP)?.setGeoJson(FeatureCollection.fromFeatures(features))
    }

    /** The replay marker's disc: green with its heading pointer, one colour throughout. */
    fun replayHalo(density: Float): Bitmap = halo(density, MOVING_GREEN, pointer = true)

    /** The artwork for a vehicle type (res/drawable-nodpi), a car if unknown. */
    fun vehicleArt(type: String): Int = VEHICLE_ART[type] ?: R.drawable.veh_car

    /**
     * Frame these points; one point (or none) zooms to street level instead.
     * The padding shrinks to fit a small map (a phone with big fonts leaves
     * the map short), and a camera MapLibre cannot compute falls back to the
     * points' centre -- framing must never be what brings the app down.
     */
    /**
     * Returns false when the points could not really be framed yet: none, or the map not laid out
     * (no size, so only a guess at the centre was made). A screen that must show its vehicles tries
     * again shortly instead of taking the guess as done.
     */
    fun fit(map: MapLibreMap, points: List<LatLng>, paddingPx: Int, animate: Boolean = false): Boolean {
        val distinct = points.distinct()
        var exact = true
        val update = when {
            distinct.isEmpty() -> return false
            distinct.size == 1 -> CameraUpdateFactory.newLatLngZoom(distinct[0], 15.0)
            else -> {
                val bounds = LatLngBounds.Builder().includes(distinct).build()
                val (w, h) = map.width to map.height
                val pad = if (w > 0 && h > 0) minOf(paddingPx, (minOf(w, h) / 4f).toInt()) else 0
                val camera = runCatching { map.getCameraForLatLngBounds(bounds, intArrayOf(pad, pad, pad, pad)) }.getOrNull()
                val zoom = camera?.zoom
                if (camera == null || zoom == null || zoom.isNaN() || zoom.isInfinite() || w <= 0 || h <= 0) {
                    exact = false
                    CameraUpdateFactory.newLatLngZoom(bounds.center, 13.0)
                } else {
                    CameraUpdateFactory.newCameraPosition(camera)
                }
            }
        }
        if (animate) map.animateCamera(update, 500) else map.moveCamera(update)
        return exact
    }

    private fun iconFor(moving: Boolean, status: DeviceStatus): String = when {
        status == DeviceStatus.OFFLINE -> IMG_OFFLINE
        moving -> IMG_MOVING
        else -> IMG_PARKED
    }

    /**
     * The status halo under a vehicle: a soft disc ringed in the status colour,
     * and when moving, an arrowhead just ahead of the nose (the layer turns it
     * with the heading).
     */
    /**
     * The route's direction mark, pointing along the line (to the right, as line-placed symbols are
     * drawn): a small filled white arrowhead with a dark blue edge. White on the blue route reads at
     * a glance; the old blue outline chevron vanished into the line.
     */
    internal fun arrow(density: Float): Bitmap {
        val size = (12 * density).toInt()
        val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        val head = Path().apply {
            moveTo(3f * density, 2.5f * density)
            lineTo(9.5f * density, 6f * density)
            lineTo(3f * density, 9.5f * density)
            lineTo(4.8f * density, 6f * density)
            close()
        }
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { strokeJoin = Paint.Join.ROUND }
        paint.style = Paint.Style.FILL
        paint.color = 0xFFFFFFFF.toInt()
        canvas.drawPath(head, paint)
        paint.style = Paint.Style.STROKE
        paint.color = 0xFF0C4A6E.toInt()
        paint.strokeWidth = 1f * density
        canvas.drawPath(head, paint)
        return bitmap
    }

    /** The long halt's capsule: the pin's blue with a white rim; its text is drawn over it by the layer. */
    internal fun parkingCapsule(density: Float): Bitmap {
        val w = (44 * density).toInt()
        val h = (22 * density).toInt()
        val bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        val inset = 1f * density
        val box = android.graphics.RectF(inset, inset, w - inset, h - inset)
        val radius = (h - 2 * inset) / 2f
        val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        paint.color = 0xFF0A5CFF.toInt()
        canvas.drawRoundRect(box, radius, radius, paint)
        paint.style = Paint.Style.STROKE
        paint.strokeWidth = 1.5f * density
        paint.color = 0xFFFFFFFF.toInt()
        canvas.drawRoundRect(box, radius, radius, paint)
        return bitmap
    }

    /**
     * The halt marker: a bright blue map pin (light at the top, deeper blue
     * below) holding a white ring and a slate disc with a bold white P, the
     * tip at the bottom on the spot.
     */
    internal fun parkingPin(density: Float): Bitmap {
        val w = (36 * density).toInt()
        val h = (46 * density).toInt()
        val bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        val cx = w / 2f
        val r = 16f * density
        val cy = r + 1.5f * density
        val drop = Path().apply {
            moveTo(cx, h - 1f * density)
            lineTo(cx - r * 0.87f, cy + r * 0.5f)
            arcTo(android.graphics.RectF(cx - r, cy - r, cx + r, cy + r), 150f, 240f)
            close()
        }
        val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        paint.shader = android.graphics.LinearGradient(
            0f, 0f, 0f, h.toFloat(), 0xFF00C2FF.toInt(), 0xFF0A5CFF.toInt(), android.graphics.Shader.TileMode.CLAMP,
        )
        canvas.drawPath(drop, paint)
        paint.shader = null
        paint.style = Paint.Style.STROKE
        paint.strokeWidth = 1.2f * density
        paint.color = 0xFFE5E7EB.toInt()
        canvas.drawPath(drop, paint)
        paint.style = Paint.Style.FILL
        paint.color = 0xFFFFFFFF.toInt()
        canvas.drawCircle(cx, cy, 11f * density, paint)
        paint.color = 0xFF34699A.toInt()
        canvas.drawCircle(cx, cy, 8.6f * density, paint)
        paint.color = 0xFFFFFFFF.toInt()
        paint.textAlign = Paint.Align.CENTER
        paint.typeface = android.graphics.Typeface.create(android.graphics.Typeface.DEFAULT, android.graphics.Typeface.BOLD)
        paint.textSize = 14f * density
        canvas.drawText("P", cx, cy - (paint.ascent() + paint.descent()) / 2f, paint)
        return bitmap
    }

    /** A Google-style teardrop pin: coloured head, white rim and centre dot, tip at the bottom. */
    internal fun pin(density: Float, color: Int): Bitmap {
        val w = (24 * density).toInt()
        val h = (32 * density).toInt()
        val bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        val cx = w / 2f
        val r = 10f * density
        val cy = r + 1.5f * density
        val drop = Path().apply {
            moveTo(cx, h - 1f * density)
            lineTo(cx - r * 0.87f, cy + r * 0.5f)
            arcTo(android.graphics.RectF(cx - r, cy - r, cx + r, cy + r), 150f, 240f)
            close()
        }
        val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        paint.color = color
        canvas.drawPath(drop, paint)
        paint.style = Paint.Style.STROKE
        paint.strokeWidth = 1.6f * density
        paint.strokeJoin = Paint.Join.ROUND
        paint.color = 0xFFFFFFFF.toInt()
        canvas.drawPath(drop, paint)
        paint.style = Paint.Style.FILL
        canvas.drawCircle(cx, cy, 3.6f * density, paint)
        return bitmap
    }

    /**
     * The web marker's look: no disc, just the heading caret above the
     * vehicle in its status colour with a white rim -- and nothing at all
     * (a transparent image) when there is no heading to show.
     */
    internal fun halo(density: Float, color: Int, pointer: Boolean): Bitmap {
        val size = (44 * density).toInt()
        val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        if (!pointer) return bitmap
        val canvas = Canvas(bitmap)
        val c = size / 2f
        val caret = Path().apply {
            moveTo(c, 1f * density)
            lineTo(c + 6 * density, 10 * density)
            lineTo(c - 6 * density, 10 * density)
            close()
        }
        val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        paint.style = Paint.Style.STROKE
        paint.strokeWidth = 2.4f * density
        paint.strokeJoin = Paint.Join.ROUND
        paint.color = 0xFFFFFFFF.toInt()
        canvas.drawPath(caret, paint)
        paint.style = Paint.Style.FILL
        paint.color = color
        canvas.drawPath(caret, paint)
        return bitmap
    }

    /** The vehicle with a thin white outline, as on the web map. */
    internal fun outlined(art: Bitmap, density: Float): Bitmap {
        val pad = (2 * density).toInt()
        val out = Bitmap.createBitmap(art.width + 2 * pad, art.height + 2 * pad, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(out)
        val white = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            colorFilter = android.graphics.PorterDuffColorFilter(0xFFFFFFFF.toInt(), android.graphics.PorterDuff.Mode.SRC_IN)
        }
        val r = 1.2f * density
        for (k in 0 until 12) {
            val a = k * Math.PI / 6
            canvas.drawBitmap(art, pad + (r * Math.cos(a)).toFloat(), pad + (r * Math.sin(a)).toFloat(), white)
        }
        canvas.drawBitmap(art, pad.toFloat(), pad.toFloat(), null)
        return out
    }
}
