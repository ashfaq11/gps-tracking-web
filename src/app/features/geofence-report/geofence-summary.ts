import { Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { DeviceIcons } from '../../core/device-icons.service';
import { DeviceNames } from '../../core/device-names.service';
import { formatDurationMin } from '../../core/format';
import { GeofenceReport } from '../../core/models';
import { RelativeTimePipe } from '../../shared/pipes/relative-time.pipe';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { MarkerPreview } from '../../shared/ui/marker-preview';
import { MatSort, MatSortHeader, Sort } from '@angular/material/sort';
import { sortRows } from '../../shared/ui/sort-rows';

/** Vehicles named inline per geofence before "+n more". */
const VEHICLES_SHOWN = 3;

/**
 * A geofence report's headline figures and per-geofence table -- one
 * component, so the dashboard card and the Geofence report page cannot
 * show the same numbers two different ways.
 */
@Component({
  selector: 'app-geofence-summary',
  imports: [MatSort, MatSortHeader, RouterLink, TranslatePipe, RelativeTimePipe, MarkerPreview],
  templateUrl: './geofence-summary.html',
  styleUrl: './geofence-summary.css',
})
export class GeofenceSummary {
  readonly report = input.required<GeofenceReport>();
  /** Dims the figures while a newer report is loading. */
  readonly stale = input(false);

  protected readonly names = inject(DeviceNames);
  protected readonly icons = inject(DeviceIcons);
  protected readonly formatDuration = formatDurationMin;

  /** The column a header click sorted by; none keeps the API's order. */
  protected readonly sort = signal<Sort | null>(null);

  protected readonly rows = computed(() =>
    sortRows(
      this.report().geofences.map((fence) => ({
        ...fence,
        quiet: fence.entries + fence.exits === 0,
        shown: fence.vehicles.slice(0, VEHICLES_SHOWN),
        more: Math.max(0, fence.vehicles.length - VEHICLES_SHOWN),
      })),
      this.sort(),
      {
        name: (r) => r.name,
        entries: (r) => r.entries,
        exits: (r) => r.exits,
        vehicles: (r) => r.vehicles.length,
        inside: (r) => r.time_inside_minutes,
        outside: (r) => r.time_outside_minutes,
        last: (r) => (r.last_event_at ? Date.parse(r.last_event_at) : null),
      },
    ),
  );

  /** Per vehicle across geofences, as the API totals it -- a vehicle inside
   * two overlapping geofences counts once. An older API without the total
   * falls back to summing the geofences. */
  protected readonly timeInside = computed(
    () =>
      this.report().totals.time_inside_minutes ??
      this.report().geofences.reduce((sum, fence) => sum + fence.time_inside_minutes, 0),
  );

  protected readonly timeOutside = computed(() => this.report().totals.time_outside_minutes ?? null);
}
