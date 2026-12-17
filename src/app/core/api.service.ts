import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, tap } from 'rxjs';

import { Capacitor } from '@capacitor/core';
import { environment } from '../../environments/environment';
import { ApiCache } from './api-cache';
import {
  AddressAnswer,
  RoadPathAnswer,
  AiStatus,
  AskTurn,
  TopPlace,
  IgnitionHealthEntry,
  IgnitionHealthStatus,
  SupportMessage,
  SupportStatus,
  SupportTicket,
  SupportTicketDetail,
  SupportTicketInput,
  TrackerAttention,
  AllowedTracker,
  Announcement,
  AnnouncementCreate,
  Device,
  DailyPositionReport,
  DayTimeline,
  DeviceClaimRequest,
  DeviceCommand,
  DeviceProfile,
  DeviceProfileUpdate,
  DeviceSubscription,
  DeviceSubscriptionHistoryEntry,
  DeviceSubscriptionUpdate,
  DrivingReport,
  CrashGroup,
  EngineAuditPage,
  TrendReport,
  EngineHoursReport,
  Fix,
  FixBucket,
  Geofence,
  GeofenceEvent,
  GeofenceIn,
  GeofenceReport,
  Health,
  IngestAccepted,
  LocationIn,
  LogFile,
  LogPage,
  LoginAttempt,
  LoginResponse,
  Order,
  OrderCreate,
  OrderStatus,
  OrderUpdate,
  Product,
  ProductIn,
  PushSubscribeBody,
  RelayAction,
  PacketCaptureState,
  PacketLog,
  RelayState,
  SecretCodeLocation,
  SecretCodeResponse,
  SelfUpdate,
  ServerLogLevel,
  SignupRequest,
  StatsSummary,
  TrackerSettings,
  MapSettings,
  TrackerIntervalRow,
  TrackerIntervalsResult,
  TrackerState,
  LocateResult,
  TripReport,
  User,
  UserCreate,
  UserUpdate,
  VapidKey,
  AlertPage,
  AlertUnread,
  ServerAlertKind,
  SpeedLimit,
  AuditPage,
  FailedLogin,
  SystemHealth,
  SlowReport,
  UsageReport,
  SavedPlace,
  SavedPlaceInput,
} from './models';

/** Geofences change only when edited, and edits here clear the memory. */
const GEOFENCES_TTL_MS = 5 * 60_000;

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/api/v1`;
  private readonly cache = inject(ApiCache);

  health(): Observable<Health> {
    return this.http.get<Health>(`${this.base}/health`);
  }

  summary(activeMinutes = 15, recentHours = 24): Observable<StatsSummary> {
    const params = new HttpParams()
      .set('active_minutes', activeMinutes)
      .set('recent_hours', recentHours);
    return this.http.get<StatsSummary>(`${this.base}/stats/summary`, { params });
  }

  /** Per-vehicle trips over [since, until] -- at most 31 days. */
  tripReport(since: string, until: string): Observable<TripReport> {
    const params = new HttpParams().set('since', since).set('until', until);
    return this.http.get<TripReport>(`${this.base}/stats/report`, { params });
  }

  /** Per-vehicle driving score and the stretches behind it over
   * [since, until] -- at most 8 days. */
  drivingReport(
    since: string,
    until: string,
    speedLimitKmh: number,
    idleCostPerHour = 0,
  ): Observable<DrivingReport> {
    let params = new HttpParams()
      .set('since', since)
      .set('until', until)
      .set('speed_limit_kmh', speedLimitKmh);
    if (idleCostPerHour > 0) {
      params = params.set('idle_cost_per_hour', idleCostPerHour);
    }
    return this.http.get<DrivingReport>(`${this.base}/stats/driving`, { params });
  }

  /** The engine cut-off log, newest first (admin only). */
  /** Admin: GET /system/health. */
  systemHealth(): Observable<SystemHealth> {
    return this.http.get<SystemHealth>(`${this.base}/system/health`);
  }

  /** GET /addresses -- street addresses for up to 20 `lat,lng` points, in order (null: not known yet). */
  addresses(points: string[]): Observable<AddressAnswer[]> {
    return this.http.get<AddressAnswer[]>(`${this.base}/addresses`, {
      params: new HttpParams().set('points', points.join('|')),
    });
  }

  /** GET /road-paths -- the likely road across up to 30 gaps (`from_lat,from_lng,to_lat,to_lng,seconds`), in order. */
  roadPaths(gaps: string[]): Observable<RoadPathAnswer[]> {
    return this.http.get<RoadPathAnswer[]>(`${this.base}/road-paths`, {
      params: new HttpParams().set('gaps', gaps.join('|')),
    });
  }

  /** GET /announcements -- the notices showing now, critical first (any signed-in account). */
  announcements(): Observable<Announcement[]> {
    return this.http.get<Announcement[]>(`${this.base}/announcements`);
  }

  /** Admin: GET /announcements/all -- every notice, ended or not, newest first. */
  allAnnouncements(): Observable<Announcement[]> {
    return this.http.get<Announcement[]>(`${this.base}/announcements/all`);
  }

  /** Admin: POST /announcements. */
  createAnnouncement(body: AnnouncementCreate): Observable<Announcement> {
    return this.http.post<Announcement>(`${this.base}/announcements`, body);
  }

  /** Admin: DELETE /announcements/{id} -- ends it now; it stays in the list. */
  endAnnouncement(id: number): Observable<Announcement> {
    return this.http.delete<Announcement>(`${this.base}/announcements/${id}`);
  }

  /** Admin: GET /audit/events -- sign-ins and admin changes, newest first. */
  auditEvents(query: { action?: string; page?: number; size?: number }): Observable<AuditPage> {
    let params = new HttpParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) {
        params = params.set(key, String(value));
      }
    }
    return this.http.get<AuditPage>(`${this.base}/audit/events`, { params });
  }

  /** Admin: GET /crashes -- each kind of app crash once, newest first. */
  crashes(): Observable<CrashGroup[]> {
    return this.http.get<CrashGroup[]>(`${this.base}/crashes`);
  }

  /** Admin: GET /audit/failed-logins -- failed sign-ins by account and address. */
  failedLogins(hours = 24): Observable<FailedLogin[]> {
    return this.http.get<FailedLogin[]>(`${this.base}/audit/failed-logins`, {
      params: new HttpParams().set('hours', hours),
    });
  }

  /** Admin: GET /system/slow -- the slowest API routes since the API restarted. */
  systemSlow(): Observable<SlowReport> {
    return this.http.get<SlowReport>(`${this.base}/system/slow`);
  }

  /** Admin: GET /system/usage. */
  systemUsage(): Observable<UsageReport> {
    return this.http.get<UsageReport>(`${this.base}/system/usage`);
  }

  engineAudit(page: number, size: number, action: 'cut' | 'restore' | null): Observable<EngineAuditPage> {
    let params = new HttpParams().set('page', page).set('size', size);
    if (action) {
      params = params.set('action', action);
    }
    return this.http.get<EngineAuditPage>(`${this.base}/audit/engine`, { params });
  }

  /** Week-on-week distance, halts and driving score, optionally scoped to one vehicle. */
  trend(weeks = 8, deviceId?: string | null): Observable<TrendReport> {
    let params = new HttpParams().set('weeks', weeks);
    if (deviceId) {
      params = params.set('device_id', deviceId);
    }
    return this.http.get<TrendReport>(`${this.base}/stats/trend`, { params });
  }

  /** A report as a CSV file (the same figures, scoping and limits as the report itself). */
  exportCsv(
    kind: 'report' | 'driving' | 'engine-hours',
    since: string,
    until: string,
    extra: Record<string, string | number> = {},
  ): Observable<Blob> {
    let params = new HttpParams().set('since', since).set('until', until);
    for (const [key, value] of Object.entries(extra)) {
      params = params.set(key, value);
    }
    return this.http.get(`${this.base}/stats/${kind}.csv`, { params, responseType: 'blob' });
  }

  /** Ignition-on time per vehicle over [since, until] -- at most 92 days. */
  engineHours(since: string, until: string): Observable<EngineHoursReport> {
    const params = new HttpParams().set('since', since).set('until', until);
    return this.http.get<EngineHoursReport>(`${this.base}/stats/engine-hours`, { params });
  }

  fixesOverTime(hours = 24, bucketMinutes = 60): Observable<FixBucket[]> {
    const params = new HttpParams()
      .set('hours', hours)
      .set('bucket_minutes', bucketMinutes);
    return this.http.get<FixBucket[]>(`${this.base}/stats/fixes`, { params });
  }

  /** Admin: daily stored position counts by tracker, using the IST date received by the database. */
  dailyPositions(since: string, until: string): Observable<DailyPositionReport> {
    const params = new HttpParams().set('since', since).set('until', until);
    return this.http.get<DailyPositionReport>(`${this.base}/stats/positions/daily`, { params });
  }

  /** The vehicles this account can see; with `archived`, only the ones an admin has hidden. */
  devices(archived = false): Observable<Device[]> {
    return archived
      ? this.http.get<Device[]>(`${this.base}/devices`, { params: new HttpParams().set('archived', 'true') })
      : this.http.get<Device[]>(`${this.base}/devices`);
  }

  /** Admin: hide a vehicle from the lists and the map (archive), or bring it back. */
  setDeviceArchived(deviceId: string, archived: boolean): Observable<{ device_id: string; archived: boolean }> {
    return this.http.put<{ device_id: string; archived: boolean }>(
      `${this.base}/devices/${encodeURIComponent(deviceId)}/archived`,
      { archived },
    );
  }

  /**
   * A device's display name and/or map marker -- cosmetic only, stored
   * server-side so it is the same on every account that can see the device
   * and on the live map for all of them, unlike the old per-browser
   * localStorage version. Any signed-in account that can see the device may
   * call this, not just an admin.
   */
  updateDeviceProfile(deviceId: string, body: DeviceProfileUpdate): Observable<DeviceProfile> {
    return this.http.patch<DeviceProfile>(
      `${this.base}/devices/${encodeURIComponent(deviceId)}`,
      body,
    );
  }

  latest(deviceId: string): Observable<Fix> {
    return this.http.get<Fix>(`${this.base}/devices/${encodeURIComponent(deviceId)}/latest`);
  }

  /**
   * The most recent fix for every device this account can see, keyed by
   * device_id -- one request instead of one per device. A device with no
   * fixes (or a lapsed subscription) is simply absent from the map rather
   * than a null entry.
   */
  latestAll(): Observable<Record<string, Fix>> {
    return this.http.get<Record<string, Fix>>(`${this.base}/devices/latest`);
  }

  /**
   * `since` and `until` are both inclusive and both optional, so this serves a
   * rolling window and a closed date range alike. Pass ISO strings in UTC --
   * the API treats a naive timestamp as ambiguous.
   */
  history(
    deviceId: string,
    limit = 100,
    since?: string,
    until?: string,
    byFixTime = false,
  ): Observable<Fix[]> {
    let params = new HttpParams().set('limit', limit);
    if (since) {
      params = params.set('since', since);
    }
    if (until) {
      params = params.set('until', until);
    }
    // Window and order by the tracker's GPS time, so a backlog it uploaded
    // late (even after midnight) lands in the day it belongs to. Page with
    // the oldest fix's fixTime as the next `until`.
    if (byFixTime && since) {
      params = params.set('by', 'fix');
    }
    return this.http.get<Fix[]>(
      `${this.base}/devices/${encodeURIComponent(deviceId)}/locations`,
      { params },
    );
  }

  /** A vehicle's trips and halts in [since, until], with their totals (the History page). */
  dayTimeline(deviceId: string, since: string, until: string): Observable<DayTimeline> {
    return this.http.get<DayTimeline>(
      `${this.base}/devices/${encodeURIComponent(deviceId)}/timeline`,
      { params: new HttpParams().set('since', since).set('until', until) },
    );
  }

  /**
   * Report a position over HTTP. GT06 trackers never take this path -- they
   * speak binary to the TCP gateway -- so this exists for the simulator and
   * for phone clients. The key is sent per call rather than held in an
   * interceptor: the dashboard is a read-only app that happens to be able to
   * write, and nothing else should carry the header by default.
   */
  ingest(body: LocationIn, apiKey: string): Observable<IngestAccepted> {
    return this.http.post<IngestAccepted>(`${this.base}/ingest/location`, body, {
      headers: { 'X-API-Key': apiKey },
    });
  }

  // --- accounts ---
  //
  // The bearer token is attached by authInterceptor rather than passed in
  // here: unlike the ingest key, every one of these calls needs it, and a
  // screen should not be able to forget.

  login(username: string, password: string): Observable<LoginResponse> {
    return this.http.post<LoginResponse>(`${this.base}/auth/login`, { username, password });
  }

  /** "The app is open": the only thing besides signing in that moves the account's last-active time. */
  markActive(): Observable<void> {
    // Which app is open, so an admin can see who is on an old version: ios in the iPhone app, else web.
    const platform = Capacitor.getPlatform() === 'ios' ? 'ios' : 'web';
    return this.http.post<void>(`${this.base}/auth/active`, { platform, version: environment.version });
  }

  /** Admin support: a 30-minute read-only session that shows the app as this account sees it. */
  viewAs(userId: number): Observable<LoginResponse> {
    return this.http.post<LoginResponse>(`${this.base}/users/${userId}/view-as`, {});
  }

  /**
   * Create an account and claim a device with it in one call -- see
   * api/routers/users.py's signup. Returns the same shape as login, so a
   * successful signup can sign the person straight in.
   */
  signup(body: SignupRequest): Observable<LoginResponse> {
    return this.http.post<LoginResponse>(`${this.base}/auth/signup`, body);
  }

  /** A second (or third...) device for an account that already exists. */
  claimDevice(body: DeviceClaimRequest): Observable<Device> {
    return this.http.post<Device>(`${this.base}/devices/claim`, body);
  }

  /** Admin only -- hands a device back to nobody so a new owner can claim it. */
  releaseDevice(deviceId: string): Observable<void> {
    return this.http.delete<void>(`${this.base}/devices/${encodeURIComponent(deviceId)}/claim`);
  }

  logout(): Observable<void> {
    return this.http.post<void>(`${this.base}/auth/logout`, {});
  }

  me(): Observable<User> {
    return this.http.get<User>(`${this.base}/auth/me`);
  }

  /**
   * Self-service profile editing -- see api/schemas.py's SelfUpdate for why
   * this is narrower than UserUpdate. Changing the password signs out every
   * session, this one included; the caller is responsible for reacting to
   * that (see Settings' changePassword()).
   */
  /** DELETE /auth/me: the account holder deletes their own account and its data. */
  deleteMe(currentPassword: string): Observable<void> {
    return this.http.delete<void>(`${this.base}/auth/me`, {
      body: { current_password: currentPassword },
    });
  }

  updateMe(body: SelfUpdate): Observable<User> {
    return this.http.patch<User>(`${this.base}/auth/me`, body);
  }

  users(): Observable<User[]> {
    return this.http.get<User[]>(`${this.base}/users`);
  }

  createUser(body: UserCreate): Observable<User> {
    return this.http.post<User>(`${this.base}/users`, body);
  }

  updateUser(userId: number, body: UserUpdate): Observable<User> {
    return this.http.patch<User>(`${this.base}/users/${userId}`, body);
  }

  // --- device subscriptions ---
  //
  // Billing state on the device, not the account -- see api/routers/devices.py.
  // Admin only; a non-admin's call 403s. installed_at and sim_expiry_date are
  // informational and never hide a device, unlike subscription_end_date.

  deviceSubscription(deviceId: string): Observable<DeviceSubscription> {
    return this.http.get<DeviceSubscription>(
      `${this.base}/devices/${encodeURIComponent(deviceId)}/subscription`,
    );
  }

  // --- anti-theft mode (api/routers/antitheft.py) ---

  antiTheftIds(): Observable<{ device_ids: string[] }> {
    return this.http.get<{ device_ids: string[] }>(`${this.base}/anti-theft`);
  }

  setAntiTheft(deviceId: string, enabled: boolean): Observable<{ device_id: string; enabled: boolean }> {
    return this.http.put<{ device_id: string; enabled: boolean }>(
      `${this.base}/devices/${encodeURIComponent(deviceId)}/anti-theft`,
      { enabled },
    );
  }

  /** The account's vehicles whose ignition wire looks wrong; healthy ones are absent. */
  ignitionHealthList(): Observable<IgnitionHealthEntry[]> {
    return this.http.get<IgnitionHealthEntry[]>(`${this.base}/ignition-health`);
  }

  // --- support tickets (api/routers/support.py) ---

  supportTickets(status?: SupportStatus): Observable<SupportTicket[]> {
    const params = status ? new HttpParams().set('status', status) : undefined;
    return this.http.get<SupportTicket[]>(`${this.base}/support/tickets`, { params });
  }

  supportTicket(id: number): Observable<SupportTicketDetail> {
    return this.http.get<SupportTicketDetail>(`${this.base}/support/tickets/${id}`);
  }

  openSupportTicket(body: SupportTicketInput): Observable<SupportTicketDetail> {
    return this.http.post<SupportTicketDetail>(`${this.base}/support/tickets`, body);
  }

  replySupport(id: number, body: string): Observable<SupportMessage> {
    return this.http.post<SupportMessage>(`${this.base}/support/tickets/${id}/messages`, { body });
  }

  setSupportStatus(id: number, status: SupportStatus): Observable<SupportTicketDetail> {
    return this.http.patch<SupportTicketDetail>(`${this.base}/support/tickets/${id}`, { status });
  }

  supportUnread(): Observable<{ unread: number }> {
    return this.http.get<{ unread: number }>(`${this.base}/support/unread`);
  }

  /** Admin: every tracker with something to fix (ignition wire, battery, SIM). */
  trackersAttention(): Observable<TrackerAttention[]> {
    return this.http.get<TrackerAttention[]>(`${this.base}/trackers/attention`);
  }

  /** Does the tracker's ignition wire look connected? (api/ignition_health.py) */
  ignitionHealth(deviceId: string): Observable<{ device_id: string; status: IgnitionHealthStatus }> {
    return this.http.get<{ device_id: string; status: IgnitionHealthStatus }>(
      `${this.base}/devices/${encodeURIComponent(deviceId)}/ignition-health`,
    );
  }

  // --- top places (api/routers/places.py) ---

  topPlaces(deviceId: string, days: number): Observable<TopPlace[]> {
    return this.http.get<TopPlace[]>(`${this.base}/devices/${encodeURIComponent(deviceId)}/top-places`, {
      params: new HttpParams().set('days', days),
    });
  }

  // --- saved places (api/routers/saved_places.py) ---

  savedPlaces(): Observable<SavedPlace[]> {
    return this.http.get<SavedPlace[]>(`${this.base}/saved-places`);
  }

  addSavedPlace(body: SavedPlaceInput): Observable<SavedPlace> {
    return this.http.post<SavedPlace>(`${this.base}/saved-places`, body);
  }

  updateSavedPlace(id: number, body: SavedPlaceInput): Observable<SavedPlace> {
    return this.http.put<SavedPlace>(`${this.base}/saved-places/${id}`, body);
  }

  deleteSavedPlace(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/saved-places/${id}`);
  }

  // --- server logs (admin only) ---
  //
  // The weekly warning/error files the API and the gateway write; see
  // api/routers/logs.py.

  logFiles(): Observable<LogFile[]> {
    return this.http.get<LogFile[]>(`${this.base}/logs`);
  }

  logEntries(
    name: string,
    opts: { page?: number; size?: number; level?: ServerLogLevel | null; q?: string },
  ): Observable<LogPage> {
    let params = new HttpParams()
      .set('page', String(opts.page ?? 1))
      .set('size', String(opts.size ?? 50));
    if (opts.level) params = params.set('level', opts.level);
    if (opts.q?.trim()) params = params.set('q', opts.q.trim());
    return this.http.get<LogPage>(`${this.base}/logs/${encodeURIComponent(name)}/entries`, { params });
  }

  logLevel(): Observable<{ level: string; saved: boolean }> {
    return this.http.get<{ level: string; saved: boolean }>(`${this.base}/logs/level`);
  }

  setLogLevel(level: ServerLogLevel): Observable<{ level: string; saved: boolean }> {
    return this.http.put<{ level: string; saved: boolean }>(`${this.base}/logs/level`, { level });
  }

  // --- tracker allowlist (admin only) ---
  //
  // Which IMEIs the gateway accepts at login; see api/routers/trackers.py.

  allowedTrackers(): Observable<AllowedTracker[]> {
    return this.http.get<AllowedTracker[]>(`${this.base}/trackers/allowlist`);
  }

  allowTracker(deviceId: string): Observable<AllowedTracker> {
    return this.http.post<AllowedTracker>(`${this.base}/trackers/allowlist`, {
      device_id: deviceId,
    });
  }

  removeTracker(deviceId: string): Observable<void> {
    return this.http.delete<void>(
      `${this.base}/trackers/allowlist/${encodeURIComponent(deviceId)}`,
    );
  }

  trackerAttempts(): Observable<LoginAttempt[]> {
    return this.http.get<LoginAttempt[]>(`${this.base}/trackers/attempts`);
  }

  trackerSettings(): Observable<TrackerSettings> {
    return this.http.get<TrackerSettings>(`${this.base}/trackers/settings`);
  }

  /** Which map providers are enabled, readable by any signed-in viewer. */
  mapSettings(): Observable<MapSettings> {
    return this.http.get<MapSettings>(`${this.base}/map-settings`);
  }

  /** Admin only; only the fields sent change. */
  setMapSettings(changes: Partial<MapSettings>): Observable<MapSettings> {
    return this.http.put<MapSettings>(`${this.base}/map-settings`, changes);
  }

  /** Whether Ask AI is set up. The Gemini key itself never reaches the browser. */
  aiStatus(): Observable<AiStatus> {
    return this.http.get<AiStatus>(`${this.base}/ai/status`);
  }

  /** Admin only. An empty key removes it and hides Ask AI. */
  setGeminiKey(key: string): Observable<AiStatus> {
    return this.http.put<AiStatus>(`${this.base}/ai/settings`, { gemini_api_key: key });
  }

  /** A question about the caller's own vehicles; the server asks Gemini. */
  askAi(question: string, history: AskTurn[]): Observable<{ answer: string }> {
    return this.http.post<{ answer: string }>(`${this.base}/ai/ask`, { question, history });
  }

  /** On: any new tracker is admitted at once. Off: held for approval. */
  setTrackerAutoApprove(autoApprove: boolean): Observable<TrackerSettings> {
    return this.http.put<TrackerSettings>(`${this.base}/trackers/settings`, {
      auto_approve: autoApprove,
    });
  }

  dismissTrackerAttempt(deviceId: string): Observable<void> {
    return this.http.delete<void>(
      `${this.base}/trackers/attempts/${encodeURIComponent(deviceId)}`,
    );
  }

  // --- engine cut-off (admin only) ---
  //
  // A cut is refused (409) unless the ignition is off; the gateway checks
  // again at delivery. See api/routers/devices.py.

  /** A cut needs the admin's own password; a restore never does. */
  sendRelayCommand(
    deviceId: string,
    action: RelayAction,
    password?: string,
  ): Observable<DeviceCommand> {
    return this.http.post<DeviceCommand>(
      `${this.base}/devices/${encodeURIComponent(deviceId)}/relay`,
      action === 'cut' ? { action, password } : { action },
    );
  }

  /** The switch and recent commands in one call. */
  relayState(deviceId: string, limit = 5): Observable<RelayState> {
    const params = new HttpParams().set('limit', limit);
    return this.http.get<RelayState>(
      `${this.base}/devices/${encodeURIComponent(deviceId)}/relay`,
      { params },
    );
  }

  setRelayEnabled(deviceId: string, enabled: boolean): Observable<RelayState> {
    return this.http.put<RelayState>(
      `${this.base}/devices/${encodeURIComponent(deviceId)}/relay/enabled`,
      { enabled },
    );
  }

  // --- tracker settings (admin only) ---

  trackerState(deviceId: string, limit = 5): Observable<TrackerState> {
    const params = new HttpParams().set('limit', limit);
    return this.http.get<TrackerState>(
      `${this.base}/devices/${encodeURIComponent(deviceId)}/tracker`,
      { params },
    );
  }

  /** Queues the tracker's TIMER,T1,T2#. */
  setTrackerInterval(deviceId: string, movingS: number, parkedS: number): Observable<DeviceCommand> {
    return this.http.post<DeviceCommand>(
      `${this.base}/devices/${encodeURIComponent(deviceId)}/tracker/interval`,
      { moving_s: movingS, parked_s: parkedS },
    );
  }

  /** Queues CENTER,A,<number># (null: CENTER,D#) -- the one number allowed to text the tracker. */
  setTrackerCenter(deviceId: string, number: string | null): Observable<DeviceCommand> {
    return this.http.post<DeviceCommand>(
      `${this.base}/devices/${encodeURIComponent(deviceId)}/tracker/center`,
      { number },
    );
  }

  /** Admin: the packets captured from one tracker, newest first; `afterId` fetches only newer ones. */
  trackerPackets(deviceId: string, afterId = 0, limit = 100): Observable<PacketLog> {
    const params = new HttpParams().set('limit', limit).set('after_id', afterId);
    return this.http.get<PacketLog>(`${this.base}/devices/${encodeURIComponent(deviceId)}/packets`, {
      params,
    });
  }

  /** Admin: record this tracker's packets for a while (it switches itself off). */
  startPacketCapture(deviceId: string, minutes = 30): Observable<PacketCaptureState> {
    return this.http.post<PacketCaptureState>(
      `${this.base}/devices/${encodeURIComponent(deviceId)}/packets/capture`,
      { minutes },
    );
  }

  stopPacketCapture(deviceId: string): Observable<PacketCaptureState> {
    return this.http.delete<PacketCaptureState>(
      `${this.base}/devices/${encodeURIComponent(deviceId)}/packets/capture`,
    );
  }

  /** Admin: every tracker's report interval -- confirmed, waiting, or failed. */
  trackerIntervals(): Observable<TrackerIntervalRow[]> {
    return this.http.get<TrackerIntervalRow[]>(`${this.base}/tracker-intervals`);
  }

  /** Admin: queue one interval for several trackers; `parkedS` omitted keeps each one's own. */
  setTrackerIntervals(deviceIds: string[], movingS: number, parkedS?: number): Observable<TrackerIntervalsResult> {
    return this.http.post<TrackerIntervalsResult>(`${this.base}/tracker-intervals`, {
      device_ids: deviceIds,
      moving_s: movingS,
      ...(parkedS === undefined ? {} : { parked_s: parkedS }),
    });
  }

  /** Admin: queues WHERE#; the tracker's answer is saved as a new position. */
  locateDevice(deviceId: string): Observable<DeviceCommand> {
    return this.http.post<DeviceCommand>(
      `${this.base}/devices/${encodeURIComponent(deviceId)}/locate`,
      {},
    );
  }

  /** Admin: the newest WHERE# and the position the tracker answered with. */
  locateResult(deviceId: string): Observable<LocateResult> {
    return this.http.get<LocateResult>(`${this.base}/devices/${encodeURIComponent(deviceId)}/locate`);
  }

  /** Queues PARAM#; the tracker's answer arrives as the command's reply. */
  readTrackerParams(deviceId: string): Observable<DeviceCommand> {
    return this.http.post<DeviceCommand>(
      `${this.base}/devices/${encodeURIComponent(deviceId)}/tracker/params`,
      {},
    );
  }

  deviceCommands(deviceId: string, limit = 5): Observable<DeviceCommand[]> {
    const params = new HttpParams().set('limit', limit);
    return this.http.get<DeviceCommand[]>(
      `${this.base}/devices/${encodeURIComponent(deviceId)}/commands`,
      { params },
    );
  }

  /** Omitting subscription_end_date in `body` renews on the default term (365 days). */
  setDeviceSubscription(
    deviceId: string,
    body: DeviceSubscriptionUpdate,
  ): Observable<DeviceSubscription> {
    return this.http.put<DeviceSubscription>(
      `${this.base}/devices/${encodeURIComponent(deviceId)}/subscription`,
      body,
    );
  }

  /** Lifts metering entirely -- installed_at/sim_expiry_date are untouched. */
  clearDeviceSubscription(deviceId: string): Observable<DeviceSubscription> {
    return this.http.delete<DeviceSubscription>(
      `${this.base}/devices/${encodeURIComponent(deviceId)}/subscription`,
    );
  }

  deviceSubscriptionHistory(deviceId: string): Observable<DeviceSubscriptionHistoryEntry[]> {
    return this.http.get<DeviceSubscriptionHistoryEntry[]>(
      `${this.base}/devices/${encodeURIComponent(deviceId)}/subscription-history`,
    );
  }

  /** Omit `secretCode` to auto-generate a random one; pass it to set a
   * specific, human-memorable code instead. Either way this replaces
   * whatever code the device had before, immediately revoking it. */
  generateDeviceSecretCode(
    deviceId: string,
    secretCode?: string,
  ): Observable<SecretCodeResponse> {
    return this.http.post<SecretCodeResponse>(
      `${this.base}/devices/${encodeURIComponent(deviceId)}/secret-code`,
      secretCode ? { secret_code: secretCode } : {},
    );
  }

  /**
   * Public by design -- see api/routers/devices.py's get_location_by_secret_code.
   * No sign-in required, and the auth interceptor adds no header here since
   * there is nothing to attach for an anonymous visitor.
   */
  publicLocationBySecretCode(secretCode: string): Observable<SecretCodeLocation> {
    return this.http.get<SecretCodeLocation>(
      `${this.base}/devices/public/location/${encodeURIComponent(secretCode)}`,
    );
  }

  // --- push notifications ---

  /** Public by design -- see api/routers/push.py. No sign-in required. */
  vapidPublicKey(): Observable<VapidKey> {
    return this.http.get<VapidKey>(`${this.base}/push/vapid-public-key`);
  }

  /** Whether this account gets the evening and weekly summary pushes. */
  summaryPush(): Observable<{ enabled: boolean }> {
    return this.http.get<{ enabled: boolean }>(`${this.base}/push/summary`);
  }

  setSummaryPush(enabled: boolean): Observable<{ enabled: boolean }> {
    return this.http.put<{ enabled: boolean }>(`${this.base}/push/summary`, { enabled });
  }

  pushSubscribe(body: PushSubscribeBody): Observable<void> {
    return this.http.post<void>(`${this.base}/push/subscribe`, body);
  }

  /** Sends a test notification to this account's own browsers (POST /push/test). */
  pushTest(): Observable<{ subscriptions: number; sent: number; failed: number }> {
    return this.http.post<{ subscriptions: number; sent: number; failed: number }>(`${this.base}/push/test`, {});
  }

  pushUnsubscribe(endpoint: string): Observable<void> {
    return this.http.post<void>(`${this.base}/push/unsubscribe`, { endpoint });
  }

  // --- geofences ---

  /**
   * The geofences, remembered for GEOFENCES_TTL_MS -- they change only when
   * someone edits them, and every edit made here clears the memory (along
   * with every geofence report). `fresh` skips it, for the editor itself.
   */
  geofences(options: { fresh?: boolean } = {}): Observable<Geofence[]> {
    if (options.fresh) {
      this.cache.invalidate('geofences');
    }
    return this.cache.get('geofences', GEOFENCES_TTL_MS, () =>
      this.http.get<Geofence[]>(`${this.base}/geofences`),
    );
  }

  createGeofence(body: GeofenceIn): Observable<Geofence> {
    return this.http
      .post<Geofence>(`${this.base}/geofences`, body)
      .pipe(tap(() => this.cache.invalidate('geofence')));
  }

  updateGeofence(id: number, body: Partial<GeofenceIn>): Observable<Geofence> {
    return this.http
      .patch<Geofence>(`${this.base}/geofences/${id}`, body)
      .pipe(tap(() => this.cache.invalidate('geofence')));
  }

  deleteGeofence(id: number): Observable<void> {
    return this.http
      .delete<void>(`${this.base}/geofences/${id}`)
      .pipe(tap(() => this.cache.invalidate('geofence')));
  }

  /** Per-geofence crossings and time inside over [since, until] (<= 31 days),
   * optionally for one geofence and/or one vehicle. */
  geofenceReport(
    since: string,
    until: string,
    filter: { geofenceId?: number; deviceId?: string } = {},
  ): Observable<GeofenceReport> {
    let params = new HttpParams().set('since', since).set('until', until);
    if (filter.geofenceId !== undefined) {
      params = params.set('geofence_id', filter.geofenceId);
    }
    if (filter.deviceId !== undefined) {
      params = params.set('device_id', filter.deviceId);
    }
    return this.http.get<GeofenceReport>(`${this.base}/geofences/report`, { params });
  }

  /** The report, newest first. `afterId` returns only crossings newer than
   * one already seen -- how new alerts are picked up. */
  geofenceEvents(
    options: {
      geofenceId?: number;
      deviceId?: string;
      afterId?: number;
      limit?: number;
      since?: string;
      until?: string;
    } = {},
  ): Observable<GeofenceEvent[]> {
    let params = new HttpParams().set('limit', options.limit ?? 100);
    if (options.geofenceId != null) {
      params = params.set('geofence_id', options.geofenceId);
    }
    if (options.deviceId) {
      params = params.set('device_id', options.deviceId);
    }
    if (options.since) {
      params = params.set('since', options.since);
    }
    if (options.until) {
      params = params.set('until', options.until);
    }
    if (options.afterId != null) {
      params = params.set('after_id', options.afterId);
    }
    return this.http.get<GeofenceEvent[]>(`${this.base}/geofences/events`, { params });
  }

  // --- Alerts history ---

  /** The history, newest first, a page at a time. `afterId` returns only
   * alerts newer than one already seen -- how new ones are picked up. */
  alerts(
    options: {
      since?: string;
      until?: string;
      kinds?: readonly ServerAlertKind[];
      deviceId?: string;
      afterId?: number;
      page?: number;
      size?: number;
    } = {},
  ): Observable<AlertPage> {
    let params = new HttpParams().set('page', options.page ?? 1).set('size', options.size ?? 50);
    if (options.since) {
      params = params.set('since', options.since);
    }
    if (options.until) {
      params = params.set('until', options.until);
    }
    for (const kind of options.kinds ?? []) {
      params = params.append('kind', kind);
    }
    if (options.deviceId) {
      params = params.set('device_id', options.deviceId);
    }
    if (options.afterId != null) {
      params = params.set('after_id', options.afterId);
    }
    return this.http.get<AlertPage>(`${this.base}/alerts`, { params });
  }

  alertsUnread(): Observable<AlertUnread> {
    return this.http.get<AlertUnread>(`${this.base}/alerts/unread`);
  }

  /** Everything up to `seenId` counts as read -- on the web and in the app. */
  markAlertsSeen(seenId: number): Observable<AlertUnread> {
    return this.http.put<AlertUnread>(`${this.base}/alerts/seen`, { seen_id: seenId });
  }

  /** The overspeed limits that were set; a vehicle not listed has 80. */
  speedLimits(): Observable<SpeedLimit[]> {
    // Cached a while: the History map and the replay colour their tracks by it.
    return this.cache.get('speed-limits', 10 * 60_000, () =>
      this.http.get<SpeedLimit[]>(`${this.base}/alerts/speed-limits`),
    );
  }

  setSpeedLimit(deviceId: string, limitKmh: number): Observable<SpeedLimit> {
    return this.http
      .put<SpeedLimit>(`${this.base}/alerts/speed-limits/${encodeURIComponent(deviceId)}`, { limit_kmh: limitKmh })
      .pipe(tap(() => this.cache.invalidate('speed-limits')));
  }

  // --- Device shop (cash on delivery) ---

  /** On sale; an admin also gets the hidden ones. */
  products(): Observable<Product[]> {
    return this.http.get<Product[]>(`${this.base}/shop/products`);
  }

  createProduct(body: ProductIn): Observable<Product> {
    return this.http.post<Product>(`${this.base}/shop/products`, body);
  }

  updateProduct(id: number, body: Partial<ProductIn>): Observable<Product> {
    return this.http.patch<Product>(`${this.base}/shop/products/${id}`, body);
  }

  /** The caller's own orders, or every customer's for an admin. Newest first. */
  orders(status?: OrderStatus): Observable<Order[]> {
    const params = status ? new HttpParams().set('status', status) : undefined;
    return this.http.get<Order[]>(`${this.base}/shop/orders`, { params });
  }

  placeOrder(body: OrderCreate): Observable<Order> {
    return this.http.post<Order>(`${this.base}/shop/orders`, body);
  }

  cancelOrder(id: number): Observable<Order> {
    return this.http.post<Order>(`${this.base}/shop/orders/${id}/cancel`, {});
  }

  /** Admin: move an order along; IMEIs on a shipped order go to the customer. */
  updateOrder(id: number, body: OrderUpdate): Observable<Order> {
    return this.http.patch<Order>(`${this.base}/shop/orders/${id}`, body);
  }
}
