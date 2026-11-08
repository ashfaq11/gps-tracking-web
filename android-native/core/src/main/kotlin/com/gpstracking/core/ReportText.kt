package com.gpstracking.core

/**
 * Plain-text reports for the share sheet (WhatsApp, SMS, email): one
 * vehicle's figures, or the whole fleet's for a period.
 */
fun vehicleReportText(
    label: String,
    period: String,
    trip: DeviceReport?,
    driving: DeviceDriving?,
    engine: DeviceEngineHours? = null,
): String = buildString {
    appendLine("$label — $period")
    if (trip == null && driving == null && engine == null) {
        append("No trips in this period.")
        return@buildString
    }
    trip?.let { appendTrip(it) }
    engine?.let { appendLine("Engine hours: ${formatDurationMin(it.engineHours * 60)} · Sessions: ${it.sessions}") }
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

/**
 * The geofence report as text to share: the period's totals, then each
 * geofence with crossings -- entries, exits, time inside, and its vehicles
 * -- then the crossings themselves, newest first.
 */
fun geofenceReportText(
    period: String,
    report: GeofenceReport,
    crossings: List<GeofenceEvent>,
    labelFor: (String) -> String,
): String = buildString {
    val t = report.totals
    appendLine("Geofence report — $period")
    appendLine(
        "${t.entries + t.exits} crossing(s): ${t.entries} in · ${t.exits} out · ${t.vehicles} vehicle(s)" +
            " · inside ${formatDurationMin(t.timeInsideMinutes)}",
    )
    report.geofences.filter { it.entries + it.exits > 0 }.forEach { g ->
        appendLine()
        appendLine(g.name)
        appendLine("In: ${g.entries} · Out: ${g.exits} · Inside: ${formatDurationMin(g.timeInsideMinutes)}")
        g.vehicles.forEach { v ->
            appendLine("  ${labelFor(v.deviceId)}: ${v.entries} in · ${v.exits} out · inside ${formatDurationMin(v.timeInsideMinutes)}")
        }
    }
    if (crossings.isNotEmpty()) {
        appendLine()
        appendLine("Crossings")
        crossings.forEach { e ->
            val time = parseTime(e.occurredAt)?.let { formatDateTime(it) }.orEmpty()
            appendLine("$time · ${labelFor(e.deviceId)} ${if (e.kind == "enter") "entered" else "left"} ${e.geofenceName}")
        }
    }
}.trimEnd()
