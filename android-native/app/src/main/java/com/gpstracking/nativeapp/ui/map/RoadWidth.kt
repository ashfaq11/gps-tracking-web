package com.gpstracking.nativeapp.ui.map

import org.maplibre.android.maps.Style
import org.maplibre.android.style.expressions.Expression
import org.maplibre.android.style.layers.LineLayer
import org.maplibre.android.style.layers.PropertyFactory

/**
 * How much wider the vector base map draws its roads, by zoom: about 1.3-1.5x
 * at city zoom, up to 2x zoomed into streets. Raster (Leaflet) tiles are
 * pictures and keep their own roads.
 */
private val ROAD_FACTORS = listOf(10.0 to 1.2, 12.0 to 1.35, 13.0 to 1.5, 15.0 to 1.8, 16.0 to 2.0)

/** Lines left as the style draws them: rail, ferries, lifts and footpaths. */
private val SKIP = Regex("rail|ferry|aerialway|cable|path|pier|transit")

internal fun roadFactor(zoom: Double): Double {
    val (z0, f0) = ROAD_FACTORS.first()
    val (zn, fn) = ROAD_FACTORS.last()
    if (zoom <= z0) return f0
    if (zoom >= zn) return fn
    for (i in 1 until ROAD_FACTORS.size) {
        val (za, fa) = ROAD_FACTORS[i - 1]
        val (zb, fb) = ROAD_FACTORS[i]
        if (zoom <= zb) return fa + (fb - fa) * (zoom - za) / (zb - za)
    }
    return fn
}

/** Widens every road line (and its casing) of a vector style that just loaded. */
fun widenRoads(style: Style) {
    for (layer in style.layers) {
        if (layer !is LineLayer || layer.sourceLayer != "transportation" || SKIP.containsMatchIn(layer.id)) continue
        try {
            val width = layer.lineWidth
            val json = when {
                width.isExpression -> width.expression?.let { widenJson(it.toArray()) }
                width.value != null -> constantJson(width.value!!.toDouble())
                else -> null
            } ?: continue
            layer.setProperties(PropertyFactory.lineWidth(Expression.raw(json)))
        } catch (_: Exception) {
            // One odd layer must not stop the rest, or the map.
        }
    }
}

/** The widened expression as JSON, or null when the width is not a zoom curve. */
internal fun widenJson(expr: Array<*>): String? {
    if (expr.size < 5 || expr[0] != "interpolate") return null
    val input = expr[2] as? Array<*> ?: return null
    if (input.firstOrNull() != "zoom") return null
    val parts = mutableListOf(json(expr[0]), json(expr[1]), json(expr[2]))
    var i = 3
    while (i + 1 < expr.size) {
        val zoom = (expr[i] as? Number)?.toDouble() ?: return null
        val factor = roadFactor(zoom)
        val value = expr[i + 1]
        parts += num(zoom)
        parts += if (value is Number) num(value.toDouble() * factor) else "[\"*\",${json(value)},${num(factor)}]"
        i += 2
    }
    return parts.joinToString(",", "[", "]")
}

private fun constantJson(width: Double): String =
    ROAD_FACTORS.joinToString(",", "[\"interpolate\",[\"linear\"],[\"zoom\"],", "]") { (z, f) -> "${num(z)},${num(width * f)}" }

private fun num(value: Double): String =
    if (value == Math.floor(value) && !value.isInfinite()) value.toLong().toString() else "%.3f".format(java.util.Locale.ROOT, value)

private fun json(value: Any?): String = when (value) {
    null -> "null"
    is Array<*> -> value.joinToString(",", "[", "]") { json(it) }
    is Number -> num(value.toDouble())
    is Boolean -> value.toString()
    is Expression -> json(value.toArray())
    else -> "\"" + value.toString().replace("\\", "\\\\").replace("\"", "\\\"") + "\""
}
