import { Component, computed, inject, input, output } from '@angular/core';

import { AddressService } from '../../core/address.service';
import { DeviceIcons } from '../../core/device-icons.service';
import { DeviceNames } from '../../core/device-names.service';
import { formatCoords, formatTimestamp } from '../../core/format';
import { LocatedPosition } from '../../core/models';
import { MapView } from '../../shared/map/map';
import { MapMarker } from '../../shared/map/map.types';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';

/** Google Maps at one spot, in the app or the browser. */
export function googleMapsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lng.toFixed(6)}`;
}

/**
 * The tracker's answer to "Where is my vehicle?" on a small map: the vehicle at the position it gave,
 * when, the address, and Open in Google Maps. Opens by itself when the answer arrives.
 */
@Component({
  selector: 'app-locate-map-dialog',
  imports: [MapView, TranslatePipe],
  template: `
    <div class="backdrop" role="presentation" (click)="closed.emit()" (keydown.escape)="closed.emit()">
      <div
        class="dialog card"
        role="dialog"
        aria-modal="true"
        data-testid="locate-map-dialog"
        (click)="$event.stopPropagation()" (keyup)="$event.stopPropagation()"
      >
        <h3>{{ 'locate.mapTitle' | translate: { name: label() } }}</h3>
        <div class="dialog-map">
          <app-map [markers]="markers()" [zoom]="16" />
        </div>
        <p class="faint">{{ 'locate.found' | translate }} · {{ when() }}</p>
        @if (!position().gps_fixed) {
          <p class="warn">{{ 'locate.noFix' | translate }}</p>
        }
        @if (addresses.addressFor(position().latitude, position().longitude); as address) {
          <p class="faint">{{ address }}</p>
        }
        <p class="faint mono">{{ coords() }}</p>
        <div class="actions">
          <a
            class="btn primary"
            data-testid="locate-google"
            [href]="googleUrl()"
            target="_blank"
            rel="noopener noreferrer"
            >{{ 'locate.openGoogle' | translate }}</a
          >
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
      height: 280px;
    }
    .warn {
      color: var(--warning, #b45309);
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
export class LocateMapDialog {
  protected readonly addresses = inject(AddressService);
  private readonly names = inject(DeviceNames);
  private readonly icons = inject(DeviceIcons);

  readonly deviceId = input.required<string>();
  readonly position = input.required<LocatedPosition>();
  /** When the answer is from: the tracker's own time, else when it arrived. */
  readonly at = input<string | null>(null);
  readonly closed = output<void>();

  protected readonly label = computed(() => this.names.labelFor(this.deviceId()));
  protected readonly when = computed(() => {
    const at = this.at();
    return at ? formatTimestamp(at) : '';
  });
  protected readonly coords = computed(() => formatCoords(this.position().latitude, this.position().longitude));
  protected readonly googleUrl = computed(() => googleMapsUrl(this.position().latitude, this.position().longitude));
  protected readonly markers = computed<MapMarker[]>(() => {
    const p = this.position();
    return [
      {
        id: this.deviceId(),
        lat: p.latitude,
        lng: p.longitude,
        label: this.label(),
        kind: 'current',
        status: 'live',
        icon: this.icons.iconFor(this.deviceId()),
        courseDeg: p.course_deg,
      },
    ];
  });
}
