import { Component, computed, inject, input, output, signal } from '@angular/core';
import { Router } from '@angular/router';

import { describeAlert } from '../../core/alert-text';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { DeviceIcons } from '../../core/device-icons.service';
import { DeviceNames } from '../../core/device-names.service';
import { fixTime, formatCoords, formatTimestamp, parseTime } from '../../core/format';
import { Language } from '../../core/language.service';
import { Fix, Geofence, ServerAlert } from '../../core/models';
import { MapView } from '../map/map';
import { MapMarker } from '../map/map.types';
import { TranslatePipe } from '../pipes/translate.pipe';

/** Whether an alert says where it happened -- only those can open on a map. */
export function alertHasPlace(alert: ServerAlert): boolean {
  return alert.latitude !== null && alert.longitude !== null;
}

/**
 * One notification on a small map, as a halt or a geofence crossing opens:
 * where the vehicle was, what happened and when, the geofence's outline for
 * a crossing, Share, and a link to the vehicle. Used by the bell's panel and
 * the Notifications page, and the app's alert popup is the same.
 */
@Component({
  selector: 'app-alert-map-dialog',
  imports: [MapView, TranslatePipe],
  template: `
    <div class="backdrop" (click)="closed.emit()" (keydown.escape)="closed.emit()">
      <div class="dialog card" role="dialog" aria-modal="true" (click)="$event.stopPropagation()">
        <h3>{{ view().text }}</h3>
        <div class="dialog-map">
          <app-map [markers]="markers()" [geofences]="fences()" [zoom]="16" />
        </div>
        <p class="faint">{{ when() }}</p>
        <p class="faint mono">{{ coords() }}</p>
        <div class="actions">
          <button type="button" (click)="share()">
            {{ (copied() ? 'halts.copied' : 'halts.share') | translate }}
          </button>
          <button type="button" class="ghost" (click)="openVehicle()">{{ 'alerts.openVehicle' | translate }}</button>
          <button type="button" class="ghost" (click)="closed.emit()">{{ 'halts.close' | translate }}</button>
        </div>
      </div>
    </div>
  `,
  styles: `
    .backdrop {
      position: fixed;
      inset: 0;
      z-index: 2000;
      display: grid;
      place-items: center;
      padding: 16px;
      background: rgba(0, 0, 0, 0.45);
    }
    .dialog {
      width: min(520px, 100%);
      padding: 14px;
    }
    .dialog h3 {
      margin: 0 0 8px;
    }
    .dialog p {
      margin: 6px 0;
    }
    .dialog-map {
      height: 260px;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 8px;
    }
  `,
  host: { '(document:keydown.escape)': 'closed.emit()' },
})
export class AlertMapDialog {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly names = inject(DeviceNames);
  private readonly icons = inject(DeviceIcons);
  private readonly language = inject(Language);
  private readonly router = inject(Router);

  readonly alert = input.required<ServerAlert>();
  readonly closed = output<void>();

  protected readonly copied = signal(false);
  private readonly outline = signal<Geofence | null>(null);

  protected readonly view = computed(() =>
    describeAlert(this.alert(), this.names.labelFor(this.alert().device_id), (key, params) =>
      this.language.t(key, params),
    ),
  );
  protected readonly when = computed(() => formatTimestamp(this.alert().occurred_at));
  protected readonly coords = computed(() => formatCoords(this.alert().latitude ?? 0, this.alert().longitude ?? 0));
  /** The vehicle itself where it happened, not a dot. */
  protected readonly markers = computed<MapMarker[]>(() => {
    const a = this.alert();
    return alertHasPlace(a)
      ? [
          {
            id: a.device_id,
            lat: a.latitude!,
            lng: a.longitude!,
            label: this.names.labelFor(a.device_id),
            // 'current' turns the icon to the way it was heading (see loadHeading).
            kind: 'current',
            status: 'live',
            icon: this.icons.iconFor(a.device_id),
            courseDeg: this.course(),
          },
        ]
      : [];
  });
  protected readonly fences = computed(() => {
    const fence = this.outline();
    return fence ? [fence] : [];
  });

  /** The heading at the time of the alert, from the vehicle's own positions around it; null until known. */
  private readonly course = signal<number | null>(null);

  constructor() {
    queueMicrotask(() => {
      this.loadOutline();
      this.loadHeading();
    });
  }

  /**
   * An alert does not carry a heading, so read the positions around it: the
   * moving fix nearest in time (a vehicle that stopped faces the way it
   * arrived), or failing that the nearest one with any heading.
   */
  private loadHeading(): void {
    const a = this.alert();
    const at = parseTime(a.occurred_at);
    if (at === null) {
      return;
    }
    const since = new Date(at - 10 * 60_000).toISOString();
    const until = new Date(at + 60_000).toISOString();
    this.api.history(a.device_id, 100, since, until).subscribe({
      next: (fixes) => {
        const withCourse = fixes.filter((f) => f.course_deg !== null && f.course_deg !== undefined);
        const gap = (f: Fix) => Math.abs((parseTime(fixTime(f)) ?? at) - at);
        const moving = withCourse.filter((f) => (f.speed_kmh ?? 0) > 0);
        const pool = moving.length ? moving : withCourse;
        const best = pool.reduce<Fix | null>((nearest, f) => (!nearest || gap(f) < gap(nearest) ? f : nearest), null);
        this.course.set(best?.course_deg ?? null);
      },
      error: () => undefined,
    });
  }

  /** A crossing shows the geofence's outline; the spot still shows without it. */
  private loadOutline(): void {
    const id = this.alert().geofence_id;
    if (id === null || !this.auth.canUseGeofences()) {
      return;
    }
    this.api.geofences().subscribe({
      next: (all) => this.outline.set(all.find((f) => f.id === id) ?? null),
      error: () => undefined,
    });
  }

  protected openVehicle(): void {
    this.closed.emit();
    void this.router.navigate(['/devices', this.alert().device_id]);
  }

  private shareText(): string {
    const a = this.alert();
    const lat = a.latitude ?? 0;
    const lng = a.longitude ?? 0;
    return [
      this.view().text,
      this.when(),
      `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
      `https://www.google.com/maps?q=${lat.toFixed(6)},${lng.toFixed(6)}`,
    ].join('\n');
  }

  protected async share(): Promise<void> {
    const text = this.shareText();
    try {
      if (navigator.share) {
        await navigator.share({ title: this.view().text, text });
        return;
      }
      await navigator.clipboard.writeText(text);
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    } catch {
      /* dismissed */
    }
  }
}
