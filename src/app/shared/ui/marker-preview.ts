import { Component, computed, inject, input } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';

import { VehicleIcon, vehicleSvg } from '../map/vehicle-icons';

/**
 * A marker glyph on its own, for the Settings picker -- so choosing an icon
 * shows the shape rather than only its name.
 *
 * Draws the same SVG the map draws, at rest (no heading rotation): this is a
 * choice of vehicle, not a live position.
 */
@Component({
  selector: 'app-marker-preview',
  host: { '[style.--marker-size.px]': 'size()' },
  template: `<span class="device-pin preview" [innerHTML]="svg()"></span>`,
  styles: `
    :host {
      display: inline-flex;
      flex: none;
    }

    .preview {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: var(--marker-size, 28px);
      height: var(--marker-size, 28px);
      border-radius: 50%;
      background: transparent;
      border: 1px solid var(--border-strong);
    }

    :host ::ng-deep svg {
      width: 64%;
      height: 64%;
    }

    /* The picker is about shape, so every option is drawn in one neutral ink
       -- status colour belongs on the map, where it means something. */
    :host ::ng-deep .shell {
      fill: var(--text);
    }

    :host ::ng-deep .glass {
      fill: var(--bg-raised);
    }

    :host ::ng-deep .wheel {
      fill: var(--text-muted);
    }
  `,
})
export class MarkerPreview {
  readonly icon = input.required<VehicleIcon>();
  /** The circle's size in px; the glyph scales with it. */
  readonly size = input<number>(28);

  private readonly sanitizer = inject(DomSanitizer);

  // The markup is built from a fixed table in vehicle-icons.ts, never from
  // anything a device or a user supplied.
  protected readonly svg = computed(() =>
    this.sanitizer.bypassSecurityTrustHtml(vehicleSvg(this.icon(), 0, false)),
  );
}
