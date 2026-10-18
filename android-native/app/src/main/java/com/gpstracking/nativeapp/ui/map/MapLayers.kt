package com.gpstracking.nativeapp.ui.map

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import com.gpstracking.core.DeviceStatus
import com.gpstracking.core.Fix
import com.gpstracking.core.Stop
import com.gpstracking.core.formatDurationMin
import org.maplibre.android.camera.CameraUpdateFactory
import org.maplibre.android.geometry.LatLng
import org.maplibre.android.geometry.LatLngBounds
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.maps.Style
import org.maplibre.android.style.expressions.Expression
import org.maplibre.android.style.layers.CircleLayer
import org.maplibre.android.style.layers.LineLayer
import org.maplibre.android.style.layers.Property
import org.maplibre.android.style.layers.PropertyFactory
import org.maplibre.android.style.layers.SymbolLayer
import org.maplibre.android.style.sources.GeoJsonSource
import org.maplibre.geojson.Feature
import org.maplibre.geojson.FeatureCollection
import org.maplibre.geojson.LineString
import org.maplibre.geojson.Point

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

    private const val IMG_MOVING = "veh-moving"
    private const val IMG_PARKED = "veh-parked"
    private const val IMG_OFFLINE = "veh-offline"
    private val FONT = arrayOf("Noto Sans Regular")

    /** Marker images: a heading arrow when moving, a disc when parked. */
    fun addImages(context: Context, style: Style) {
        val density = context.resources.displayMetrics.density
        style.addImage(IMG_MOVING, arrow(density, 0xFF0369A1.toInt()))
        style.addImage(IMG_PARKED, disc(density, 0xFF4F46E5.toInt()))
        style.addImage(IMG_OFFLINE, disc(density, 0xFF94A3B8.toInt()))
    }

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
                PropertyFactory.textSize(12f),
                PropertyFactory.textOffset(arrayOf(0f, 1.5f)),
                PropertyFactory.textAnchor(Property.TEXT_ANCHOR_TOP),
                PropertyFactory.textColor("#0F172A"),
                PropertyFactory.textHaloColor("#FFFFFF"),
                PropertyFactory.textHaloWidth(1.5f),
                PropertyFactory.textOptional(true),
            ),
        )
    }

    /** A day's route, its halts, and the replay marker -- the vehicle page. */
    fun addDay(style: Style) {
        style.addSource(GeoJsonSource(ROUTE, FeatureCollection.fromFeatures(emptyList())))
        style.addSource(GeoJsonSource(STOPS, FeatureCollection.fromFeatures(emptyList())))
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
        style.addLayer(
            SymbolLayer(HEAD, HEAD).withProperties(
                PropertyFactory.iconImage(Expression.get("icon")),
                PropertyFactory.iconRotate(Expression.get("bearing")),
                PropertyFactory.iconRotationAlignment(Property.ICON_ROTATION_ALIGNMENT_MAP),
                PropertyFactory.iconAllowOverlap(true),
                PropertyFactory.iconIgnorePlacement(true),
            ),
        )
    }

    data class VehicleMarker(
        val id: String,
        val label: String,
        val lat: Double,
        val lng: Double,
        val bearing: Double?,
        val moving: Boolean,
        val status: DeviceStatus,
    )

    fun setVehicles(style: Style, markers: List<VehicleMarker>) {
        val features = markers.map { m ->
            Feature.fromGeometry(Point.fromLngLat(m.lng, m.lat)).apply {
                addStringProperty("id", m.id)
                addStringProperty("label", m.label)
                addStringProperty("icon", iconFor(m.moving && m.bearing != null, m.status))
                addNumberProperty("bearing", if (m.moving) m.bearing ?: 0.0 else 0.0)
            }
        }
        style.getSourceAs<GeoJsonSource>(VEHICLES)?.setGeoJson(FeatureCollection.fromFeatures(features))
    }

    fun setRoute(style: Style, route: List<Fix>, stops: List<Stop>) {
        val line = if (route.size >= 2) {
            listOf(Feature.fromGeometry(LineString.fromLngLats(route.map { Point.fromLngLat(it.longitude, it.latitude) })))
        } else {
            emptyList()
        }
        style.getSourceAs<GeoJsonSource>(ROUTE)?.setGeoJson(FeatureCollection.fromFeatures(line))
        val halts = stops.filter { it.isHalt }.map { stop ->
            Feature.fromGeometry(Point.fromLngLat(stop.midpoint.longitude, stop.midpoint.latitude)).apply {
                addStringProperty("label", formatDurationMin(stop.minutes))
            }
        }
        style.getSourceAs<GeoJsonSource>(STOPS)?.setGeoJson(FeatureCollection.fromFeatures(halts))
    }

    fun setHead(style: Style, lat: Double?, lng: Double?, bearing: Double?, moving: Boolean) {
        val features = if (lat == null || lng == null) {
            emptyList()
        } else {
            listOf(
                Feature.fromGeometry(Point.fromLngLat(lng, lat)).apply {
                    addStringProperty("icon", if (moving && bearing != null) IMG_MOVING else IMG_PARKED)
                    addNumberProperty("bearing", if (moving) bearing ?: 0.0 else 0.0)
                },
            )
        }
        style.getSourceAs<GeoJsonSource>(HEAD)?.setGeoJson(FeatureCollection.fromFeatures(features))
    }

    /** Frame these points; one point (or none) zooms to street level instead. */
    fun fit(map: MapLibreMap, points: List<LatLng>, paddingPx: Int, animate: Boolean = false) {
        val distinct = points.distinct()
        val update = when {
            distinct.isEmpty() -> return
            distinct.size == 1 -> CameraUpdateFactory.newLatLngZoom(distinct[0], 15.0)
            else -> CameraUpdateFactory.newLatLngBounds(LatLngBounds.Builder().includes(distinct).build(), paddingPx)
        }
        if (animate) map.animateCamera(update, 500) else map.moveCamera(update)
    }

    private fun iconFor(moving: Boolean, status: DeviceStatus): String = when {
        status == DeviceStatus.OFFLINE -> IMG_OFFLINE
        moving -> IMG_MOVING
        else -> IMG_PARKED
    }

    /** A navigation arrow in a white-ringed disc, pointing up (north) at 0°. */
    private fun arrow(density: Float, color: Int): Bitmap {
        val size = (34 * density).toInt()
        val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        val c = size / 2f
        val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        paint.color = 0xFFFFFFFF.toInt()
        canvas.drawCircle(c, c, c, paint)
        paint.color = color
        canvas.drawCircle(c, c, c - 2.5f * density, paint)
        paint.color = 0xFFFFFFFF.toInt()
        val path = Path().apply {
            moveTo(c, c - 9 * density)
            lineTo(c + 7 * density, c + 8 * density)
            lineTo(c, c + 4 * density)
            lineTo(c - 7 * density, c + 8 * density)
            close()
        }
        canvas.drawPath(path, paint)
        return bitmap
    }

    /** A parked vehicle: a disc with a white centre. */
    private fun disc(density: Float, color: Int): Bitmap {
        val size = (26 * density).toInt()
        val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        val c = size / 2f
        val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        paint.color = 0xFFFFFFFF.toInt()
        canvas.drawCircle(c, c, c, paint)
        paint.color = color
        canvas.drawCircle(c, c, c - 2.5f * density, paint)
        paint.color = 0xFFFFFFFF.toInt()
        canvas.drawCircle(c, c, 3.5f * density, paint)
        return bitmap
    }
}
