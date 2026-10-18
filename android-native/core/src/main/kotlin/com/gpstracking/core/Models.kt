package com.gpstracking.core

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/** One position, as `GET /devices/{id}/locations` and the live socket send it. */
@Serializable
data class Fix(
    val id: Long,
    @SerialName("device_id") val deviceId: String,
    val latitude: Double,
    val longitude: Double,
    @SerialName("speed_kmh") val speedKmh: Int? = null,
    @SerialName("course_deg") val courseDeg: Int? = null,
    @SerialName("gps_fixed") val gpsFixed: Boolean? = null,
    val satellites: Int? = null,
    @SerialName("fixed_at") val fixedAt: String? = null,
    @SerialName("received_at") val receivedAt: String,
    val ignition: Boolean? = null,
)

/** A vehicle, as `GET /devices` lists it. */
@Serializable
data class Device(
    @SerialName("device_id") val deviceId: String,
    @SerialName("last_seen") val lastSeen: String? = null,
    @SerialName("fix_count") val fixCount: Long = 0,
    @SerialName("subscription_status") val subscriptionStatus: String? = null,
    @SerialName("subscription_end_date") val subscriptionEndDate: String? = null,
    val name: String? = null,
    val icon: String? = null,
    val ignition: Boolean? = null,
    @SerialName("ignition_changed_at") val ignitionChangedAt: String? = null,
) {
    /** What to call it: the name an owner gave it, else the IMEI. */
    val label: String get() = name?.takeIf { it.isNotBlank() } ?: deviceId
}

@Serializable
data class User(
    val id: Long,
    val username: String,
    @SerialName("full_name") val fullName: String? = null,
    val role: String = "user",
    val devices: List<String> = emptyList(),
) {
    val isAdmin: Boolean get() = role == "admin"
    val displayName: String get() = fullName?.takeIf { it.isNotBlank() } ?: username
}

@Serializable
data class LoginRequest(val username: String, val password: String)

@Serializable
data class LoginResponse(
    val token: String,
    @SerialName("expires_at") val expiresAt: String,
    val user: User,
)

/** The API's error body: `{"detail": "...", "request_id": "..."}`. */
@Serializable
internal data class ErrorBody(val detail: kotlinx.serialization.json.JsonElement? = null)
