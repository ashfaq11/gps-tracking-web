package com.gpstracking.nativeapp.ui.map

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import com.gpstracking.core.DeviceStatus
import com.gpstracking.core.Fix
import com.gpstracking.core.Stop
import com.gpstracking.core.VEHICLE_GLYPHS
import com.gpstracking.core.formatDurationMin
import org.maplibre.android.camera.CameraUpdateFactory
import org.maplibre.android.geometry.LatLng
import org.maplibre.android.geometry.LatLngBounds
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.maps.Style
import org.maplibre.android.style.expressions.Expression
import org.maplibre.android.style.layers.CircleLayer
import org.maplibre.android.style.layers.FillLayer
import org.maplibre.android.style.layers.LineLayer
import org.maplibre.android.style.layers.Property
import org.maplibre.android.style.layers.PropertyFactory
import org.maplibre.android.style.layers.SymbolLayer
import org.maplibre.android.style.sources.GeoJsonSource
import org.maplibre.geojson.Feature
import org.maplibre.geojson.FeatureCollection
import org.maplibre.geojson.LineString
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
    const val HEAD = "head"
    const val TOP = "top-speed"
    const val FENCE = "fence"
    const val FENCE_POINTS = "fence-points"

    private const val IMG_MOVING = "veh-moving"
    private const val IMG_PARKED = "veh-parked"
    private const val IMG_OFFLINE = "veh-offline"
    private val FONT = arrayOf("Noto Sans Regular")

    /**
     * Marker images: a status-coloured disc (with a heading pointer when
     * moving) that turns with the vehicle, and on top of it, upright, the
     * vehicle type each owner picked (car, bike, auto, van, truck, bus).
     */
    fun addImages(context: Context, style: Style) {
        val density = context.resources.displayMetrics.density
        style.addImage(IMG_MOVING, marker(density, 0xFF0369A1.toInt(), pointer = true))
        style.addImage(IMG_PARKED, marker(density, 0xFF4F46E5.toInt(), pointer = false))
        style.addImage(IMG_OFFLINE, marker(density, 0xFF94A3B8.toInt(), pointer = false))
        VEHICLE_GLYPHS.forEach { (type, emoji) -> style.addImage("glyph-$type", glyph(density, emoji)) }
    }

    /** The upright vehicle-type layer drawn over a rotating marker layer. */
    private fun glyphLayer(id: String, source: String) =
        SymbolLayer(id, source).withProperties(
            PropertyFactory.iconImage(Expression.concat(Expression.literal("glyph-"), Expression.get("vtype"))),
            PropertyFactory.iconAllowOverlap(true),
            PropertyFactory.iconIgnorePlacement(true),
        )

    /** All vehicles, labelled -- the live map. */
    fun addVehicles(style: Style) {
        style.addSource(GeoJsonSource(VEHICLES, FeatureCollection.fromFeatures(emptyList())))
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
                PropertyFactory.textOffset(arrayOf(0f, 1.4f)),
                PropertyFactory.textAnchor(Property.TEXT_ANCHOR_TOP),
                PropertyFactory.textColor("#0F172A"),
                PropertyFactory.textHaloColor("#FFFFFF"),
                PropertyFactory.textHaloWidth(1.5f),
                PropertyFactory.textOptional(true),
            ),
        )
        style.addLayer(glyphLayer("$VEHICLES-glyph", VEHICLES))
    }

    /** A day's route, its halts, its top speed, and the replay marker -- the vehicle page. */
    fun addDay(style: Style) {
        style.addSource(GeoJsonSource(ROUTE, FeatureCollection.fromFeatures(emptyList())))
        style.addSource(GeoJsonSource(STOPS, FeatureCollection.fromFeatures(emptyList())))
        style.addSource(GeoJsonSource(TOP, FeatureCollection.fromFeatures(emptyList())))
        style.addSource(GeoJsonSource(HEAD, FeatureCollection.fromFeatures(emptyList())))
        style.addLayer(
            LineLayer("$ROUTE-casing", ROUTE).withProperties(
                PropertyFactory.lineColor("#FFFFFF"),
                PropertyFactory.lineWidth(7f),
                PropertyFactory.lineCap(Property.LINE_CAP_ROUND),
                PropertyFactory.lineJoin(Property.LINE_JOIN_ROUND),
            ),
        )
        style.addLayer(
            LineLayer(ROUTE, ROUTE).withProperties(
                PropertyFactory.lineColor("#0369A1"),
                PropertyFactory.lineWidth(4f),
                PropertyFactory.lineCap(Property.LINE_CAP_ROUND),
                PropertyFactory.lineJoin(Property.LINE_JOIN_ROUND),
            ),
        )
        style.addLayer(
            CircleLayer(STOPS, STOPS).withProperties(
                PropertyFactory.circleRadius(6f),
                PropertyFactory.circleColor("#4F46E5"),
                PropertyFactory.circleStrokeColor("#FFFFFF"),
                PropertyFactory.circleStrokeWidth(2f),
            ),
        )
        style.addLayer(
            SymbolLayer("$STOPS-labels", STOPS).withProperties(
                PropertyFactory.textField(Expression.get("label")),
                PropertyFactory.textFont(FONT),
                PropertyFactory.textSize(11f),
                PropertyFactory.textOffset(arrayOf(0f, 1.1f)),
                PropertyFactory.textAnchor(Property.TEXT_ANCHOR_TOP),
                PropertyFactory.textColor("#3730A3"),
                PropertyFactory.textHaloColor("#FFFFFF"),
                PropertyFactory.textHaloWidth(1.5f),
                PropertyFactory.textOptional(true),
            ),
        )
        // Where the day's top speed was reached: a red dot, captioned above
        // (halt captions sit below their dots, so the two never collide).
        style.addLayer(
            CircleLayer(TOP, TOP).withProperties(
                PropertyFactory.circleRadius(6f),
                PropertyFactory.circleColor("#DC2626"),
                PropertyFactory.circleStrokeColor("#FFFFFF"),
                PropertyFactory.circleStrokeWidth(2f),
            ),
        )
        style.addLayer(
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
        style.addLayer(
            SymbolLayer(HEAD, HEAD).withProperties(
                PropertyFactory.iconImage(Expression.get("icon")),
                PropertyFactory.iconRotate(Expression.get("bearing")),
                PropertyFactory.iconRotationAlignment(Property.ICON_ROTATION_ALIGNMENT_MAP),
                PropertyFactory.iconAllowOverlap(true),
                PropertyFactory.iconIgnorePlacement(true),
            ),
        )
        style.addLayer(glyphLayer("$HEAD-glyph", HEAD))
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
    )

    fun setVehicles(style: Style, markers: List<VehicleMarker>) {
        val features = markers.map { m ->
            Feature.fromGeometry(Point.fromLngLat(m.lng, m.lat)).apply {
                addStringProperty("id", m.id)
                addStringProperty("label", m.label)
                addStringProperty("icon", iconFor(m.moving && m.bearing != null, m.status))
                addNumberProperty("bearing", if (m.moving) m.bearing ?: 0.0 else 0.0)
                addStringProperty("vtype", m.vehicleType)
            }
        }
        source(style, VEHICLES)?.setGeoJson(FeatureCollection.fromFeatures(features))
    }

    fun setRoute(style: Style, route: List<Fix>, stops: List<Stop>) {
        val line = if (route.size >= 2) {
            listOf(Feature.fromGeometry(LineString.fromLngLats(route.map { Point.fromLngLat(it.longitude, it.latitude) })))
        } else {
            emptyList()
        }
        source(style, ROUTE)?.setGeoJson(FeatureCollection.fromFeatures(line))
        val halts = stops.withIndex().filter { it.value.isHalt }.map { (index, stop) ->
            Feature.fromGeometry(Point.fromLngLat(stop.midpoint.longitude, stop.midpoint.latitude)).apply {
                addStringProperty("label", formatDurationMin(stop.minutes))
                addNumberProperty("stop", index)
            }
        }
        source(style, STOPS)?.setGeoJson(FeatureCollection.fromFeatures(halts))
    }

    /** The top-speed mark, or none when `fix` is null. */
    fun setTopSpeed(style: Style, fix: Fix?, label: String) {
        val features = if (fix == null) {
            emptyList()
        } else {
            listOf(
                Feature.fromGeometry(Point.fromLngLat(fix.longitude, fix.latitude)).apply {
                    addStringProperty("label", label)
                },
            )
        }
        source(style, TOP)?.setGeoJson(FeatureCollection.fromFeatures(features))
    }

    fun setHead(style: Style, lat: Double?, lng: Double?, bearing: Double?, moving: Boolean, vehicleType: String = "car") {
        val features = if (lat == null || lng == null) {
            emptyList()
        } else {
            listOf(
                Feature.fromGeometry(Point.fromLngLat(lng, lat)).apply {
                    addStringProperty("icon", if (moving && bearing != null) IMG_MOVING else IMG_PARKED)
                    addNumberProperty("bearing", if (moving) bearing ?: 0.0 else 0.0)
                    addStringProperty("vtype", vehicleType)
                },
            )
        }
        source(style, HEAD)?.setGeoJson(FeatureCollection.fromFeatures(features))
    }

    /**
     * Frame these points; one point (or none) zooms to street level instead.
     * The padding shrinks to fit a small map (a phone with big fonts leaves
     * the map short), and a camera MapLibre cannot compute falls back to the
     * points' centre -- framing must never be what brings the app down.
     */
    fun fit(map: MapLibreMap, points: List<LatLng>, paddingPx: Int, animate: Boolean = false) {
        val distinct = points.distinct()
        val update = when {
            distinct.isEmpty() -> return
            distinct.size == 1 -> CameraUpdateFactory.newLatLngZoom(distinct[0], 15.0)
            else -> {
                val bounds = LatLngBounds.Builder().includes(distinct).build()
                val (w, h) = map.width to map.height
                val pad = if (w > 0 && h > 0) minOf(paddingPx, (minOf(w, h) / 4f).toInt()) else 0
                val camera = runCatching { map.getCameraForLatLngBounds(bounds, intArrayOf(pad, pad, pad, pad)) }.getOrNull()
                val zoom = camera?.zoom
                if (camera == null || zoom == null || zoom.isNaN() || zoom.isInfinite() || w <= 0 || h <= 0) {
                    CameraUpdateFactory.newLatLngZoom(bounds.center, 13.0)
                } else {
                    CameraUpdateFactory.newCameraPosition(camera)
                }
            }
        }
        if (animate) map.animateCamera(update, 500) else map.moveCamera(update)
    }

    private fun iconFor(moving: Boolean, status: DeviceStatus): String = when {
        status == DeviceStatus.OFFLINE -> IMG_OFFLINE
        moving -> IMG_MOVING
        else -> IMG_PARKED
    }

    /** A status-coloured ring around a white centre (room for the type glyph); a pointer shows heading. */
    private fun marker(density: Float, color: Int, pointer: Boolean): Bitmap {
        val size = (34 * density).toInt()
        val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        val c = size / 2f
        val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        if (pointer) {
            paint.color = color
            canvas.drawPath(
                Path().apply {
                    moveTo(c, 0f)
                    lineTo(c + 5 * density, 6 * density)
                    lineTo(c - 5 * density, 6 * density)
                    close()
                },
                paint,
            )
        }
        paint.color = 0xFFFFFFFF.toInt()
        canvas.drawCircle(c, c, 12.5f * density, paint)
        paint.color = color
        canvas.drawCircle(c, c, 11f * density, paint)
        paint.color = 0xFFFFFFFF.toInt()
        canvas.drawCircle(c, c, 8.5f * density, paint)
        return bitmap
    }

    /** One vehicle-type emoji, drawn small enough to sit inside the marker's white centre. */
    private fun glyph(density: Float, emoji: String): Bitmap {
        val size = (16 * density).toInt()
        val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            textSize = 12.5f * density
            textAlign = Paint.Align.CENTER
        }
        val y = size / 2f - (paint.descent() + paint.ascent()) / 2
        Canvas(bitmap).drawText(emoji, size / 2f, y, paint)
        return bitmap
    }
}
