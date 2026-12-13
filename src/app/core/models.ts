import { VehicleIcon } from '../shared/map/vehicle-icons';

/**
 * Mirrors the FastAPI response models. Regenerate by eye against
 * /openapi.json when the API changes -- the two repos are not versioned
 * together.
 */

/** Plain "active"/"expired" -- the pairing most fleet-tracking dashboards use. */
export type SubscriptionStatus = 'active' | 'expired';

export interface Device {
  device_id: string;
  /** Null for a device that has been named or claimed but has never
   * actually reported a position -- see fix_count, which is 0 then too. */
  last_seen: string | null;
  fix_count: number;
  /** Null/undefined means unmetered -- this device never expires. Admin-set. */
  subscription_end_date?: string | null;
  subscription_status?: SubscriptionStatus;
  /** When the tracker was fitted and put into service. Informational only. */
  installed_at?: string | null;
  /** When the tracker's SIM/data plan runs out. Informational only. */
  sim_expiry_date?: string | null;
  /** Operator-set label. Null if never named -- fall back to device_id. */
  name?: string | null;
  /** Which vehicle shape this device draws on the map. Server-set, shared by
   * every account that can see the device -- not per-browser. */
  icon?: VehicleIcon;
  /** Who has claimed this device. Null means unclaimed -- onboard it via
   * the Users page or POST /devices/claim. */
  owner_username?: string | null;
  /** The tracker's latest heartbeat: battery 0 (no power) to 6 (very high), mobile signal 0 (none) to 4 (strong). */
  battery_level?: number | null;
  /** The tracker's battery byte as sent when it is not a 0-6 level (some models); unit unknown. */
  battery_raw?: number | null;
  /** The vehicle battery's voltage (PT06 / PT06 Lite), e.g. 12.8; null when the tracker does not report it. */
  power_volts?: number | null;
  power_volts_at?: string | null;
  gsm_level?: number | null;
  signal_at?: string | null;
  /** When this device was last seen moving (speed_kmh > 0), or its first
   * fix ever if it has never moved. Meaningful only when the device's
   * latest fix reads 0 km/h -- derived from history, not this browser's
   * own memory, so it is right on a fresh page load too. */
  halted_since?: string | null;
  /** Current ignition (ACC): the tracker's latest heartbeat, or any fix that
   * reported it, whichever is newer. Null/undefined if it has never
   * reported one -- which is "unknown", never "off". */
  ignition?: boolean | null;
  /** When ignition last switched on or off. */
  ignition_changed_at?: string | null;
  /** An admin hid this vehicle from the lists and the map (it is only returned by GET /devices?archived=true). */
  archived?: boolean;
}

/** PATCH /devices/{id}. Any account that can see the device may call this --
 * cosmetic only, unlike DeviceSubscriptionUpdate below. */
export interface DeviceProfileUpdate {
  /** Send `null` or `""` to clear the name back to showing the bare id. */
  name?: string | null;
  /** Omit to leave the current marker unchanged. */
  icon?: VehicleIcon;
}

export interface DeviceProfile {
  device_id: string;
  name: string | null;
  icon: VehicleIcon;
}

/** GET/PUT/DELETE /devices/{id}/subscription. Admin only. */
export interface DeviceSubscription {
  device_id: string;
  subscription_end_date: string | null;
  subscription_status: SubscriptionStatus;
  installed_at: string | null;
  sim_expiry_date: string | null;
  secret_code?: string | null;
}

/**
 * Body for PUT /devices/{id}/subscription.
 *
 * `subscription_end_date` is a renewal field: omit it and the API defaults
 * to 365 days from today. `installed_at`/`sim_expiry_date` are plain edit
 * fields: omit either and its stored value is left exactly as it was.
 */
export interface DeviceSubscriptionUpdate {
  subscription_end_date?: string;
  installed_at?: string;
  sim_expiry_date?: string;
}

/** One row from GET /devices/{id}/subscription-history, newest first. */
export interface DeviceSubscriptionHistoryEntry {
  id: number;
  device_id: string;
  previous_end_date: string | null;
  new_end_date: string | null;
  changed_by: number | null;
  changed_by_username: string | null;
  changed_at: string;
}

/** Response from POST /devices/{id}/secret-code. */
export interface SecretCodeResponse {
  device_id: string;
  secret_code: string;
}

/** GET /devices/public/location/{secret_code} -- no auth required. */
export interface SecretCodeLocation {
  device_id: string;
  name: string | null;
  icon: VehicleIcon;
  latitude: number;
  longitude: number;
  speed_kmh: number | null;
  course_deg: number | null;
  gps_fixed: boolean | null;
  satellites: number | null;
  received_at: string;
}

export interface Fix {
  id: number;
  device_id: string;
  latitude: number;
  longitude: number;
  speed_kmh: number | null;
  course_deg: number | null;
  gps_fixed: boolean | null;
  satellites: number | null;
  fixed_at: string | null;
  received_at: string;
  /** Serving cell tower, when the tracker reported one. */
  mcc?: number | null;
  mnc?: number | null;
  lac?: number | null;
  cell_id?: number | null;
  /** Ignition as reported by *this* packet -- null for most GT06 fixes,
   * which do not carry it. The device's current state is Device.ignition. */
  ignition?: boolean | null;
}

export interface StatsSummary {
  devices_total: number;
  devices_active: number;
  active_window_minutes: number;
  fixes_total: number;
  fixes_recent: number;
  recent_window_hours: number;
  last_fix_at: string | null;
}

export interface FixBucket {
  bucket: string;
  fixes: number;
}

/** Admin-only daily count of positions actually stored, grouped by IST date. */
export interface DailyPositionReport {
  since: string;
  until: string;
  total_positions: number;
  days: { day: string; positions: number }[];
  trackers: { device_id: string; positions: number }[];
  rows: { day: string; device_id: string; positions: number }[];
}

export interface Health {
  status: string;
  backend: string;
  database: string;
}

/** Body accepted by POST /ingest/location. */
export interface LocationIn {
  device_id: string;
  latitude: number;
  longitude: number;
  speed_kmh?: number;
  course_deg?: number;
  gps_fixed?: boolean;
  satellites?: number;
  fixed_at?: string | null;
}

export interface IngestAccepted {
  status: string;
  device_id: string;
}

// --- dashboard accounts ----------------------------------------------------

export type Role = 'admin' | 'user' | 'viewer';

/** Everyday features an admin can switch off for one account (all on by default). */
export type Feature = 'trend' | 'reports' | 'history' | 'shop' | 'share' | 'ai';
export const FEATURES: readonly Feature[] = ['trend', 'reports', 'history', 'shop', 'share', 'ai'];

/** An account as GET /users returns it. A password hash never leaves the API. */
export interface User {
  id: number;
  username: string;
  full_name: string | null;
  /** Support/recovery handle. Unique across accounts. Not verified. */
  email: string | null;
  /** Contact number. Not verified. */
  mobile: string | null;
  role: Role;
  is_active: boolean;
  /** Geofences and their report, switched on per account by an admin (an
   * admin always has them). Absent from an older API: treated as off. */
  geofence_enabled?: boolean;
  /** The driving report and the engine-hours report, each switched on per
   * account by an admin (an admin always has them). Absent from an older
   * API: treated as off. */
  driving_enabled?: boolean;
  engine_hours_enabled?: boolean;
  /** The halts report, switched on per account the same way. */
  halts_enabled?: boolean;
  /** Everyday features switched OFF for this account; absent or empty means all on. */
  disabled_features?: Feature[];
  /** Devices this account may see. Empty for an admin, which sees all. */
  devices: string[];
  created_at: string;
  last_login_at: string | null;
  /** When the account last used the app (to within a few minutes); absent on an older server. */
  last_active_at?: string | null;
  /** The app version each platform (android, ios, web) of this account last reported; absent on an older server. */
  app_versions?: AppSeen[];
}

/** The app version one platform of an account last reported. */
export interface AppSeen {
  platform: string;
  version: string;
  seen_at?: string | null;
}

export interface UserCreate {
  username: string;
  password: string;
  full_name?: string | null;
  email?: string | null;
  mobile?: string | null;
  role: Role;
  devices: string[];
  geofence_enabled?: boolean;
  driving_enabled?: boolean;
  engine_hours_enabled?: boolean;
  halts_enabled?: boolean;
  disabled_features?: Feature[];
}

/** Only the fields present are changed. */
export interface UserUpdate {
  full_name?: string | null;
  email?: string | null;
  mobile?: string | null;
  role?: Role;
  is_active?: boolean;
  devices?: string[];
  password?: string;
  geofence_enabled?: boolean;
  driving_enabled?: boolean;
  engine_hours_enabled?: boolean;
  halts_enabled?: boolean;
  disabled_features?: Feature[];
}

/**
 * POST /auth/signup. Self-service: creates a plain `user` account and
 * claims one device with it in the same call -- there is no activation
 * code, so the API enforces "the device must already have reported" and
 * "first claim wins" instead. See api/routers/users.py's signup.
 */
export interface SignupRequest {
  username: string;
  password: string;
  full_name?: string | null;
  email?: string | null;
  mobile?: string | null;
  /** Leave out to sign up without a tracker (and order one in the app). */
  device_id?: string | null;
  /** The "I agree to the Privacy Policy and Terms" box; the API refuses a signup without it. */
  accepted_terms: boolean;
}

/** POST /devices/claim -- the same claim, for an account that already exists. */
export interface DeviceClaimRequest {
  device_id: string;
}

/**
 * PATCH /auth/me. Deliberately narrower than UserUpdate: no role, is_active
 * or devices, so an account can never promote, reactivate or re-scope
 * itself. Setting `password` requires `current_password` -- proof the
 * caller still knows it -- and signs out every session, this one included.
 */
export interface SelfUpdate {
  full_name?: string | null;
  email?: string | null;
  mobile?: string | null;
  current_password?: string;
  password?: string;
}

export interface LoginResponse {
  token: string;
  expires_at: string;
  user: User;
}

/** Error body shape from api/errors.py. */
export interface ApiError {
  detail: unknown;
  request_id: string;
}

/**
 * How recently a device reported, bucketed for display. Devices are never
 * registered -- one appears the first time it sends data and simply goes
 * quiet when it stops -- so "offline" is inferred from last_seen, not stored.
 */
export type DeviceStatus = 'live' | 'idle' | 'stale' | 'offline';

/** A device paired with its most recent fix, as the map and lists want it. */
export interface DeviceWithFix {
  device: Device;
  latest: Fix | null;
}

/** Mirrors api/schemas.py's VapidKeyOut. */
export interface VapidKey {
  public_key: string;
}

/** The shape `PushSubscription.toJSON()` returns, reshaped for the API. */
export interface PushSubscribeBody {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

// --- geofences ---------------------------------------------------------------

export interface GeoPoint {
  lat: number;
  lng: number;
}

export type GeofenceKind = 'polygon' | 'circle';

/** An area drawn on the map and the vehicles it watches (api/routers/geofences.py). */
export interface Geofence {
  id: number;
  name: string;
  kind: GeofenceKind;
  /** Polygon only: in order, the last joined back to the first. */
  vertices: GeoPoint[] | null;
  /** Circle only. */
  center: GeoPoint | null;
  radius_m: number | null;
  device_ids: string[];
  alert_on_exit: boolean;
  alert_on_enter: boolean;
  owner_id: number;
  owner_username: string | null;
  created_at: string;
  updated_at: string;
}

export interface GeofenceIn {
  name: string;
  kind: GeofenceKind;
  vertices?: GeoPoint[];
  center?: GeoPoint;
  radius_m?: number;
  device_ids: string[];
  alert_on_exit: boolean;
  alert_on_enter: boolean;
}

/** One crossing of a geofence's edge -- a row of the geofence report. */
export interface GeofenceEvent {
  id: number;
  geofence_id: number;
  geofence_name: string;
  device_id: string;
  kind: 'exit' | 'enter';
  latitude: number;
  longitude: number;
  occurred_at: string;
  /** Whether the geofence's settings made this crossing send an alert. */
  alerted: boolean;
}

/** One vehicle's trips over a report window -- GET /stats/report. Rules are
 * the API's (api/reports.py): distance between consecutive fixes, running
 * time while moving (gaps over 10 min excluded), halts = stops of
 * `halt_threshold_minutes` or longer. */
export interface DeviceReport {
  device_id: string;
  distance_km: number;
  max_speed_kmh: number | null;
  running_minutes: number;
  halt_count: number;
  halt_minutes: number;
  longest_halt_minutes: number;
  /** Stops under halt_threshold_minutes. With running, halts and no data
   * these add up to the window. Missing from an older API. */
  short_stop_minutes?: number;
  /** Time not otherwise accounted for (tracker silent, offline). */
  no_data_minutes?: number;
  fix_count: number;
  first_fix_at: string | null;
  last_fix_at: string | null;
}

/** One trip or halt of a vehicle's day -- GET /devices/{id}/timeline. */
export interface TimelineEntry {
  kind: 'trip' | 'halt';
  start: string;
  end: string;
  distance_km?: number;
  running_minutes?: number;
  max_speed_kmh?: number | null;
  /** A trip or halt that began before the window. */
  from_before?: boolean;
  /** A halt still going on at the end of the window. */
  ongoing?: boolean;
}

/** A vehicle's day: its trips and halts, and the trip report's totals, which they add up to. */
export interface DayTimeline {
  device_id: string;
  distance_km: number;
  running_minutes: number;
  halt_count: number;
  halt_minutes?: number;
  max_speed_kmh?: number | null;
  entries: TimelineEntry[];
}

/** A stretch of driving worth a second look -- api/driving.py. */
export interface DrivingEvent {
  kind: 'overspeed' | 'night_drive' | 'long_idle' | 'long_halt';
  at: string;
  minutes: number;
  /** Overspeed only. */
  max_speed_kmh?: number | null;
}

/** One vehicle's driving behaviour over a window -- GET /stats/driving.
 * Rules are the API's (api/driving.py). */
export interface DeviceDriving {
  device_id: string;
  /** 0-100, higher is better; null when the vehicle barely drove. */
  score: number | null;
  distance_km: number;
  driving_minutes: number;
  max_speed_kmh: number | null;
  overspeed_minutes: number;
  night_minutes: number;
  sudden_stops: number;
  sudden_starts: number;
  /** Null when the vehicle has no ignition history yet: unknown, not zero. */
  idle_minutes: number | null;
  /** idle_minutes x the hourly rate asked for; null without a rate. */
  idle_cost?: number | null;
  events: DrivingEvent[];
}

export interface DrivingReport {
  since: string;
  until: string;
  speed_limit_kmh: number;
  /** Lowest score first, unscored vehicles last. */
  devices: DeviceDriving[];
}

/** GET /stats/engine-hours -- ignition-on time per vehicle (api/engine_hours.py). */
export interface EngineDay {
  /** IST calendar day, YYYY-MM-DD. */
  day: string;
  hours: number;
}

export interface DeviceEngineHours {
  device_id: string;
  engine_hours: number;
  sessions: number;
  longest_session_hours: number;
  /** One unbroken stretch with the engine on lasted 24 h or more: check the ignition wire. */
  check_ignition?: boolean;
  days: EngineDay[];
}

export interface EngineHoursReport {
  since: string;
  until: string;
  total_hours: number;
  /** Most hours first. A vehicle that never reported its ignition is not listed. */
  devices: DeviceEngineHours[];
}

export interface TripReport {
  since: string;
  until: string;
  halt_threshold_minutes: number;
  totals: {
    devices: number;
    distance_km: number;
    max_speed_kmh: number | null;
    running_minutes: number;
    halt_count: number;
    halt_minutes: number;
    short_stop_minutes?: number;
    no_data_minutes?: number;
  };
  /** Longest distance first. Scoped server-side to what this account sees. */
  devices: DeviceReport[];
}

/** GET /geofences/report -- per geofence over a window (api/geofence_report.py). */
export interface GeofenceReportRow {
  geofence_id: number;
  name: string;
  entries: number;
  exits: number;
  alerts: number;
  /** Summed across vehicles, enter to exit (open visits run to the window's
   * start or end). */
  time_inside_minutes: number;
  /** The rest of the window, for the same vehicles: each one's inside +
   * outside = the window. Missing from an older API. */
  time_outside_minutes?: number;
  last_event_at: string | null;
  vehicles: {
    device_id: string;
    entries: number;
    exits: number;
    time_inside_minutes: number;
    time_outside_minutes?: number;
    last_event_at: string | null;
  }[];
}

export interface GeofenceReport {
  since: string;
  until: string;
  totals: {
    geofences: number;
    entries: number;
    exits: number;
    alerts: number;
    vehicles: number;
    /** Per vehicle, inside any geofence (overlaps once) and outside all of
     * them, summed over vehicles: inside + outside = vehicles x window.
     * Missing from an older API. */
    window_minutes?: number;
    time_inside_minutes?: number;
    time_outside_minutes?: number;
  };
  /** Every geofence this account can see, most crossings first. */
  geofences: GeofenceReportRow[];
  /** More crossings than one report reads; figures cover the newest. */
  truncated: boolean;
}

export type RelayAction = 'cut' | 'restore';
/** Tracker settings: 'timer' sets the upload interval, 'param' reads settings back. */
export type TrackerAction = 'timer' | 'param' | 'center';
/** WHERE#: the tracker answers with its position, which the server also saves as a new fix. */
export type LocateAction = 'locate';
export type CommandStatus = 'queued' | 'sent' | 'confirmed' | 'failed' | 'expired' | 'superseded';

/** A command to a tracker -- engine cut-off or settings -- GET /devices/{id}/commands.
 * Also the audit log: who asked, when, and what the tracker answered. */
export interface DeviceCommand {
  id: number;
  device_id: string;
  action: RelayAction | TrackerAction | LocateAction;
  /** The exact text sent, e.g. "RELAY,1#". */
  command: string;
  status: CommandStatus;
  requested_by: string | null;
  requested_at: string;
  expires_at: string;
  sent_at: string | null;
  completed_at: string | null;
  /** The tracker's answer, verbatim. */
  reply: string | null;
  /** 'ignition_on', 'no_reply', 'connection_lost', 'tracker_reported_failure'. */
  error: string | null;
}

/** The position a tracker gave in its answer to WHERE#. */
export interface LocatedPosition {
  latitude: number;
  longitude: number;
  speed_kmh: number | null;
  course_deg: number | null;
  /** When the tracker says it is from; null when its answer had no usable time. */
  fixed_at: string | null;
  /** False: no GPS fix, its last known position. */
  gps_fixed: boolean;
}

/** GET /devices/{id}/locate: the newest WHERE# and what it found (any account, for its own vehicles). */
export interface LocateResult {
  device_id: string;
  command: DeviceCommand | null;
  position: LocatedPosition | null;
}

/** One page of the engine cut-off log -- GET /audit/engine (admin). */
export interface EngineAuditPage {
  total: number;
  entries: DeviceCommand[];
}

/** A tracker the gateway accepts at login -- GET /trackers/allowlist. */
export interface AllowedTracker {
  device_id: string;
  added_at: string;
  added_by: string | null;
  /** existing: already reporting when the allowlist was switched on;
   * owner: someone claimed or was assigned it; admin: approved by hand. */
  source: 'existing' | 'owner' | 'admin' | 'auto';
}

/** How the gateway treats a tracker nobody approved -- GET /trackers/settings.
 * auto_approve false is "hold": refused until an admin approves it. */
/** The three maps the app can draw. */
export type MapChoice = 'leaflet' | 'maplibre';

/** GET /map-settings: which map providers an admin switched on. */
export interface MapSettings {
  /** 'google' is the Android app's native Google Maps only; the website never draws it. */
  maps_enabled: (MapChoice | 'google')[];
  changed_at?: string | null;
  changed_by?: string | null;
}

/** GET /ai/status: Ask AI is offered only while an admin has saved a Gemini key. */
export interface AiStatus {
  enabled: boolean;
}

/** One line of an Ask AI conversation, as sent back with the next question. */
export interface AskTurn {
  role: 'user' | 'model';
  text: string;
}

export interface TrackerSettings {
  auto_approve: boolean;
  changed_at: string | null;
  changed_by: string | null;
}

/** An unknown tracker the gateway refused -- GET /trackers/attempts. */
export interface LoginAttempt {
  device_id: string;
  first_seen: string;
  last_seen: string;
  attempts: number;
  last_peer: string | null;
}

/** A device's engine cut-off -- GET /devices/{id}/relay. */
export interface RelayState {
  device_id: string;
  /** Switched on by an admin for this device; off by default. Only a cut
   * needs it -- restore is always allowed. */
  enabled: boolean;
  changed_at: string | null;
  changed_by: string | null;
  commands: DeviceCommand[];
}

/** Settings commands sent to a tracker -- GET /devices/{id}/tracker. */
export interface TrackerState {
  device_id: string;
  commands: DeviceCommand[];
  /** True once a confirmed PARAM# reply or CENTER command says what the tracker has. */
  center_known?: boolean;
  /** The authorised SMS number, masked to its last four digits; null = none set. */
  center_number?: string | null;
}

/** One packet a tracker sent (in) or the gateway sent it (out) while a capture ran. */
export interface PacketLogEntry {
  id: number;
  direction: 'in' | 'out';
  at: string;
  /** "HEARTBEAT", "LOCATION", "LOGIN", ... */
  name: string;
  serial: number | null;
  /** The packet decoded into plain words. */
  summary: string;
  /** The packet as it came, in hex. */
  hex: string;
  crc_ok: boolean;
}

/** GET /devices/{id}/packets -- newest first; `until` is when the capture switches itself off. */
export interface PacketLog {
  capturing: boolean;
  until: string | null;
  packets: PacketLogEntry[];
}

/** POST/DELETE /devices/{id}/packets/capture. */
export interface PacketCaptureState {
  capturing: boolean;
  until: string | null;
}

/** A tracker on sale -- GET /shop/products. Price in rupees. */
export interface Product {
  id: number;
  name: string;
  description: string | null;
  price: number;
  /** False: hidden from customers (admins still see it). */
  active: boolean;
  created_at: string;
}

export interface ProductIn {
  name: string;
  description?: string | null;
  price: number;
  active?: boolean;
}

export type OrderStatus = 'placed' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled';

export interface OrderEvent {
  status: OrderStatus;
  note: string | null;
  changed_by: string | null;
  changed_at: string;
}

/** A customer's order -- GET /shop/orders. Paid cash on delivery. */
export interface Order {
  id: number;
  user_id: number;
  username: string | null;
  product_id: number;
  product_name: string;
  unit_price: number;
  quantity: number;
  total: number;
  contact_name: string;
  phone: string;
  address: string;
  city: string;
  state: string | null;
  pincode: string;
  notes: string | null;
  payment_method: 'cod';
  status: OrderStatus;
  tracking: string | null;
  /** Admins only; null for customers. */
  admin_note: string | null;
  device_ids: string[];
  created_at: string;
  updated_at: string;
  /** Oldest first. */
  events: OrderEvent[];
}

export interface OrderCreate {
  product_id: number;
  quantity: number;
  contact_name: string;
  phone: string;
  address: string;
  city: string;
  state?: string | null;
  pincode: string;
  notes?: string | null;
}

/** Admin: only the fields sent change. */
export interface OrderUpdate {
  status?: OrderStatus;
  note?: string | null;
  tracking?: string | null;
  admin_note?: string | null;
  device_ids?: string[];
}

/** One week's server log file (admin): `19102026_25102026.log`, Monday to Sunday IST. */
export interface LogFile {
  name: string;
  week_start: string;
  week_end: string;
  packets: boolean;
  size_bytes: number;
  modified_at: string;
}

/** One record of a log file; `at` is UTC, shown in IST. */
export interface LogEntry {
  line: number;
  at: string;
  level: string | null;
  source: 'api' | 'gateway' | 'packets';
  logger: string | null;
  request_id: string | null;
  message: string;
  details: string | null;
}

export interface LogPage {
  name: string;
  page: number;
  size: number;
  total: number;
  pages: number;
  entries: LogEntry[];
}

export type ServerLogLevel = 'ERROR' | 'WARNING';

/** One notification a vehicle raised -- a row of the server's alerts history (GET /alerts). */
export type ServerAlertKind =
  | 'moving'
  | 'stopped'
  | 'ignition_on'
  | 'ignition_off'
  | 'geofence_enter'
  | 'geofence_exit'
  | 'overspeed'
  | 'harsh_braking'
  | 'harsh_acceleration'
  | 'power_cut'
  | 'sos'
  | 'tamper'
  | 'low_battery'
  | 'anti_theft'
  | 'idle'
  | 'subscription_expiring'
  | 'sim_expiring';

export interface ServerAlert {
  id: number;
  device_id: string;
  kind: ServerAlertKind;
  occurred_at: string;
  /** When the server learned of it. Minutes after occurred_at: the tracker was offline and uploaded later. */
  recorded_at?: string | null;
  latitude: number | null;
  longitude: number | null;
  speed_kmh: number | null;
  from_kmh: number | null;
  limit_kmh: number | null;
  geofence_id: number | null;
  geofence_name: string | null;
}

export interface AlertPage {
  page: number;
  size: number;
  total: number;
  pages: number;
  entries: ServerAlert[];
}

export interface AlertUnread {
  unread: number;
  seen_id: number;
}

export interface SpeedLimit {
  device_id: string;
  limit_kmh: number;
}

export interface TrendWeek {
  week_start: string;
  distance_km: number;
  halt_count: number;
  halt_minutes: number;
  vehicles: number;
  avg_score: number | null;
  partial: boolean;
}

export interface TrendReport {
  weeks: TrendWeek[];
}

/** What the TCP gateway last reported about itself (GET /system/health, admin). */
export interface GatewayHealth {
  running: boolean;
  started_at: string;
  updated_at: string;
  connected: number;
  packets_per_min: number;
  packets_total: number;
  last_packet_at: string | null;
}

/** GET /system/health (admin). */
export interface SystemHealth {
  db_bytes: number | null;
  last_fix_at: string | null;
  fixes_last_hour: number;
  trackers_reporting: number;
  trackers_known: number;
  total_fixes: number;
  backup_at: string | null;
  backup_bytes: number | null;
  backup_count: number;
  errors_this_week: number | null;
  uptime_seconds: number | null;
  maintenance_at?: string | null;
  maintenance_backup_ok?: boolean | null;
  /** Last Google Drive copy: ok, failed, or off (not set up). */
  drive_status?: 'ok' | 'failed' | 'off' | null;
  drive_note?: string | null;
  /** Null until a gateway that reports has run. */
  gateway?: GatewayHealth | null;
  checked_at: string;
}

/** GET /system/usage (admin): API requests per account today (IST). */
export interface AccountUsage {
  user_id: number;
  username: string;
  role: string;
  requests: number;
  writes: number;
  last_at: string | null;
  areas: Record<string, number>;
}
export interface UsageReport {
  day: string;
  accounts: AccountUsage[];
}

/** GET /system/slow (admin): the slowest API routes since the API process started. */
export interface SlowRoute {
  route: string;
  count: number;
  avg_ms: number;
  p95_ms: number;
  max_ms: number;
  slow: number;
  errors: number;
  last_at: string;
}
export interface SlowReport {
  since: string;
  slow_ms: number;
  routes: SlowRoute[];
}

/** One entry of the admin audit log (GET /audit/events). */
export interface AuditEvent {
  id: number;
  at: string;
  actor_id: number | null;
  actor: string;
  /** login, login_failed, user.create, user.update, subscription.set, subscription.clear,
   * relay.enable, relay.password_failed, product.update, order.update, announcement.create,
   * announcement.end. */
  action: string;
  target: string | null;
  detail: string | null;
  ip: string | null;
}

export interface AuditPage {
  total: number;
  entries: AuditEvent[];
}

export type AnnouncementLevel = 'info' | 'warning' | 'critical';

/** A notice an admin wrote for every account (GET /announcements). */
export interface Announcement {
  id: number;
  title: string;
  body: string;
  level: AnnouncementLevel;
  author: string;
  created_at: string;
  starts_at: string;
  ends_at: string;
  /** The accounts it is for; null means everyone. */
  user_ids?: number[] | null;
  /** Their usernames, filled in by GET /announcements/all. */
  audience?: string[] | null;
}

/** POST /announcements (admin). `ends_at` defaults to 7 days, at most 60. */
export interface AnnouncementCreate {
  title: string;
  body: string;
  level: AnnouncementLevel;
  ends_at?: string;
  push?: boolean;
  /** Only these accounts see it (and get the push). Omit for everyone. */
  user_ids?: number[];
}

/** Failed sign-ins from one address for one account (GET /audit/failed-logins). */
export interface FailedLogin {
  /** Null when the account does not exist. */
  username: string | null;
  ip: string | null;
  attempts: number;
  last_at: string;
}

/** One answer of GET /addresses: "Road, area, city", or null while not known yet. */
/** One spot a vehicle stood at for 10+ minutes, every visit added up (GET /devices/{id}/top-places). */
export interface TopPlace {
  latitude: number;
  longitude: number;
  visits: number;
  total_minutes: number;
  longest_minutes: number;
  last_visit: string;
}

/** A name for a spot ("Home", "Depot"): your own, or one an admin shared with everybody. */
export interface SavedPlace {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  radius_m: number;
  shared: boolean;
  owner_id: number;
}

export interface SavedPlaceInput {
  name: string;
  latitude: number;
  longitude: number;
  radius_m: number;
  /** Admin only; ignored for anyone else. */
  shared: boolean;
}

/** GET /road-paths: the likely road across one gap in a route. */
export interface RoadPathAnswer {
  /** [lat, lng] from the first position to the second along the road; null: no plausible road, or not yet. */
  path: [number, number][] | null;
  /** Not routed yet: ask again shortly. */
  pending: boolean;
}

export interface AddressAnswer {
  latitude: number;
  longitude: number;
  address: string | null;
}

/** One tracker's report-interval setting, as the server knows it (GET /tracker-intervals). */
export interface TrackerIntervalSetting {
  /** Seconds between positions while the ignition is on. */
  moving_s: number;
  /** Seconds between positions while the ignition is off. */
  parked_s: number;
  status: string;
  at: string;
}

export interface TrackerIntervalRow {
  device_id: string;
  name: string | null;
  last_seen: string | null;
  /** What the tracker confirmed; null = never set, it runs its own default. */
  current: TrackerIntervalSetting | null;
  /** Asked for and not confirmed yet (queued or sent). */
  pending: TrackerIntervalSetting | null;
  /** Why the newest request did not go through ("no_reply", "expired", ...), if it did not. */
  last_error: string | null;
}

export interface TrackerIntervalsResult {
  queued: number;
  device_ids: string[];
}

/** One kind of app crash -- GET /crashes (admin): the newest report of it and how often it happened. */
export interface CrashGroup {
  fingerprint: string;
  count: number;
  first_at: string;
  last_at: string;
  error: string;
  trace: string | null;
  screen: string | null;
  app_version: string;
  android_version: string;
  device_model: string;
}

/** Whether a tracker's ignition wire looks connected: ok, never reported (unknown), always off although the vehicle drove (stuck_off), or on for days (stuck_on). */
export type IgnitionHealthStatus = 'ok' | 'unknown' | 'stuck_off' | 'stuck_on';

/** One vehicle whose ignition wire looks wrong (GET /ignition-health lists only those). */
export interface IgnitionHealthEntry {
  device_id: string;
  status: IgnitionHealthStatus;
}

export type AttentionKind =
  | 'ignition_unknown'
  | 'ignition_stuck_off'
  | 'ignition_stuck_on'
  | 'battery_low'
  | 'sim_expiring'
  | 'sim_expired';

/** One thing to fix on a tracker (GET /trackers/attention). `detail` is a date for the SIM kinds. */
export interface AttentionIssue {
  kind: AttentionKind;
  detail: string | null;
}

export interface TrackerAttention {
  device_id: string;
  name: string | null;
  issues: AttentionIssue[];
}

export type SupportStatus = 'open' | 'closed';

export interface SupportTicket {
  id: number;
  subject: string;
  status: SupportStatus;
  device_id: string | null;
  user_id: number;
  user_name: string;
  created_at: string;
  updated_at: string;
  last_message_at: string;
  message_count: number;
  /** The start of the newest message. */
  last_message: string;
  /** Something the caller has not read yet. */
  unread: boolean;
}

export interface SupportMessage {
  id: number;
  author_id: number | null;
  author_role: 'customer' | 'admin';
  author_name: string;
  body: string;
  created_at: string;
}

export interface SupportTicketDetail extends SupportTicket {
  app_version: string | null;
  messages: SupportMessage[];
}

export interface SupportTicketInput {
  subject: string;
  message: string;
  device_id?: string | null;
  app_version?: string | null;
}
