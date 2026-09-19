import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';

import { ApiService } from '../../core/api.service';
import { messageFor } from '../../core/tracking-store';
import { formatCourse, formatSpeed, statusOf } from '../../core/format';
import { SecretCodeLocation } from '../../core/models';
import { createPoller } from '../../core/polling';
import { MapView } from '../../shared/map/map';
import { MapMarker } from '../../shared/map/map.types';
import { RelativeTimePipe } from '../../shared/pipes/relative-time.pipe';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { StatusBadge } from '../../shared/ui/status-badge';

/**
 * Public, no-login vehicle tracker -- the page a shared secret-code link
 * opens. Reachable while signed out (see app.routes.ts: no guard on this
 * route), and works exactly the same if the visitor happens to be signed in
 * too -- it never touches AuthService or TrackingStore, only the one
 * anonymous endpoint the code unlocks (api/routers/devices.py's
 * get_location_by_secret_code).
 */
@Component({
  selector: 'app-track',
  imports: [MapView, StatusBadge, RelativeTimePipe, TranslatePipe],
  templateUrl: './track.html',
  styleUrl: './track.css',
})
export class Track {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);

  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly location = signal<SecretCodeLocation | null>(null);

  protected readonly formatSpeed = formatSpeed;
  protected readonly formatCourse = formatCourse;

  private readonly code = this.route.snapshot.paramMap.get('code') ?? '';

  protected readonly markers = computed<MapMarker[]>(() => {
    const loc = this.location();
    if (!loc) {
      return [];
    }
    return [
      {
        id: loc.device_id,
        lat: loc.latitude,
        lng: loc.longitude,
        label: loc.name ?? loc.device_id,
        status: statusOf(loc.received_at),
        kind: 'device',
        courseDeg: loc.course_deg,
        icon: loc.icon,
      },
    ];
  });

  // Refreshes every 10s while the tab is visible -- this page exists so
  // someone can watch a vehicle approach, so it should behave like the live
  // map, not a one-shot lookup.
  protected readonly poller = createPoller(() => this.load(), signal(10_000), true);

  private load(): void {
    if (!this.code) {
      this.loading.set(false);
      this.error.set('No tracking code given.');
      return;
    }
    this.api.publicLocationBySecretCode(this.code).subscribe({
      next: (loc) => {
        this.location.set(loc);
        this.error.set(null);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.error.set(messageFor(err));
        this.loading.set(false);
      },
    });
  }
}
