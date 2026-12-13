import { MatChipListbox, MatChipOption } from '@angular/material/chips';
import { Component, computed, inject, signal } from '@angular/core';

import { AlertCenter } from '../../core/alert-center.service';
import { AlertKind, GROUP_KINDS, describeAlert } from '../../core/alert-text';
import { AddressService } from '../../core/address.service';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { DeviceNames } from '../../core/device-names.service';
import { formatTimestamp } from '../../core/format';
import { Language } from '../../core/language.service';
import { AlertPage, ServerAlert } from '../../core/models';
import { TrackingStore, messageFor } from '../../core/tracking-store';
import { Segmented, SegmentedOption } from '../../shared/ui/segmented';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { AlertMapDialog } from '../../shared/ui/alert-map-dialog';
import { Skeleton } from '../../shared/ui/skeleton';
import { shiftDate } from '../geofence-report/day-window';
import { pickableDays, pickedDayWindow } from '../reports/report-window';
import { DayPicker } from '../../shared/ui/day-picker';
import { ErrorAlert } from '../../shared/ui/error-alert';

const PAGE_SIZE = 50;
const GROUPS: readonly AlertKind[] = ['motion', 'ignition', 'overspeed', 'harsh', 'geofence', 'power'];

/**
 * Notifications: the whole alerts history, kept 3 months and the same as in
 * the app -- one day at a time (today to begin with), by kind and by vehicle,
 * a page at a time. Nothing here can be cleared or deleted. Opening it marks
 * the newest alert read, which clears the bell on every device.
 */
@Component({
  selector: 'app-notifications',
  imports: [ErrorAlert, DayPicker, Segmented, MatChipListbox, MatChipOption, AlertMapDialog, Skeleton, TranslatePipe],
  templateUrl: './notifications.html',
  styleUrl: './notifications.css',
})
export class Notifications {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  protected readonly names = inject(DeviceNames);
  protected readonly addresses = inject(AddressService);
  private readonly language = inject(Language);
  private readonly center = inject(AlertCenter);
  protected readonly store = inject(TrackingStore);
  protected readonly shown = signal<ServerAlert | null>(null);

  protected readonly days = pickableDays(new Date());
  protected readonly yesterday = shiftDate(this.days.today, -1);
  protected readonly day = signal(this.days.today);
  /** Today / Yesterday; a day picked in the calendar selects neither. */
  protected readonly periods = computed<SegmentedOption[]>(() => [
    { value: this.days.today, label: this.language.t('report.period.today') },
    { value: this.yesterday, label: this.language.t('report.period.yesterday') },
  ]);
  protected readonly group = signal<AlertKind | null>(null);
  protected readonly vehicle = signal<string | null>(null);
  protected readonly data = signal<AlertPage | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  /** Geofence alerts only for an account that has the feature; overspeed and
   * harsh-driving ones only with the driving report. */
  protected readonly groups = computed(() =>
    GROUPS.filter((g) =>
      g === 'geofence'
        ? this.auth.canUseGeofences()
        : g === 'overspeed' || g === 'harsh'
          ? this.auth.canUseDriving()
          : true,
    ),
  );
  /** What was unread when the page opened, kept so those rows stay marked. */
  private readonly seenOnOpen = this.center.seen();

  protected readonly rows = computed(() =>
    (this.data()?.entries ?? []).map((alert) => ({
      alert,
      view: describeAlert(alert, this.names.labelFor(alert.device_id), (key, params) =>
        this.language.t(key, params),
      ),
      unread: alert.id > this.seenOnOpen,
    })),
  );

  protected readonly formatTimestamp = formatTimestamp;

  /** The tracker was offline and uploaded this later: the alert is late, the event is not. */
  protected isLate(alert: ServerAlert): boolean {
    const happened = Date.parse(alert.occurred_at);
    const learned = alert.recorded_at ? Date.parse(alert.recorded_at) : NaN;
    return Number.isFinite(happened) && Number.isFinite(learned) && learned - happened >= 5 * 60_000;
  }

  constructor() {
    this.store.refreshIfStale();
    this.load(1);
  }

  /** Every alert opens on a map; one with no position of its own has it looked up. */
  protected open(alert: ServerAlert): void {
    this.shown.set(alert);
  }

  protected setDay(day: string): void {
    if (day) {
      this.day.set(day);
      this.load(1);
    }
  }

  protected pickGroup(group: AlertKind | null): void {
    this.group.set(group);
    this.load(1);
  }

  protected pickVehicle(id: string): void {
    this.vehicle.set(id || null);
    this.load(1);
  }

  protected goTo(page: number): void {
    this.load(page);
  }

  protected load(page: number): void {
    const window = pickedDayWindow(this.day(), new Date());
    if (!window) {
      return;
    }
    const group = this.group();
    this.loading.set(true);
    this.error.set(null);
    this.api
      .alerts({
        since: window.since.toISOString(),
        until: window.until.toISOString(),
        kinds: group ? GROUP_KINDS[group] : undefined,
        deviceId: this.vehicle() ?? undefined,
        page,
        size: PAGE_SIZE,
      })
      .subscribe({
        next: (result) => {
          this.data.set(result);
          this.loading.set(false);
          if (page === 1 && !this.group() && !this.vehicle()) {
            // Looking at the newest: that much is read, here and in the app.
            this.center.refresh();
            this.center.markAllRead();
          }
        },
        error: (err: unknown) => {
          this.error.set(messageFor(err));
          this.loading.set(false);
        },
      });
  }
}
