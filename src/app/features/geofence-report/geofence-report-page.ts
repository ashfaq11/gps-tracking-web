import { MatTabLink, MatTabNav, MatTabNavPanel } from '@angular/material/tabs';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { AuthService } from '../../core/auth.service';
import { ApiFailure } from '../../core/api-error.interceptor';
import { ApiCache, CLOSED_TTL_MS, RECENT_TTL_MS } from '../../core/api-cache';
import { ApiService } from '../../core/api.service';
import { DeviceIcons } from '../../core/device-icons.service';
import { DeviceNames } from '../../core/device-names.service';
import { formatClock } from '../../core/format';
import { Language } from '../../core/language.service';
import { Geofence, GeofenceEvent, GeofenceReport, ServerAlert } from '../../core/models';
import { TrackingStore, messageFor } from '../../core/tracking-store';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { AlertMapDialog } from '../../shared/ui/alert-map-dialog';
import { MarkerPreview } from '../../shared/ui/marker-preview';
import { MAX_DAYS_BACK } from '../reports/report-window';
import { dayWindow, shiftDate, toDateInput } from './day-window';
import { GeofenceSummary } from './geofence-summary';
import { GeofencesPanel } from './geofences-panel';
import { Loading } from '../../shared/ui/loading';
import { Segmented, SegmentedOption } from '../../shared/ui/segmented';
import { DayPicker } from '../../shared/ui/day-picker';
import { ErrorAlert } from '../../shared/ui/error-alert';

/** The events endpoint's own maximum. One day of crossings rarely comes
 * close; when it does, the page says so rather than implying completeness. */
const EVENT_LIMIT = 500;

export type GeofenceTab = 'manage' | 'crossings';

/**
 * The Geofences page: two tabs.
 *
 * - Manage (?tab=manage, the default): draw, edit and delete geofences and
 *   pick the vehicles each one watches -- this used to live in Settings,
 *   where nobody looking for "Geofences" found it.
 * - Crossings (?tab=crossings): pick a day, see every crossing on it.
 *
 * A link carrying ?date= opens Crossings, since that is what it is about.
 *
 * The day travels in the URL (?date=YYYY-MM-DD), so a report can be
 * bookmarked or shared. The geofence and vehicle filters narrow both the
 * summary and the timeline below it -- the two always describe the same
 * crossings. Both are scoped by the API -- an admin sees every geofence,
 * anyone else their own.
 */
@Component({
  selector: 'app-geofence-report-page',
  imports: [ErrorAlert, DayPicker, MatTabNav, MatTabLink, MatTabNavPanel, Segmented, AlertMapDialog, Loading, FormsModule, RouterLink, TranslatePipe, MarkerPreview, GeofenceSummary, GeofencesPanel],
  templateUrl: './geofence-report-page.html',
  styleUrl: './geofence-report-page.css',
})
export class GeofenceReportPage {
  private readonly api = inject(ApiService);
  private readonly cache = inject(ApiCache);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly language = inject(Language);
  /** An admin is told what to fix; a customer only that it is not there. */
  private readonly isAdmin = inject(AuthService).isAdmin;
  private readonly store = inject(TrackingStore);
  protected readonly names = inject(DeviceNames);
  protected readonly icons = inject(DeviceIcons);

  protected readonly tab = signal<GeofenceTab>(this.initialTab());

  protected readonly today = toDateInput(new Date());
  protected readonly yesterday = shiftDate(this.today, -1);
  /** The oldest day that can be picked -- the same 90 days as the reports. */
  protected readonly earliest = shiftDate(this.today, -MAX_DAYS_BACK);
  protected readonly date = signal(this.initialDate());
  /** Today / Yesterday; a day picked in the calendar selects neither. */
  protected readonly dayOptions = computed<SegmentedOption[]>(() => [
    { value: this.today, label: this.language.t('report.period.today') },
    { value: this.yesterday, label: this.language.t('report.period.yesterday') },
  ]);
  protected readonly geofenceId = signal<number | null>(null);
  protected readonly deviceId = signal<string | null>(null);

  protected readonly fences = signal<Geofence[]>([]);
  protected readonly report = signal<GeofenceReport | null>(null);
  private readonly rawEvents = signal<GeofenceEvent[]>([]);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  /** False on an API server from before date filtering existed. */
  protected readonly apiCurrent = signal(true);
  private request = 0;

  protected readonly formatClock = formatClock;

  protected readonly vehicles = computed(() =>
    this.store
      .devices()
      .map((d) => ({ id: d.device_id, label: this.names.labelFor(d.device_id) }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  );

  /**
   * The day's crossings, oldest first. Filtered to the day here as well as
   * by the API: an older API ignores the date and returns the latest
   * crossings, and those must not be shown as this day's.
   */
  protected readonly events = computed(() => {
    const window = dayWindow(this.date());
    if (!window) {
      return [];
    }
    return this.rawEvents()
      .filter((e) => {
        const at = Date.parse(e.occurred_at);
        return at >= window.since.getTime() && at < window.until.getTime();
      })
      .sort((a, b) => Date.parse(a.occurred_at) - Date.parse(b.occurred_at) || a.id - b.id);
  });

  protected readonly capped = computed(() => this.rawEvents().length >= EVENT_LIMIT);

  constructor() {
    this.store.refreshIfStale();
    this.api.geofences().subscribe({
      next: (fences) => this.fences.set(fences),
      error: () => {},
    });
    // Crossings are only fetched once that tab is open.
    effect(() => {
      if (this.tab() !== 'crossings') {
        return;
      }
      this.date();
      this.geofenceId();
      this.deviceId();
      untracked(() => this.load());
    });
  }

  protected setTab(tab: GeofenceTab): void {
    this.tab.set(tab);
    const queryParams = tab === 'crossings' ? { tab, date: this.date() } : { tab, date: null };
    void this.router.navigate([], { queryParams, queryParamsHandling: 'merge', replaceUrl: true });
  }

  protected setDate(value: string): void {
    if (!dayWindow(value) || value > this.today || value < this.earliest) {
      return;
    }
    this.date.set(value);
    void this.router.navigate([], {
      queryParams: { tab: 'crossings', date: value },
      replaceUrl: true,
    });
  }

  protected step(days: number): void {
    this.setDate(shiftDate(this.date(), days));
  }

  /** The crossing opened on a map, as the app opens it: the vehicle, the geofence's outline, Share. */
  protected readonly shown = signal<ServerAlert | null>(null);

  protected open(event: GeofenceEvent): void {
    this.shown.set({
      id: event.id,
      device_id: event.device_id,
      kind: event.kind === 'enter' ? 'geofence_enter' : 'geofence_exit',
      occurred_at: event.occurred_at,
      latitude: event.latitude,
      longitude: event.longitude,
      speed_kmh: null,
      from_kmh: null,
      limit_kmh: null,
      geofence_id: event.geofence_id,
      geofence_name: event.geofence_name,
    });
  }

  private initialTab(): GeofenceTab {
    const params = this.route.snapshot.queryParamMap;
    const asked = params.get('tab');
    if (asked === 'manage' || asked === 'crossings') {
      return asked;
    }
    return params.has('date') ? 'crossings' : 'manage';
  }

  private initialDate(): string {
    const asked = this.route.snapshot.queryParamMap.get('date') ?? '';
    const today = toDateInput(new Date());
    const inRange = dayWindow(asked) && asked <= today && asked >= shiftDate(today, -MAX_DAYS_BACK);
    return inRange ? asked : today;
  }

  protected load(): void {
    const window = dayWindow(this.date());
    if (!window) {
      return;
    }
    const since = window.since.toISOString();
    // Inclusive on the API side; a millisecond short of the next midnight.
    const until = new Date(window.until.getTime() - 1).toISOString();
    const request = ++this.request;
    this.loading.set(true);
    // Today is still happening; any earlier day is settled.
    const day = this.date();
    const ttl = day === this.today ? RECENT_TTL_MS : CLOSED_TTL_MS;

    const geofenceId = this.geofenceId() ?? undefined;
    const deviceId = this.deviceId() ?? undefined;
    const filtered = geofenceId !== undefined || deviceId !== undefined;
    // Today's unfiltered report is the Reports page's "Today" too (midnight
    // to now -- nothing has happened later yet), so the two share one answer.
    // A filtered one is its own: the filters are part of what it means.
    const reportKey = filtered
      ? `geofence-report:day:${day}:${geofenceId ?? ''}:${deviceId ?? ''}`
      : day === this.today
        ? 'geofence-report:today'
        : `geofence-report:day:${day}`;
    this.cache
      .get(reportKey, ttl, () => this.api.geofenceReport(since, until, { geofenceId, deviceId }))
      .subscribe({
        next: (report) => {
          if (request === this.request) {
            this.report.set(report);
            this.apiCurrent.set(true);
            this.error.set(null);
            this.loading.set(false);
          }
        },
        error: (error: unknown) => {
          if (request !== this.request) {
            return;
          }
          this.report.set(null);
          const outdated = error instanceof ApiFailure && error.isMissingEndpoint;
          this.apiCurrent.set(!outdated);
          this.error.set(outdated ? this.language.t(this.isAdmin() ? 'geo.report.unavailable' : 'report.unavailable.user') : messageFor(error));
          this.loading.set(false);
        },
      });

    this.cache
      .get(`geofence-events:day:${day}:${geofenceId ?? ''}:${deviceId ?? ''}`, ttl, () =>
        this.api.geofenceEvents({ since, until, limit: EVENT_LIMIT, geofenceId, deviceId }),
      )
      .subscribe({
        next: (events) => {
          if (request === this.request) {
            this.rawEvents.set(events);
          }
        },
        error: () => {
          if (request === this.request) {
            this.rawEvents.set([]);
          }
        },
      });
  }
}
