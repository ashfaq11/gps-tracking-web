import { Component, DestroyRef, computed, effect, inject, input, signal } from '@angular/core';
import { Router } from '@angular/router';

import { AddressService } from '../../core/address.service';
import { ApiService } from '../../core/api.service';
import { DeviceNames } from '../../core/device-names.service';
import { istDayStart, statusOf } from '../../core/format';
import { LiveSocket } from '../../core/live-socket.service';
import { createPoller } from '../../core/polling';
import { DeviceReport } from '../../core/models';
import { TrackingStore } from '../../core/tracking-store';
import { RelativeTimePipe } from '../../shared/pipes/relative-time.pipe';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';

/** Minimal shape of the Screen Wake Lock API (not in every TS DOM lib). */
interface WakeLockSentinelLike {
  release(): Promise<void>;
}

/**
 * Driver mode: one vehicle in large type for a tablet or phone on the dashboard -- speed,
 * ignition, where it is and today's distance -- with the screen kept awake (Screen Wake Lock)
 * and the vehicle followed in real time. Read-only; the only control is Exit. Same as the
 * Android app's DriverModeScreen.
 */
@Component({
  selector: 'app-driver-mode',
  imports: [TranslatePipe, RelativeTimePipe],
  template: `
    <div class="driver">
      <h1 class="name">{{ names.labelFor(deviceId()) }}</h1>
      <div class="speed" [class.moving]="speed() > 0">{{ speed() }}</div>
      <div class="unit">km/h</div>
      <div class="ignition" [class.on]="ignition() === true">
        @switch (ignition()) {
          @case (true) { {{ 'native.driver.ignitionOn' | translate }} }
          @case (false) { {{ 'native.driver.ignitionOff' | translate }} }
          @default { {{ 'status.' + status() | translate }} }
        }
      </div>
      <div class="figures">
        <div class="figure">
          <span class="label">{{ 'native.driver.today' | translate }}</span>
          <strong>{{ report() ? report()!.distance_km.toFixed(1) + ' km' : '--' }}</strong>
        </div>
        <div class="figure">
          <span class="label">{{ 'native.driver.top' | translate }}</span>
          <strong>{{ (report()?.max_speed_kmh ?? null) !== null ? report()!.max_speed_kmh + ' km/h' : '--' }}</strong>
        </div>
      </div>
      @if (place(); as where) {
        <p class="place">{{ where }}</p>
      }
      <p class="updated">{{ 'native.driver.updated' | translate: { ago: (fix()?.received_at | relativeTime) ?? '' } }}</p>
      <button type="button" (click)="exit()">{{ 'native.driver.exit' | translate }}</button>
    </div>
  `,
  styles: `
    .driver { display: flex; flex-direction: column; align-items: center; gap: 14px; padding: 24px 16px; text-align: center; max-width: 640px; margin: 0 auto; }
    .name { margin: 0; font-size: 1.5rem; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
    .speed { font-size: clamp(6rem, 28vw, 11rem); font-weight: 800; line-height: 1; font-variant-numeric: tabular-nums; color: var(--text-muted); }
    .speed.moving { color: var(--primary); }
    .unit { font-size: 1.4rem; color: var(--text-muted); margin-top: -10px; }
    .ignition { font-size: 1.4rem; color: var(--text-muted); }
    .ignition.on { color: #047857; }
    .figures { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; width: 100%; }
    .figure { display: grid; gap: 4px; padding: 16px; border: 1px solid var(--border); border-radius: 12px; background: var(--bg-raised); }
    .figure .label { color: var(--text-muted); font-size: .85rem; }
    .figure strong { font-size: 1.8rem; font-variant-numeric: tabular-nums; }
    .place { margin: 0; font-size: 1.15rem; }
    .updated { margin: 0; color: var(--text-muted); }
  `,
})
export class DriverMode {
  /** Bound from the :deviceId route param by withComponentInputBinding. */
  readonly deviceId = input.required<string>();

  protected readonly names = inject(DeviceNames);
  private readonly store = inject(TrackingStore);
  private readonly api = inject(ApiService);
  private readonly addresses = inject(AddressService);
  private readonly router = inject(Router);

  /** Ticks every second, so the status and "updated 12 s ago" keep moving. */
  private readonly now = signal(Date.now());
  protected readonly fix = computed(() => {
    this.store.fleet();
    return this.store.latestFor(this.deviceId());
  });
  private readonly device = computed(() => this.store.fleet().find((e) => e.device.device_id === this.deviceId())?.device ?? null);
  protected readonly status = computed(() => statusOf(this.device()?.last_seen ?? this.fix()?.received_at, this.now()));
  protected readonly speed = computed(() => (this.status() === 'live' ? (this.fix()?.speed_kmh ?? 0) : 0));
  protected readonly ignition = computed(() => this.fix()?.ignition ?? this.device()?.ignition ?? null);
  protected readonly place = computed(() => {
    const fix = this.fix();
    return fix ? this.addresses.addressFor(fix.latitude, fix.longitude, fix.gps_fixed) : null;
  });
  protected readonly report = signal<DeviceReport | null>(null);

  private wakeLock: WakeLockSentinelLike | null = null;

  constructor() {
    const destroy = inject(DestroyRef);
    const live = inject(LiveSocket);
    effect(() => live.setFocus(this.deviceId()));
    this.store.refreshIfStale();

    const tick = setInterval(() => this.now.set(Date.now()), 1000);
    const loadReport = () =>
      this.api.tripReport(istDayStart().toISOString(), new Date().toISOString()).subscribe({
        next: (r) => this.report.set(r.devices.find((d) => d.device_id === this.deviceId()) ?? null),
        error: () => {},
      });
    loadReport();
    // Both pause while the tab is hidden and run once on the way back (createPoller).
    createPoller(loadReport, signal(60_000));
    createPoller(() => this.store.refreshIfStale(), signal(30_000));

    // Keep the screen awake; the browser drops the lock when the tab is hidden, so take it again on return.
    const lock = () => void this.requestWakeLock();
    lock();
    document.addEventListener('visibilitychange', lock);

    destroy.onDestroy(() => {
      clearInterval(tick);
      document.removeEventListener('visibilitychange', lock);
      live.setFocus(null);
      void this.wakeLock?.release().catch(() => {});
      this.wakeLock = null;
    });
  }

  private async requestWakeLock(): Promise<void> {
    if (document.visibilityState !== 'visible') return;
    const api = (navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<WakeLockSentinelLike> } }).wakeLock;
    if (!api) return;
    try {
      this.wakeLock = await api.request('screen');
    } catch {
      // Refused (battery saver, no permission): the page still works, the screen may dim.
    }
  }

  protected exit(): void {
    void this.router.navigate(['/devices', this.deviceId()]);
  }
}
