import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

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

const REFRESH_MS = 30_000;

/**
 * Public, no-login vehicle tracker -- the page a shared secret-code link
 * opens. Reachable while signed out (see app.routes.ts: no guard on this
 * route), and works the same if the visitor happens to be signed in too --
 * it never touches AuthService or TrackingStore, only the one anonymous
 * endpoint the code unlocks (api/routers/devices.py's
 * get_location_by_secret_code).
 *
 * Laid out map-first: whoever opens one of these links is waiting for a
 * vehicle, so the map is the page and the readings sit over it rather than
 * pushing it below the fold on a phone.
 */
@Component({
  selector: 'app-track',
  imports: [MapView, StatusBadge, RelativeTimePipe, TranslatePipe, RouterLink],
  templateUrl: './track.html',
  styleUrl: './track.css',
})
export class Track {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);

  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly location = signal<SecretCodeLocation | null>(null);
  /** Keeps the map centred on the vehicle as new fixes land. */
  protected readonly follow = signal(true);
  /** Transient "Link copied" confirmation. */
  protected readonly shared = signal(false);

  protected readonly formatSpeed = formatSpeed;
  protected readonly formatCourse = formatCourse;

  protected readonly code = this.route.snapshot.paramMap.get('code') ?? '';

  protected readonly vehicleName = computed(() => {
    const loc = this.location();
    return loc ? (loc.name ?? loc.device_id) : '';
  });

  /** True once the vehicle has been reporting 0 km/h -- worth saying plainly,
   * since "stopped" is the thing someone waiting for a bus wants to know. */
  protected readonly stopped = computed(() => (this.location()?.speed_kmh ?? 0) === 0);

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

  // Refreshes while the tab is visible -- this page exists so someone can
  // watch a vehicle approach, so it behaves like the live map rather than a
  // one-shot lookup.
  protected readonly poller = createPoller(() => this.load(), signal(REFRESH_MS), true);

  constructor() {
    // The poller only fires after its first interval; someone who just
    // opened the link should not stare at a spinner for 10 seconds.
    this.load();
  }

  private load(): void {
    if (!this.code) {
      this.loading.set(false);
      this.error.set('No tracking code in this link.');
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

  protected retry(): void {
    this.loading.set(true);
    this.error.set(null);
    this.poller.runNow();
  }

  protected toggleFollow(): void {
    this.follow.update((on) => !on);
  }

  /**
   * Hands off the page's own URL -- the native share sheet on a phone, the
   * clipboard everywhere else. This is the whole point of a code-based link,
   * so it is the one primary action on the page.
   */
  protected share(): void {
    const url = window.location.href;
    const nav = navigator as Navigator & { share?: (data: ShareData) => Promise<void> };
    if (nav.share) {
      nav.share({ title: this.vehicleName(), url }).catch(() => {});
      return;
    }
    navigator.clipboard
      ?.writeText(url)
      .then(() => {
        this.shared.set(true);
        setTimeout(() => this.shared.set(false), 2000);
      })
      .catch(() => {});
  }
}
