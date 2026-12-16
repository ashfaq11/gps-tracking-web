package com.gpstracking.core

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

// Request and response bodies for the rest of the API, field for field as
// api/schemas.py declares them. Unknown fields are ignored (see ApiClient),
// so the server can grow without breaking an installed app.

/** The six marker icons the server knows. */
val VEHICLE_ICONS = listOf("car", "bike", "auto", "van", "truck", "bus")

/** How each vehicle type is drawn on the map and in lists. */
val VEHICLE_GLYPHS = mapOf("car" to "🚗", "bike" to "🏍️", "auto" to "🛺", "van" to "🚐", "truck" to "🚚", "bus" to "🚌")

fun vehicleGlyph(icon: String?): String = VEHICLE_GLYPHS[icon] ?: VEHICLE_GLYPHS.getValue("car")

@Serializable
data class SignupRequest(
    val username: String,
    val password: String,
    @SerialName("full_name") val fullName: String? = null,
    val email: String? = null,
    val mobile: String? = null,
    @SerialName("device_id") val deviceId: String? = null,
    /** The "I agree to the Privacy Policy and Terms" box; no default, so it is always sent. */
    @SerialName("accepted_terms") val acceptedTerms: Boolean,
)

/** DELETE /auth/me: the password again before the account and its data go. */
@Serializable
data class DeleteAccountRequest(
    @SerialName("current_password") val currentPassword: String,
)

@Serializable
data class SelfUpdate(
    @SerialName("full_name") val fullName: String? = null,
    val email: String? = null,
    val mobile: String? = null,
    @SerialName("current_password") val currentPassword: String? = null,
    val password: String? = null,
)

@Serializable
data class DeviceProfileUpdate(val name: String? = null, val icon: String? = null)

@Serializable
data class DeviceClaimRequest(@SerialName("device_id") val deviceId: String)

@Serializable
data class DeviceSubscription(
    @SerialName("device_id") val deviceId: String,
    @SerialName("subscription_end_date") val subscriptionEndDate: String? = null,
    @SerialName("subscription_status") val subscriptionStatus: String = "active",
    @SerialName("installed_at") val installedAt: String? = null,
    @SerialName("sim_expiry_date") val simExpiryDate: String? = null,
    @SerialName("secret_code") val secretCode: String? = null,
)

@Serializable
data class DeviceSubscriptionUpdate(
    @SerialName("subscription_end_date") val subscriptionEndDate: String? = null,
    @SerialName("installed_at") val installedAt: String? = null,
    @SerialName("sim_expiry_date") val simExpiryDate: String? = null,
)

@Serializable
data class SecretCodeUpdate(@SerialName("secret_code") val secretCode: String? = null)

@Serializable
data class SecretCode(@SerialName("device_id") val deviceId: String, @SerialName("secret_code") val secretCode: String)

@Serializable
data class StatsSummary(
    @SerialName("devices_total") val devicesTotal: Int,
    @SerialName("devices_active") val devicesActive: Int,
    @SerialName("fixes_total") val fixesTotal: Long = 0,
    @SerialName("fixes_recent") val fixesRecent: Long = 0,
    @SerialName("last_fix_at") val lastFixAt: String? = null,
)

@Serializable
data class DeviceReport(
    @SerialName("device_id") val deviceId: String,
    @SerialName("distance_km") val distanceKm: Double,
    @SerialName("max_speed_kmh") val maxSpeedKmh: Int? = null,
    @SerialName("running_minutes") val runningMinutes: Double,
    @SerialName("halt_count") val haltCount: Int,
    @SerialName("halt_minutes") val haltMinutes: Double,
    @SerialName("longest_halt_minutes") val longestHaltMinutes: Double = 0.0,
    @SerialName("short_stop_minutes") val shortStopMinutes: Double = 0.0,
    @SerialName("no_data_minutes") val noDataMinutes: Double = 0.0,
    @SerialName("fix_count") val fixCount: Long = 0,
)

@Serializable
data class ReportTotals(
    val devices: Int,
    @SerialName("distance_km") val distanceKm: Double,
    @SerialName("max_speed_kmh") val maxSpeedKmh: Int? = null,
    @SerialName("running_minutes") val runningMinutes: Double,
    @SerialName("halt_count") val haltCount: Int,
    @SerialName("halt_minutes") val haltMinutes: Double,
    @SerialName("short_stop_minutes") val shortStopMinutes: Double = 0.0,
    @SerialName("no_data_minutes") val noDataMinutes: Double = 0.0,
)

@Serializable
data class TripReport(val since: String, val until: String, val totals: ReportTotals, val devices: List<DeviceReport>)

@Serializable
data class DrivingEvent(
    val kind: String,
    val at: String,
    val minutes: Double,
    @SerialName("max_speed_kmh") val maxSpeedKmh: Int? = null,
)

@Serializable
data class DeviceDriving(
    @SerialName("device_id") val deviceId: String,
    val score: Int? = null,
    @SerialName("distance_km") val distanceKm: Double,
    @SerialName("driving_minutes") val drivingMinutes: Double,
    @SerialName("max_speed_kmh") val maxSpeedKmh: Int? = null,
    @SerialName("overspeed_minutes") val overspeedMinutes: Double,
    @SerialName("night_minutes") val nightMinutes: Double,
    @SerialName("sudden_stops") val suddenStops: Int,
    @SerialName("sudden_starts") val suddenStarts: Int,
    @SerialName("idle_minutes") val idleMinutes: Double? = null,
    /** idle_minutes x the hourly rate asked for; null without a rate. */
    @SerialName("idle_cost") val idleCost: Double? = null,
    val events: List<DrivingEvent> = emptyList(),
)

@Serializable
data class EngineDay(val day: String, val hours: Double)

@Serializable
data class DeviceEngineHours(
    @SerialName("device_id") val deviceId: String,
    @SerialName("engine_hours") val engineHours: Double,
    val sessions: Int,
    @SerialName("longest_session_hours") val longestSessionHours: Double,
    @SerialName("check_ignition") val checkIgnition: Boolean = false,
    val days: List<EngineDay> = emptyList(),
)

/** `GET /stats/engine-hours`: ignition-on time per vehicle; a vehicle that never reported its ignition is absent. */
@Serializable
data class EngineHoursReport(
    val since: String,
    val until: String,
    @SerialName("total_hours") val totalHours: Double,
    val devices: List<DeviceEngineHours>,
)

@Serializable
data class DrivingReport(
    val since: String,
    val until: String,
    @SerialName("speed_limit_kmh") val speedLimitKmh: Int,
    val devices: List<DeviceDriving>,
)

@Serializable
data class GeoPoint(val lat: Double, val lng: Double)

@Serializable
data class Geofence(
    val id: Long = 0,
    val name: String,
    val kind: String,
    val vertices: List<GeoPoint>? = null,
    val center: GeoPoint? = null,
    @SerialName("radius_m") val radiusM: Double? = null,
    @SerialName("device_ids") val deviceIds: List<String> = emptyList(),
    @SerialName("alert_on_exit") val alertOnExit: Boolean = true,
    @SerialName("alert_on_enter") val alertOnEnter: Boolean = false,
    @SerialName("owner_username") val ownerUsername: String? = null,
)

/** Body for creating or editing a geofence (no server-assigned fields). */
@Serializable
data class GeofenceIn(
    val name: String,
    val kind: String,
    val vertices: List<GeoPoint>? = null,
    val center: GeoPoint? = null,
    @SerialName("radius_m") val radiusM: Double? = null,
    @SerialName("device_ids") val deviceIds: List<String>,
    @SerialName("alert_on_exit") val alertOnExit: Boolean,
    @SerialName("alert_on_enter") val alertOnEnter: Boolean,
)

@Serializable
data class GeofenceEvent(
    val id: Long,
    @SerialName("geofence_id") val geofenceId: Long,
    @SerialName("geofence_name") val geofenceName: String,
    @SerialName("device_id") val deviceId: String,
    val kind: String,
    val latitude: Double,
    val longitude: Double,
    @SerialName("occurred_at") val occurredAt: String,
    val alerted: Boolean = false,
)

/** One vehicle at one geofence over the report window. */
@Serializable
data class GeofenceReportVehicle(
    @SerialName("device_id") val deviceId: String,
    val entries: Int,
    val exits: Int,
    @SerialName("time_inside_minutes") val timeInsideMinutes: Double,
    @SerialName("time_outside_minutes") val timeOutsideMinutes: Double = 0.0,
    @SerialName("last_event_at") val lastEventAt: String? = null,
)

@Serializable
data class GeofenceReportRow(
    @SerialName("geofence_id") val geofenceId: Long,
    val name: String,
    val entries: Int,
    val exits: Int,
    val alerts: Int,
    @SerialName("time_inside_minutes") val timeInsideMinutes: Double,
    @SerialName("time_outside_minutes") val timeOutsideMinutes: Double,
    @SerialName("last_event_at") val lastEventAt: String? = null,
    /** Most crossings first. */
    val vehicles: List<GeofenceReportVehicle> = emptyList(),
)

@Serializable
data class GeofenceReportTotals(
    val geofences: Int,
    val entries: Int,
    val exits: Int,
    val alerts: Int,
    val vehicles: Int,
    @SerialName("time_inside_minutes") val timeInsideMinutes: Double,
    @SerialName("time_outside_minutes") val timeOutsideMinutes: Double,
)

@Serializable
data class GeofenceReport(
    val since: String,
    val until: String,
    val totals: GeofenceReportTotals,
    val geofences: List<GeofenceReportRow>,
    /** More crossings in the window than one report reads: the figures cover the newest. */
    val truncated: Boolean = false,
)

@Serializable
data class Product(
    val id: Long,
    val name: String,
    val description: String? = null,
    val price: Double,
    val active: Boolean = true,
)

@Serializable
data class ProductIn(val name: String, val description: String? = null, val price: Double, val active: Boolean = true)

@Serializable
data class OrderEvent(
    val status: String,
    val note: String? = null,
    @SerialName("changed_by") val changedBy: String? = null,
    @SerialName("changed_at") val changedAt: String,
)

@Serializable
data class Order(
    val id: Long,
    val username: String? = null,
    @SerialName("product_name") val productName: String,
    @SerialName("unit_price") val unitPrice: Double,
    val quantity: Int,
    val total: Double,
    @SerialName("contact_name") val contactName: String,
    val phone: String,
    val address: String,
    val city: String,
    val state: String? = null,
    val pincode: String,
    val notes: String? = null,
    val status: String,
    val tracking: String? = null,
    @SerialName("admin_note") val adminNote: String? = null,
    @SerialName("device_ids") val deviceIds: List<String> = emptyList(),
    @SerialName("created_at") val createdAt: String,
    val events: List<OrderEvent> = emptyList(),
)

@Serializable
data class OrderCreate(
    @SerialName("product_id") val productId: Long,
    val quantity: Int,
    @SerialName("contact_name") val contactName: String,
    val phone: String,
    val address: String,
    val city: String,
    val state: String? = null,
    val pincode: String,
    val notes: String? = null,
)

@Serializable
data class OrderUpdate(
    val status: String? = null,
    val note: String? = null,
    val tracking: String? = null,
    @SerialName("admin_note") val adminNote: String? = null,
    @SerialName("device_ids") val deviceIds: List<String>? = null,
)

@Serializable
data class UserCreate(
    val username: String,
    val password: String,
    @SerialName("full_name") val fullName: String? = null,
    val email: String? = null,
    val mobile: String? = null,
    val role: String = "user",
    val devices: List<String> = emptyList(),
    @SerialName("geofence_enabled") val geofenceEnabled: Boolean = false,
    @SerialName("driving_enabled") val drivingEnabled: Boolean = false,
    @SerialName("engine_hours_enabled") val engineHoursEnabled: Boolean = false,
    @SerialName("halts_enabled") val haltsEnabled: Boolean = false,
    @SerialName("disabled_features") val disabledFeatures: List<String> = emptyList(),
)

@Serializable
data class UserUpdate(
    @SerialName("full_name") val fullName: String? = null,
    val email: String? = null,
    val mobile: String? = null,
    val role: String? = null,
    @SerialName("is_active") val isActive: Boolean? = null,
    val devices: List<String>? = null,
    val password: String? = null,
    @SerialName("geofence_enabled") val geofenceEnabled: Boolean? = null,
    @SerialName("driving_enabled") val drivingEnabled: Boolean? = null,
    @SerialName("engine_hours_enabled") val engineHoursEnabled: Boolean? = null,
    @SerialName("halts_enabled") val haltsEnabled: Boolean? = null,
    @SerialName("disabled_features") val disabledFeatures: List<String>? = null,
)

@Serializable
data class DeviceCommand(
    val id: Long,
    /** Set on the engine cut-off log, which lists every vehicle's commands. */
    @SerialName("device_id") val deviceId: String? = null,
    val action: String,
    val command: String,
    val status: String,
    @SerialName("requested_by") val requestedBy: String? = null,
    @SerialName("requested_at") val requestedAt: String,
    @SerialName("completed_at") val completedAt: String? = null,
    val reply: String? = null,
    val error: String? = null,
)

/** The position a tracker gave in its answer to WHERE#. */
@Serializable
data class LocatedPosition(
    val latitude: Double,
    val longitude: Double,
    @SerialName("speed_kmh") val speedKmh: Int? = null,
    @SerialName("course_deg") val courseDeg: Int? = null,
    @SerialName("fixed_at") val fixedAt: String? = null,
    /** False: no GPS fix, its last known position. */
    @SerialName("gps_fixed") val gpsFixed: Boolean = true,
)

/** GET /devices/{id}/locate: the newest WHERE# and, once answered, the position. */
@Serializable
data class LocateResult(
    val command: DeviceCommand? = null,
    val position: LocatedPosition? = null,
) {
    /** Queued for the tracker, or sent and waiting for its answer. */
    val waiting: Boolean get() = command?.status == "queued" || command?.status == "sent"
}

@Serializable
data class RelayState(
    @SerialName("device_id") val deviceId: String,
    val enabled: Boolean,
    val commands: List<DeviceCommand> = emptyList(),
)

/** One packet captured from a tracker (`in`) or sent back to it (`out`). */
@Serializable
data class PacketEntry(
    val id: Long,
    val direction: String,
    val at: String,
    /** "HEARTBEAT", "LOCATION", "LOGIN", ... */
    val name: String,
    val serial: Int? = null,
    /** The packet in plain words. */
    val summary: String = "",
    /** The packet as it came, in hex. */
    val hex: String = "",
    @SerialName("crc_ok") val crcOk: Boolean = true,
)

/** `GET /devices/{id}/packets` (newest first); the capture calls answer with `capturing` and `until` only. */
@Serializable
data class PacketLog(
    val capturing: Boolean = false,
    val until: String? = null,
    val packets: List<PacketEntry> = emptyList(),
)

@Serializable
data class PacketCaptureIn(val minutes: Int)

@Serializable
data class TrackerState(
    @SerialName("device_id") val deviceId: String,
    val commands: List<DeviceCommand> = emptyList(),
    /** Null: an older server that does not report the authorised number at all. */
    @SerialName("center_known") val centerKnown: Boolean? = null,
    /** The authorised SMS number, already masked by the server to its last four digits. */
    @SerialName("center_number") val centerNumber: String? = null,
)

@Serializable
data class RelayCommandIn(val action: String, val password: String? = null)

@Serializable
data class RelayEnabledIn(val enabled: Boolean)

@Serializable
data class TrackerIntervalIn(@SerialName("moving_s") val movingS: Int, @SerialName("parked_s") val parkedS: Int)

/** One tracker's report interval as the server knows it (`GET /tracker-intervals`). */
@Serializable
data class TrackerIntervalSetting(
    /** Seconds between positions while the ignition is on. */
    @SerialName("moving_s") val movingS: Int,
    /** Seconds between positions while the ignition is off. */
    @SerialName("parked_s") val parkedS: Int,
    val status: String = "",
    val at: String? = null,
)

@Serializable
data class TrackerIntervalRow(
    @SerialName("device_id") val deviceId: String,
    val name: String? = null,
    @SerialName("last_seen") val lastSeen: String? = null,
    /** What the tracker confirmed; null = never set, it runs its own default. */
    val current: TrackerIntervalSetting? = null,
    /** Asked for and not confirmed yet (queued or sent). */
    val pending: TrackerIntervalSetting? = null,
    /** Why the newest request did not go through ("no_reply", "expired", ...), if it did not. */
    @SerialName("last_error") val lastError: String? = null,
)

@Serializable
data class TrackerIntervalsIn(
    @SerialName("device_ids") val deviceIds: List<String>,
    @SerialName("moving_s") val movingS: Int,
    /** Omitted (null) keeps each tracker's own confirmed engine-off interval. */
    @SerialName("parked_s") val parkedS: Int? = null,
)

@Serializable
data class TrackerIntervalsResult(val queued: Int = 0, @SerialName("device_ids") val deviceIds: List<String> = emptyList())

@Serializable
data class AllowedTracker(
    @SerialName("device_id") val deviceId: String,
    @SerialName("added_at") val addedAt: String,
    @SerialName("added_by") val addedBy: String? = null,
    val source: String? = null,
)

@Serializable
data class LoginAttempt(
    @SerialName("device_id") val deviceId: String,
    @SerialName("first_seen") val firstSeen: String,
    @SerialName("last_seen") val lastSeen: String,
    val attempts: Int,
    @SerialName("last_peer") val lastPeer: String? = null,
)

@Serializable
data class TrackerSettings(
    @SerialName("auto_approve") val autoApprove: Boolean,
    @SerialName("changed_at") val changedAt: String? = null,
    @SerialName("changed_by") val changedBy: String? = null,
)

@Serializable
data class TrackerSettingsIn(@SerialName("auto_approve") val autoApprove: Boolean)

@Serializable
data class AllowTrackerIn(@SerialName("device_id") val deviceId: String)

/** One week's server log file (admin): `19102026_25102026.log`, Monday to Sunday IST. */
@Serializable
data class LogFile(
    val name: String,
    @SerialName("week_start") val weekStart: String,
    @SerialName("week_end") val weekEnd: String,
    val packets: Boolean = false,
    @SerialName("size_bytes") val sizeBytes: Long = 0,
    @SerialName("modified_at") val modifiedAt: String? = null,
)

/** One record of a log file; `at` is UTC, shown in IST. */
@Serializable
data class LogEntry(
    val line: Int,
    val at: String,
    val level: String? = null,
    val source: String,
    val logger: String? = null,
    @SerialName("request_id") val requestId: String? = null,
    val message: String,
    val details: String? = null,
)

/** A page of a log file's records, newest first. */
@Serializable
data class LogPage(
    val name: String,
    val page: Int,
    val size: Int,
    val total: Int,
    val pages: Int,
    val entries: List<LogEntry>,
)

@Serializable
data class LogLevelState(val level: String, val saved: Boolean = false)

@Serializable
data class LogLevelIn(val level: String)

/** One notification a vehicle raised -- a row of the server's alerts history (GET /alerts). */
@Serializable
data class ServerAlert(
    val id: Long,
    @SerialName("device_id") val deviceId: String,
    /** moving, stopped, ignition_on/off, geofence_enter/exit, overspeed, harsh_braking/acceleration. */
    val kind: String,
    @SerialName("occurred_at") val occurredAt: String,
    /** When the server learned of it; minutes after [occurredAt] means the tracker was offline and uploaded later. */
    @SerialName("recorded_at") val recordedAt: String? = null,
    val latitude: Double? = null,
    val longitude: Double? = null,
    @SerialName("speed_kmh") val speedKmh: Int? = null,
    @SerialName("from_kmh") val fromKmh: Int? = null,
    @SerialName("limit_kmh") val limitKmh: Int? = null,
    @SerialName("geofence_id") val geofenceId: Long? = null,
    @SerialName("geofence_name") val geofenceName: String? = null,
)

/** An alert this much later than the event is "received late" (the tracker was offline). */
const val LATE_ALERT_MIN = 5L

@Serializable
data class AlertPage(
    val page: Int,
    val size: Int,
    val total: Int,
    val pages: Int,
    val entries: List<ServerAlert>,
)

/** How many alerts the account has not read, and the read mark they count from. */
@Serializable
data class AlertUnread(val unread: Int, @SerialName("seen_id") val seenId: Long)

@Serializable
data class SpeedLimitEntry(@SerialName("device_id") val deviceId: String, @SerialName("limit_kmh") val limitKmh: Int)

@Serializable
data class SeenBody(@SerialName("seen_id") val seenId: Long)

@Serializable
data class SpeedLimitBody(@SerialName("limit_kmh") val limitKmh: Int)

// --- weekly trend --------------------------------------------------------

@Serializable
data class TrendWeek(
    @SerialName("week_start") val weekStart: String,
    @SerialName("distance_km") val distanceKm: Double,
    @SerialName("halt_count") val haltCount: Int,
    @SerialName("halt_minutes") val haltMinutes: Double,
    val vehicles: Int,
    @SerialName("avg_score") val avgScore: Int? = null,
    val partial: Boolean = false,
)

@Serializable
data class TrendReport(val weeks: List<TrendWeek> = emptyList())

/** One page of the engine cut-off log -- `GET /audit/engine` (admin). */
@Serializable
data class EngineAuditPage(val total: Int = 0, val entries: List<DeviceCommand> = emptyList())

/** What the TCP gateway last reported about itself (inside [SystemHealth]). */
@Serializable
data class GatewayHealth(
    val running: Boolean = false,
    @SerialName("started_at") val startedAt: String? = null,
    @SerialName("updated_at") val updatedAt: String? = null,
    val connected: Int = 0,
    @SerialName("packets_per_min") val packetsPerMin: Int = 0,
    @SerialName("packets_total") val packetsTotal: Long = 0,
    @SerialName("last_packet_at") val lastPacketAt: String? = null,
)

/** `GET /system/health` (admin): is everything working, on one screen. */
@Serializable
data class SystemHealth(
    @SerialName("db_bytes") val dbBytes: Long? = null,
    @SerialName("last_fix_at") val lastFixAt: String? = null,
    @SerialName("fixes_last_hour") val fixesLastHour: Long = 0,
    @SerialName("trackers_reporting") val trackersReporting: Int = 0,
    @SerialName("trackers_known") val trackersKnown: Int = 0,
    @SerialName("total_fixes") val totalFixes: Long = 0,
    @SerialName("backup_at") val backupAt: String? = null,
    @SerialName("backup_bytes") val backupBytes: Long? = null,
    @SerialName("backup_count") val backupCount: Int = 0,
    @SerialName("errors_this_week") val errorsThisWeek: Int? = null,
    @SerialName("uptime_seconds") val uptimeSeconds: Long? = null,
    @SerialName("maintenance_at") val maintenanceAt: String? = null,
    @SerialName("maintenance_backup_ok") val maintenanceBackupOk: Boolean? = null,
    @SerialName("drive_status") val driveStatus: String? = null,
    @SerialName("drive_note") val driveNote: String? = null,
    val gateway: GatewayHealth? = null,
)

/** `GET /system/usage` (admin): API requests per account today (IST). */
@Serializable
data class AccountUsage(
    @SerialName("user_id") val userId: Long,
    val username: String,
    val role: String = "user",
    val requests: Int = 0,
    val writes: Int = 0,
    @SerialName("last_at") val lastAt: String? = null,
    val areas: Map<String, Int> = emptyMap(),
)

@Serializable
data class UsageReport(val day: String = "", val accounts: List<AccountUsage> = emptyList())

/** `GET /system/slow` (admin): the slowest API routes since the API process started. */
@Serializable
data class SlowRoute(
    val route: String,
    val count: Int = 0,
    @SerialName("avg_ms") val avgMs: Double = 0.0,
    @SerialName("p95_ms") val p95Ms: Double = 0.0,
    @SerialName("max_ms") val maxMs: Double = 0.0,
    val slow: Int = 0,
    val errors: Int = 0,
    @SerialName("last_at") val lastAt: String? = null,
)

@Serializable
data class SlowReport(
    val since: String? = null,
    @SerialName("slow_ms") val slowMs: Double = 0.0,
    val routes: List<SlowRoute> = emptyList(),
)

/** One entry of the admin audit log -- `GET /audit/events` (admin). */
@Serializable
data class AuditEvent(
    val id: Long,
    val at: String,
    val actor: String,
    /** login, login_failed, user.create, user.update, subscription.set, subscription.clear, relay.enable, relay.password_failed, product.update, order.update. */
    val action: String,
    val target: String? = null,
    val detail: String? = null,
    val ip: String? = null,
)

@Serializable
data class AuditPage(val total: Int = 0, val entries: List<AuditEvent> = emptyList())

/** A notice an admin wrote for every account -- `GET /announcements`. `level` is info, warning or critical. */
@Serializable
data class Announcement(
    val id: Long,
    val title: String,
    val body: String = "",
    val level: String = "info",
    val author: String = "",
    @SerialName("created_at") val createdAt: String = "",
    @SerialName("starts_at") val startsAt: String = "",
    @SerialName("ends_at") val endsAt: String = "",
    /** The accounts it is for; null means everyone. */
    @SerialName("user_ids") val userIds: List<Long>? = null,
    /** Their usernames -- filled in by `GET /announcements/all`. */
    val audience: List<String>? = null,
)

/** `POST /announcements` (admin). `endsAt` is an ISO instant: 7 days by default on the server, at most 60. */
@Serializable
data class AnnouncementIn(
    val title: String,
    val body: String = "",
    val level: String = "info",
    @SerialName("ends_at") val endsAt: String? = null,
    val push: Boolean = false,
    /** Only these accounts see it (and get the push); null for everyone. */
    @SerialName("user_ids") val userIds: List<Long>? = null,
)

/** Failed sign-ins from one address for one account -- `GET /audit/failed-logins`. `username` is null when the account does not exist. */
@Serializable
data class FailedLogin(
    val username: String? = null,
    val ip: String? = null,
    val attempts: Int = 0,
    @SerialName("last_at") val lastAt: String,
)

/**
 * One answer of `GET /road-paths`: the likely road across a gap in a route, [lat, lng] from its
 * first position to its second; null when no plausible road was found. [pending]: not routed yet, ask again shortly.
 */
@Serializable
data class RoadPathAnswer(
    val path: List<List<Double>>? = null,
    val pending: Boolean = false,
)

/** One answer of `GET /addresses`: "Road, area, city", or null while the spot is not known yet. */
@Serializable
data class AddressAnswer(
    val latitude: Double,
    val longitude: Double,
    val address: String? = null,
)


/** `PUT /devices/{id}/archived` (admin). */
@Serializable
data class AntiTheftList(@SerialName("device_ids") val deviceIds: List<String> = emptyList())

/** `GET /devices/{id}/ignition-health`: ok, unknown, stuck_off or stuck_on (does the ignition wire look connected?). */
@Serializable
data class IgnitionHealthOut(@SerialName("device_id") val deviceId: String = "", val status: String = "ok")

/** One thing to fix on a tracker: kind is ignition_unknown, ignition_stuck_off, ignition_stuck_on, battery_low, sim_expiring or sim_expired. */
@Serializable
data class AttentionIssue(val kind: String = "", val detail: String? = null)

/** `GET /trackers/attention` (admin): a tracker with something to fix, and what. */
@Serializable
data class TrackerAttention(
    @SerialName("device_id") val deviceId: String = "",
    val name: String? = null,
    val issues: List<AttentionIssue> = emptyList(),
)

/** One spot a vehicle stood at for 10+ minutes, every visit added up (`GET /devices/{id}/top-places`). */
@Serializable
data class TopPlace(
    val latitude: Double,
    val longitude: Double,
    val visits: Int,
    @SerialName("total_minutes") val totalMinutes: Double,
    @SerialName("longest_minutes") val longestMinutes: Double,
    @SerialName("last_visit") val lastVisit: String,
)

@Serializable
data class AntiTheftIn(val enabled: Boolean)

@Serializable
data class AntiTheftOut(@SerialName("device_id") val deviceId: String, val enabled: Boolean)

@Serializable
data class DeviceArchivedIn(val archived: Boolean)

@Serializable
data class DeviceArchived(@SerialName("device_id") val deviceId: String, val archived: Boolean)

/** The "app is open" ping's body -- `POST /auth/active`: which app this is. */
@Serializable
data class ActiveIn(
    val platform: String,
    val version: String,
)

/** What the app sends after it crashed -- `POST /crashes`. Never anything typed or shown on screen. */
@Serializable
data class CrashIn(
    @SerialName("app_version") val appVersion: String,
    @SerialName("android_version") val androidVersion: String,
    @SerialName("device_model") val deviceModel: String,
    val screen: String? = null,
    val error: String,
    val trace: String? = null,
)

/** One kind of app crash -- `GET /crashes` (admin): the newest report of it and how often it happened. */
@Serializable
data class CrashGroup(
    val fingerprint: String,
    val count: Int = 1,
    @SerialName("first_at") val firstAt: String = "",
    @SerialName("last_at") val lastAt: String = "",
    val error: String,
    val trace: String? = null,
    val screen: String? = null,
    @SerialName("app_version") val appVersion: String = "",
    @SerialName("android_version") val androidVersion: String = "",
    @SerialName("device_model") val deviceModel: String = "",
)

/** A name for a spot ("Home", "Depot"): the account's own, or one an admin shared (`GET /saved-places`). */
@Serializable
data class SavedPlace(
    val id: Long,
    val name: String,
    val latitude: Double,
    val longitude: Double,
    @SerialName("radius_m") val radiusM: Int = 150,
    val shared: Boolean = false,
    @SerialName("owner_id") val ownerId: Long = 0,
)

/** The body of `POST /saved-places` and `PUT /saved-places/{id}`. `shared` is an admin's alone. */
@Serializable
data class SavedPlaceIn(
    val name: String,
    val latitude: Double,
    val longitude: Double,
    @SerialName("radius_m") val radiusM: Int = 150,
    val shared: Boolean = false,
)

/** One support ticket in the list (`GET /support/tickets`). */
@Serializable
data class SupportTicket(
    val id: Long = 0,
    val subject: String = "",
    val status: String = "open",
    @SerialName("device_id") val deviceId: String? = null,
    @SerialName("user_id") val userId: Long = 0,
    @SerialName("user_name") val userName: String = "",
    @SerialName("last_message_at") val lastMessageAt: String? = null,
    @SerialName("message_count") val messageCount: Int = 0,
    @SerialName("last_message") val lastMessage: String = "",
    /** Something the caller has not read yet. */
    val unread: Boolean = false,
)

@Serializable
data class SupportMessage(
    val id: Long = 0,
    @SerialName("author_role") val authorRole: String = "customer",
    @SerialName("author_name") val authorName: String = "",
    val body: String = "",
    @SerialName("created_at") val createdAt: String? = null,
)

/** A ticket with its whole thread (`GET /support/tickets/{id}`; reading it clears the caller's unread mark). */
@Serializable
data class SupportTicketDetail(
    val id: Long = 0,
    val subject: String = "",
    val status: String = "open",
    @SerialName("device_id") val deviceId: String? = null,
    @SerialName("user_name") val userName: String = "",
    @SerialName("app_version") val appVersion: String? = null,
    val messages: List<SupportMessage> = emptyList(),
)

@Serializable
data class SupportTicketIn(
    val subject: String,
    val message: String,
    @SerialName("device_id") val deviceId: String? = null,
    @SerialName("app_version") val appVersion: String? = null,
)

@Serializable
data class SupportReplyIn(val body: String)

@Serializable
data class SupportStatusIn(val status: String)

@Serializable
data class SupportUnreadOut(val unread: Int = 0)

/** The support numbers an admin set (`GET/PUT /support/contact`); empty means the apps hide the call option. */
@Serializable
data class SupportContact(val phones: List<String> = emptyList())

/** `GET /map-settings`: the maps an admin switched on. */
@Serializable
data class MapSettings(
    @SerialName("maps_enabled") val mapsEnabled: List<String> = listOf("maplibre", "leaflet"),
) {
    /** The maps a viewer may pick, in fallback order. Never empty. */
    fun usable(): List<String> {
        val on = MAP_ORDER.filter { it in mapsEnabled }
        return on.ifEmpty { listOf("maplibre") }
    }

    companion object {
        /** Which map takes over, in order, when the one picked is switched off. */
        val MAP_ORDER = listOf("maplibre", "leaflet", "google")
    }
}

/** `GET /stats/positions/daily`: positions actually stored, by IST day and by tracker. */
@Serializable
data class DailyPositionReport(
    val since: String = "",
    val until: String = "",
    @SerialName("total_positions") val totalPositions: Long = 0,
    val days: List<DayCount> = emptyList(),
    val trackers: List<TrackerCount> = emptyList(),
    val rows: List<TrackerDayCount> = emptyList(),
)

@Serializable
data class DayCount(val day: String, val positions: Long = 0)

@Serializable
data class TrackerCount(@SerialName("device_id") val deviceId: String, val positions: Long = 0)

@Serializable
data class TrackerDayCount(val day: String, @SerialName("device_id") val deviceId: String, val positions: Long = 0)

/** One trip or halt of a vehicle's day (`GET /devices/{id}/timeline`): the server's one calculation. */
@Serializable
data class TimelineEntry(
    val kind: String,
    val start: String,
    val end: String,
    @SerialName("distance_km") val distanceKm: Double = 0.0,
    @SerialName("running_minutes") val runningMinutes: Double = 0.0,
    @SerialName("max_speed_kmh") val maxSpeedKmh: Int? = null,
    @SerialName("from_before") val fromBefore: Boolean = false,
    val ongoing: Boolean = false,
) {
    val isTrip: Boolean get() = kind == "trip"
}

/** A vehicle's day: its trips and halts, and the trip report's totals, which they add up to. */
@Serializable
data class DayTimeline(
    @SerialName("device_id") val deviceId: String,
    @SerialName("distance_km") val distanceKm: Double,
    @SerialName("running_minutes") val runningMinutes: Double,
    @SerialName("halt_count") val haltCount: Int,
    @SerialName("halt_minutes") val haltMinutes: Double = 0.0,
    @SerialName("max_speed_kmh") val maxSpeedKmh: Int? = null,
    val entries: List<TimelineEntry> = emptyList(),
)

/** `GET /stats/daily-reports`: each of the last N IST days' trip report (today last), in one request (404 on an older server). */
@Serializable
data class DailyReports(val days: List<TripReport> = emptyList())

/** One IST day of fleet distance in [DailyDistance]. */
@Serializable
data class DailyDistanceDay(val day: String, @SerialName("distance_km") val distanceKm: Double = 0.0)

/** `GET /stats/daily-distance`: the Dashboard's 7-day chart in one request (404 on an older server). */
@Serializable
data class DailyDistance(
    val days: List<DailyDistanceDay> = emptyList(),
    @SerialName("previous_km") val previousKm: Double = 0.0,
)
