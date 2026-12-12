import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '../pipes/translate.pipe';
import { speedLegend } from './speed-bands';

/** The speed-coloured track's key: a small strip laid over a map corner. */
@Component({
  selector: 'app-speed-legend',
  standalone: true,
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="title">{{ 'map.speedLegend' | translate }}</span>
    @for (row of rows(); track row.color) {
      <span class="row"><i [style.background]="row.color"></i>{{ row.label }}</span>
    }
  `,
  styles: `
    :host {
      position: absolute;
      /* Above the map's scale bar, bottom left. */
      left: 10px;
      bottom: 34px;
      z-index: 500;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 8px;
      max-width: calc(100% - 16px);
      padding: 4px 8px;
      border-radius: 8px;
      background: var(--bg-raised);
      box-shadow: var(--shadow);
      font-size: 11px;
      line-height: 1.3;
      pointer-events: none;
    }
    .title { font-weight: 600; }
    .row { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
    i { width: 12px; height: 4px; border-radius: 2px; display: inline-block; }
  `,
})
export class SpeedLegend {
  /** The vehicle's overspeed limit, km/h; red starts above it. */
  readonly limitKmh = input<number | null>(null);
  protected readonly rows = computed(() => speedLegend(this.limitKmh()));
}
