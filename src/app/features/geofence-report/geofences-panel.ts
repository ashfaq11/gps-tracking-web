import { MatFabButton } from '@angular/material/button';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { DeviceIcons } from '../../core/device-icons.service';
import { DeviceNames } from '../../core/device-names.service';
import { Language } from '../../core/language.service';
import { formatShortTimestamp, statusOf } from '../../core/format';
import { GeoPoint, Geofence, GeofenceEvent, GeofenceIn, GeofenceKind } from '../../core/models';
import { TrackingStore, messageFor } from '../../core/tracking-store';
import { DrawVehicle, GeofenceDraw } from '../../shared/map/geofence-draw';
import { Segmented, SegmentedOption } from '../../shared/ui/segmented';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { MarkerPreview } from '../../shared/ui/marker-preview';
import { Loading } from '../../shared/ui/loading';

interface Draft {
  /** null for a new geofence. */
  id: number | null;
  name: string;
  kind: GeofenceKind;
  vertices: GeoPoint[];
  center: GeoPoint | null;
  radiusM: number;
  deviceIds: string[];
  alertOnExit: boolean;
  alertOnEnter: boolean;
}

const RADIUS_STEPS = [
  50, 100, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 5000, 10000, 20000, 30000, 40000, 50000,
];

/** Alerts listed at first, and added per "Show more". */
const EVENTS_SHOWN = 10;

/**
 * Settings > Geofencing: draw an area, pick the vehicles it watches, and be
 * alerted when one leaves (or enters) it -- plus the report of every
 * crossing. Detection itself is the server's; see api/routers/geofences.py.
 */
@Component({
  selector: 'app-geofences-panel',
  imports: [MatFormField, MatLabel, MatInput, Segmented, Loading, FormsModule, RouterLink, GeofenceDraw, MarkerPreview, TranslatePipe, MatFabButton],
  templateUrl: './geofences-panel.html',
  styleUrl: './geofences-panel.css',
})
export class GeofencesPanel {
  private readonly api = inject(ApiService);
  /** A read-only account sees the fences and their events, but draws nothing. */
  protected readonly readOnly = inject(AuthService).isReadOnly;
  private readonly store = inject(TrackingStore);
  private readonly language = inject(Language);
  /** The shape being drawn: a polygon of corners or a circle. */
  protected readonly shapeOptions = computed<SegmentedOption[]>(() => [
    { value: 'polygon', label: this.language.t('geofence.shape.polygon') },
    { value: 'circle', label: this.language.t('geofence.shape.circle') },
  ]);
  protected readonly names = inject(DeviceNames);
  private readonly icons = inject(DeviceIcons);

  protected readonly fences = signal<Geofence[]>([]);
  protected readonly events = signal<GeofenceEvent[]>([]);
  /** The alert list shows the newest few; a busy fleet has hundreds, and
   * listing them all buried everything below the card. */
  protected readonly eventLimit = signal(EVENTS_SHOWN);
  protected readonly shownEvents = computed(() => this.events().slice(0, this.eventLimit()));
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);

  protected readonly draft = signal<Draft | null>(null);
  protected readonly saving = signal(false);
  protected readonly formError = signal<string | null>(null);
  /** Save was pressed with something missing -- from then on, say what. */
  protected readonly attempted = signal(false);
  protected readonly confirmingDelete = signal<number | null>(null);

  protected readonly radiusSteps = RADIUS_STEPS;
  protected readonly formatTime = formatShortTimestamp;

  /** Every vehicle this account can see, by name, with its map icon. */
  protected readonly vehicles = computed(() =>
    this.store
      .devices()
      .map((d) => ({
        id: d.device_id,
        label: this.names.labelFor(d.device_id),
        icon: this.icons.iconFor(d.device_id),
        lastSeen: d.last_seen,
      }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  );

  /** Where the draft's vehicles are now -- or every vehicle, before any is
   * picked -- as something to draw around. */
  protected readonly drawVehicles = computed<DrawVehicle[]>(() => {
    const draft = this.draft();
    const picked = draft?.deviceIds.length ? new Set(draft.deviceIds) : null;
    const out: DrawVehicle[] = [];
    for (const v of this.vehicles()) {
      if (picked && !picked.has(v.id)) {
        continue;
      }
      const fix = this.store.latestFor(v.id);
      if (fix) {
        // Turned to its heading only while it is reporting and moving, as on
        // the fleet map: a parked or silent vehicle's course is stale.
        const status = statusOf(v.lastSeen);
        const moving = (fix.speed_kmh ?? 0) > 0 && (status === 'live' || status === 'idle');
        out.push({
          id: v.id,
          label: v.label,
          lat: fix.latitude,
          lng: fix.longitude,
          icon: v.icon,
          courseDeg: moving ? fix.course_deg : null,
        });
      }
    }
    return out;
  });

  /** The other geofences, faint on the drawing map for reference. */
  protected readonly otherFences = computed(() => {
    const id = this.draft()?.id;
    return this.fences().filter((f) => f.id !== id);
  });

  /** Why Save is not possible yet, or null when it is. */
  protected readonly problem = computed(() => {
    const d = this.draft();
    if (!d) {
      return null;
    }
    if (!d.name.trim()) {
      return 'geofence.problem.name';
    }
    if (d.kind === 'polygon' && d.vertices.length < 3) {
      return 'geofence.problem.corners';
    }
    if (d.kind === 'circle' && !d.center) {
      return 'geofence.problem.center';
    }
    if (!d.deviceIds.length) {
      return 'geofence.problem.vehicles';
    }
    return null;
  });

  constructor() {
    void this.load();
  }

  protected async load(): Promise<void> {
    this.loading.set(true);
    try {
      const [fences, events] = await Promise.all([
        firstValueFrom(this.api.geofences({ fresh: true })),
        firstValueFrom(this.api.geofenceEvents({ limit: 50 })),
      ]);
      this.fences.set(fences);
      this.events.set(events);
      this.error.set(null);
    } catch (error) {
      this.error.set(messageFor(error));
    } finally {
      this.loading.set(false);
    }
  }

  protected shapeSummary(fence: Geofence): string {
    if (fence.kind === 'circle') {
      return formatRadius(fence.radius_m ?? 0);
    }
    return `${fence.vertices?.length ?? 0}`;
  }

  protected vehicleNames(fence: Geofence): string {
    return fence.device_ids.map((id) => this.names.labelFor(id)).join(', ');
  }

  protected radiusLabel(metres: number): string {
    return formatRadius(metres);
  }

  // --- editing ---

  protected startNew(): void {
    this.formError.set(null);
    this.attempted.set(false);
    const only = this.vehicles().length === 1 ? [this.vehicles()[0].id] : [];
    this.draft.set({
      id: null,
      name: '',
      kind: 'polygon',
      vertices: [],
      center: null,
      radiusM: 500,
      deviceIds: only,
      alertOnExit: true,
      alertOnEnter: false,
    });
  }

  protected edit(fence: Geofence): void {
    this.formError.set(null);
    this.attempted.set(false);
    this.draft.set({
      id: fence.id,
      name: fence.name,
      kind: fence.kind,
      vertices: fence.vertices ?? [],
      center: fence.center,
      radiusM: fence.radius_m ?? 500,
      deviceIds: [...fence.device_ids],
      alertOnExit: fence.alert_on_exit,
      alertOnEnter: fence.alert_on_enter,
    });
  }

  protected cancel(): void {
    this.draft.set(null);
    this.formError.set(null);
  }

  protected patch<K extends keyof Draft>(key: K, value: Draft[K]): void {
    this.draft.update((d) => (d ? { ...d, [key]: value } : d));
  }

  protected setKind(kind: GeofenceKind): void {
    this.patch('kind', kind);
  }

  protected undoCorner(): void {
    this.draft.update((d) => (d ? { ...d, vertices: d.vertices.slice(0, -1) } : d));
  }

  protected clearShape(): void {
    this.draft.update((d) => (d ? { ...d, vertices: [], center: null } : d));
  }

  protected toggleVehicle(id: string, on: boolean): void {
    this.draft.update((d) => {
      if (!d) {
        return d;
      }
      const ids = new Set(d.deviceIds);
      if (on) {
        ids.add(id);
      } else {
        ids.delete(id);
      }
      return { ...d, deviceIds: [...ids] };
    });
  }

  protected radiusIndex(metres: number): number {
    const i = RADIUS_STEPS.findIndex((step) => step >= metres);
    return i === -1 ? RADIUS_STEPS.length - 1 : i;
  }

  protected async save(): Promise<void> {
    const d = this.draft();
    if (!d || this.saving()) {
      return;
    }
    // Save stays pressable and explains itself: a greyed-out button with a
    // small note beside it left people stuck, not knowing a vehicle had to
    // be ticked or the map tapped.
    if (this.problem()) {
      this.attempted.set(true);
      return;
    }
    this.saving.set(true);
    this.formError.set(null);
    const body: GeofenceIn = {
      name: d.name.trim(),
      kind: d.kind,
      device_ids: d.deviceIds,
      alert_on_exit: d.alertOnExit,
      alert_on_enter: d.alertOnEnter,
      ...(d.kind === 'polygon'
        ? { vertices: d.vertices }
        : { center: d.center!, radius_m: d.radiusM }),
    };
    try {
      const saved = await firstValueFrom(
        d.id === null ? this.api.createGeofence(body) : this.api.updateGeofence(d.id, body),
      );
      this.fences.update((list) =>
        [...list.filter((f) => f.id !== saved.id), saved].sort((a, b) =>
          a.name.localeCompare(b.name),
        ),
      );
      this.draft.set(null);
    } catch (error) {
      this.formError.set(messageFor(error));
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(fence: Geofence): Promise<void> {
    if (this.confirmingDelete() !== fence.id) {
      this.confirmingDelete.set(fence.id);
      return;
    }
    this.confirmingDelete.set(null);
    try {
      await firstValueFrom(this.api.deleteGeofence(fence.id));
      this.fences.update((list) => list.filter((f) => f.id !== fence.id));
      this.events.update((list) => list.filter((e) => e.geofence_id !== fence.id));
      if (this.draft()?.id === fence.id) {
        this.draft.set(null);
      }
    } catch (error) {
      this.error.set(messageFor(error));
    }
  }
}

function formatRadius(metres: number): string {
  return metres >= 1000 ? `${+(metres / 1000).toFixed(1)} km` : `${Math.round(metres)} m`;
}
