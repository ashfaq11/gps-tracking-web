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
    @SerialName("installed_at") val installedAt: String? = null,
    @SerialName("sim_expiry_date") val simExpiryDate: String? = null,
    @SerialName("owner_username") val ownerUsername: String? = null,
    @SerialName("halted_since") val haltedSince: String? = null,
    val name: String? = null,
    val icon: String? = null,
    val ignition: Boolean? = null,
    @SerialName("ignition_changed_at") val ignitionChangedAt: String? = null,
    /** The tracker's latest heartbeat: battery 0 (no power) to 6 (very high), mobile signal 0 (none) to 4 (strong). */
    @SerialName("battery_level") val batteryLevel: Int? = null,
    @SerialName("gsm_level") val gsmLevel: Int? = null,
    @SerialName("signal_at") val signalAt: String? = null,
    /** An admin hid this vehicle; only `GET /devices?archived=true` returns it. */
    val archived: Boolean = false,
) {
    /** What to call it: the name an owner gave it, else the IMEI. */
    val label: String get() = name?.takeIf { it.isNotBlank() } ?: deviceId
}

@Serializable
data class User(
    val id: Long,
    val username: String,
    @SerialName("full_name") val fullName: String? = null,
    val email: String? = null,
    val mobile: String? = null,
    val role: String = "user",
    @SerialName("is_active") val isActive: Boolean = true,
    @SerialName("geofence_enabled") val geofenceEnabled: Boolean = false,
    @SerialName("driving_enabled") val drivingEnabled: Boolean = false,
    @SerialName("engine_hours_enabled") val engineHoursEnabled: Boolean = false,
    @SerialName("halts_enabled") val haltsEnabled: Boolean = false,
    /** Everyday features switched OFF for this account (trend, reports, history, shop, share). */
    @SerialName("disabled_features") val disabledFeatures: List<String> = emptyList(),
    val devices: List<String> = emptyList(),
    @SerialName("created_at") val createdAt: String? = null,
    @SerialName("last_login_at") val lastLoginAt: String? = null,
) {
    val isAdmin: Boolean get() = role == "admin"

    /** Geofences and their report: switched on per account by an admin; an admin always has them. */
    val canUseGeofences: Boolean get() = isAdmin || geofenceEnabled

    /** The driving report and the engine-hours report: each switched on per account by an admin; an admin always has them. */
    val canUseDriving: Boolean get() = isAdmin || drivingEnabled
    val canUseEngineHours: Boolean get() = isAdmin || engineHoursEnabled

    /** The halts report, switched on per account the same way. */
    val canUseHalts: Boolean get() = isAdmin || haltsEnabled

    /** An everyday feature: on unless an admin switched it off for the account; an admin always has it. */
    fun hasFeature(name: String): Boolean = when {
        isAdmin -> true
        // Ordering is a write, so a read-only account has no shop.
        name == "shop" && isReadOnly -> false
        else -> name !in disabledFeatures
    }

    /** A read-only account: sees what a user sees, changes nothing (the API refuses writes). */
    val isReadOnly: Boolean get() = role == "viewer"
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

/** An insurance / PUC / RC / fitness / permit / next-service date, as `GET /devices/{id}/documents` sends it. */
@Serializable
data class VehicleDocument(
    @SerialName("device_id") val deviceId: String,
    val kind: String,
    /** YYYY-MM-DD */
    @SerialName("expires_on") val expiresOn: String,
    val note: String? = null,
    @SerialName("repeat_days") val repeatDays: Int? = null,
    /** Negative once the date has passed. */
    @SerialName("days_left") val daysLeft: Int = 0,
)

@Serializable
data class VehicleDocumentIn(
    @SerialName("expires_on") val expiresOn: String,
    val note: String? = null,
    @SerialName("repeat_days") val repeatDays: Int? = null,
)

/** The kinds the server accepts, in the order the pickers list them. */
val DOCUMENT_KINDS = listOf("insurance", "puc", "rc", "fitness", "permit", "service", "other")
