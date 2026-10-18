package com.gpstracking.core

import java.time.Instant

/** A fix `seconds` after 2026-10-11T00:00Z, `metresNorth` from a fixed spot. */
fun fix(
    id: Long,
    seconds: Long,
    metresNorth: Double = 0.0,
    speed: Int? = 30,
    device: String = "dev-a",
    gpsFixed: Boolean? = true,
    satellites: Int? = 8,
): Fix {
    val at = Instant.parse("2026-10-11T00:00:00Z").plusSeconds(seconds).toString()
    return Fix(
        id = id,
        deviceId = device,
        latitude = 12.9 + metresNorth / 111_320.0,
        longitude = 77.6,
        speedKmh = speed,
        gpsFixed = gpsFixed,
        satellites = satellites,
        fixedAt = at,
        receivedAt = at,
    )
}
