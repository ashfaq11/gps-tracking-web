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
    appendLine("${t.devices} vehicle(s) · ${formatDistanceKm(t.distanceKm)} · running ${formatDurationMin(t.runningMinutes)} · top ${formatSpeed(t.maxSpeedKmh)}")
    report.devices.forEach { d ->
        appendLine()
        appendLine(labelFor(d.deviceId))
        appendTrip(d)
    }
}.trimEnd()

private fun StringBuilder.appendTrip(d: DeviceReport) {
    appendLine("Distance: ${formatDistanceKm(d.distanceKm)} · Top speed: ${formatSpeed(d.maxSpeedKmh)}")
    appendLine("Running: ${formatDurationMin(d.runningMinutes)} · Halts: ${d.haltCount} (${formatDurationMin(d.haltMinutes)})")
}
