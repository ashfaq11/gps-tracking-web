package com.gpstracking.core

/**
 * Plain-text reports for the share sheet (WhatsApp, SMS, email): one
 * vehicle's figures, or the whole fleet's for a period.
 */
fun vehicleReportText(label: String, period: String, trip: DeviceReport?, driving: DeviceDriving?): String = buildString {
    appendLine("$label — $period")
    if (trip == null && driving == null) {
        append("No trips in this period.")
        return@buildString
    }
    trip?.let { appendTrip(it) }
    driving?.let { d ->
        appendLine("Driving score: ${d.score?.toString() ?: "not enough driving"}")
        appendLine("Overspeed: ${formatDurationMin(d.overspeedMinutes)} · Sudden stops: ${d.suddenStops} · Sudden starts: ${d.suddenStarts}")
    }
}.trimEnd()

fun fleetReportText(period: String, report: TripReport, labelFor: (String) -> String): String = buildString {
    val t = report.totals
    appendLine("Trip report — $period")
    val top = t.maxSpeedKmh?.takeIf { it > 0 }?.let { " · top ${formatSpeed(it)}" }.orEmpty()
    appendLine("${t.devices} vehicle(s) · ${formatDistanceKm(t.distanceKm)} · running ${formatDurationMin(t.runningMinutes)}$top")
    report.devices.forEach { d ->
        appendLine()
        appendLine(labelFor(d.deviceId))
        appendTrip(d)
    }
}.trimEnd()

private fun StringBuilder.appendTrip(d: DeviceReport) {
    // No top speed for a vehicle that never moved -- "0 km/h" says nothing.
    val top = d.maxSpeedKmh?.takeIf { it > 0 }?.let { " · Top speed: ${formatSpeed(it)}" }.orEmpty()
    appendLine("Distance: ${formatDistanceKm(d.distanceKm)}$top")
    appendLine("Running: ${formatDurationMin(d.runningMinutes)} · Halts: ${d.haltCount} (${formatDurationMin(d.haltMinutes)})")
}
