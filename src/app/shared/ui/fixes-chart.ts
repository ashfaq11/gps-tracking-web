import { Component, computed, input, signal } from '@angular/core';
import { TranslatePipe } from '../pipes/translate.pipe';

import { DISPLAY_TIMEZONE, displayLocale, parseTime } from '../../core/format';
import { FixBucket } from '../../core/models';

interface Bar {
  /** Bucket start, epoch ms. */
  at: number;
  fixes: number;
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
}

const VIEW_W = 800;
const VIEW_H = 190;
const PAD = { top: 14, right: 8, bottom: 22, left: 40 };

/**
 * Ingestion volume over time.
 *
 * One series, so no legend -- the card title names it. The point of this
 * chart is spotting the hour a fleet went quiet, which means empty buckets
 * have to be drawn: the API omits them (see stats.fixes_over_time), so a gap
 * would otherwise close up and a four-hour outage would look like four
 * healthy bars side by side. `densify` puts the missing buckets back.
 */
@Component({
  imports: [TranslatePipe],
  selector: 'app-fixes-chart',
  template: `
    @if (bars().length) {
      <figure>
        <svg
          [attr.viewBox]="viewBox"
          preserveAspectRatio="none"
          role="img"
          [attr.aria-label]="summaryText()"
          (mouseleave)="hovered.set(null)"
        >
          <!-- Gridlines sit behind the data and stay recessive. -->
          <!-- Tracked by position, not by the label: with a peak of 1 the
               three labels round to 0, 0 and 1, and a duplicate key makes
               Angular drop a gridline. -->
          @for (line of gridLines(); track line.y) {
            <line
              class="grid"
              [attr.x1]="padLeft"
              [attr.x2]="innerRight"
              [attr.y1]="line.y"
              [attr.y2]="line.y"
            />
            <text class="axis" [attr.x]="padLeft - 6" [attr.y]="line.y + 3.5">
              {{ line.value }}
            </text>
          }

          @for (bar of bars(); track bar.at) {
            <!-- A full-height hit target: single-fix bars are 2px tall and
                 would otherwise be unhoverable. -->
            <rect
              class="hit"
              [attr.x]="bar.x"
              [attr.y]="padTop"
              [attr.width]="bar.width"
              [attr.height]="plotHeight"
              (mouseenter)="hovered.set(bar)"
              (focus)="hovered.set(bar)"
              tabindex="0"
              role="graphics-symbol"
              [attr.aria-label]="bar.label + ': ' + bar.fixes + ' positions'"
            />
            @if (bar.fixes > 0) {
              <path
                class="bar"
                [class.dim]="hovered() && hovered()!.at !== bar.at"
                [attr.d]="barPath(bar)"
              />
            }
          }

          @for (tick of xTicks(); track tick.at) {
            <text class="axis mid" [attr.x]="tick.x" [attr.y]="viewHeight - 6">{{ tick.label }}</text>
          }
        </svg>

        @if (hovered(); as bar) {
          <div class="tip" [style.left.%]="tipLeft(bar)">
            <strong>{{ bar.fixes }}</strong> {{ bar.fixes === 1 ? 'position' : 'positions' }}
            <span class="muted">{{ bar.label }}</span>
          </div>
        }

        <figcaption class="faint">
          Peak {{ peak() }} per {{ bucketMinutes() }} min · {{ total() }} positions over
          {{ hours() }} h
        </figcaption>
      </figure>
    } @else {
      <p class="empty muted">{{ 'chart.empty' | translate }}</p>
    }
  `,
  styles: `
    :host {
      display: block;
    }

    figure {
      margin: 0;
      position: relative;
    }

    svg {
      display: block;
      width: 100%;
      height: 190px;
      overflow: visible;
    }

    .bar {
      fill: var(--accent);
      transition: fill 0.12s ease;
    }

    .bar.dim {
      fill: var(--chart-bar-dim);
    }

    .hit {
      fill: transparent;
      outline: none;
    }

    .hit:hover + .bar,
    .hit:focus-visible + .bar {
      fill: var(--accent-strong);
    }

    .hit:focus-visible {
      fill: rgba(56, 189, 248, 0.08);
    }

    .grid {
      stroke: var(--border);
      stroke-width: 1;
      vector-effect: non-scaling-stroke;
    }

    .axis {
      fill: var(--text-faint);
      font-size: 10px;
      text-anchor: end;
      font-variant-numeric: tabular-nums;
    }

    .axis.mid {
      text-anchor: middle;
    }

    .tip {
      position: absolute;
      top: -4px;
      transform: translateX(-50%);
      background: var(--bg-raised-2);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-sm);
      padding: 4px 9px;
      font-size: 0.75rem;
      white-space: nowrap;
      pointer-events: none;
      box-shadow: var(--shadow);
      display: flex;
      gap: 6px;
      align-items: baseline;
    }

    figcaption {
      margin-top: 6px;
      font-size: 0.75rem;
    }

    .empty {
      padding: 40px 0;
      text-align: center;
    }
  `,
})
export class FixesChart {
  readonly buckets = input<readonly FixBucket[]>([]);
  readonly hours = input(24);
  readonly bucketMinutes = input(60);

  protected readonly hovered = signal<Bar | null>(null);

  protected readonly viewBox = `0 0 ${VIEW_W} ${VIEW_H}`;
  protected readonly viewHeight = VIEW_H;
  protected readonly padTop = PAD.top;
  protected readonly padLeft = PAD.left;
  protected readonly innerRight = VIEW_W - PAD.right;
  protected readonly plotHeight = VIEW_H - PAD.top - PAD.bottom;

  private readonly series = computed(() =>
    densify(this.buckets(), this.hours(), this.bucketMinutes()),
  );

  protected readonly peak = computed(() =>
    this.series().reduce((max, point) => Math.max(max, point.fixes), 0),
  );

  protected readonly total = computed(() =>
    this.series().reduce((sum, point) => sum + point.fixes, 0),
  );

  protected readonly bars = computed<Bar[]>(() => {
    const series = this.series();
    if (!series.length) {
      return [];
    }

    const scaleMax = Math.max(1, this.peak());
    const plotWidth = VIEW_W - PAD.left - PAD.right;
    const slot = plotWidth / series.length;
    // A 2px surface gap between bars, but never eat a narrow bar entirely.
    const width = Math.max(1.5, slot - 2);

    return series.map((point, index) => {
      const height = (point.fixes / scaleMax) * this.plotHeight;
      return {
        at: point.at,
        fixes: point.fixes,
        x: PAD.left + index * slot + (slot - width) / 2,
        y: PAD.top + this.plotHeight - height,
        width,
        height,
        label: labelFor(point.at, this.bucketMinutes()),
      };
    });
  });

  protected readonly gridLines = computed(() => {
    const scaleMax = Math.max(1, this.peak());
    return [0, 0.5, 1].map((fraction) => ({
      value: Math.round(scaleMax * fraction),
      y: PAD.top + this.plotHeight * (1 - fraction),
    }));
  });

  /** Three or four labels, not one per bucket. */
  protected readonly xTicks = computed(() => {
    const bars = this.bars();
    if (bars.length < 2) {
      return bars.map((bar) => ({ at: bar.at, x: bar.x + bar.width / 2, label: bar.label }));
    }
    const wanted = 4;
    const step = Math.max(1, Math.floor((bars.length - 1) / (wanted - 1)));
    const ticks: { at: number; x: number; label: string }[] = [];
    for (let i = 0; i < bars.length; i += step) {
      ticks.push({
        at: bars[i].at,
        x: bars[i].x + bars[i].width / 2,
        label: shortLabel(bars[i].at),
      });
    }
    return ticks;
  });

  protected readonly summaryText = computed(
    () =>
      `Positions received per ${this.bucketMinutes()} minutes over the last ${this.hours()} hours. ` +
      `Total ${this.total()}, peak ${this.peak()}.`,
  );

  /** Rounded top, square base -- the bar is anchored to the axis. */
  protected barPath(bar: Bar): string {
    const r = Math.min(4, bar.width / 2, bar.height);
    const bottom = bar.y + bar.height;
    return (
      `M${bar.x},${bottom} L${bar.x},${bar.y + r} Q${bar.x},${bar.y} ${bar.x + r},${bar.y} ` +
      `L${bar.x + bar.width - r},${bar.y} Q${bar.x + bar.width},${bar.y} ` +
      `${bar.x + bar.width},${bar.y + r} L${bar.x + bar.width},${bottom} Z`
    );
  }

  protected tipLeft(bar: Bar): number {
    const centre = ((bar.x + bar.width / 2) / VIEW_W) * 100;
    // Keep the tooltip inside the card at both ends.
    return Math.min(92, Math.max(8, centre));
  }
}

interface Point {
  at: number;
  fixes: number;
}

/**
 * Put the API's omitted empty buckets back, so a quiet period reads as a gap
 * rather than being closed up.
 */
export function densify(
  buckets: readonly FixBucket[],
  hours: number,
  bucketMinutes: number,
  now = Date.now(),
): Point[] {
  const counts = new Map<number, number>();
  for (const bucket of buckets) {
    const at = parseTime(bucket.bucket);
    if (at !== null) {
      counts.set(at, (counts.get(at) ?? 0) + bucket.fixes);
    }
  }

  const width = bucketMinutes * 60_000;
  const span = hours * 3_600_000;
  // Anchor the grid on the API's own bucket boundaries when we have one, so
  // observed counts land in the slot they belong to rather than straddling.
  const anchor = counts.size ? Math.min(...counts.keys()) : Math.floor(now / width) * width;
  const end = Math.floor(now / width) * width;
  const start = end - span + width;
  const first = anchor - Math.ceil((anchor - start) / width) * width;

  const points: Point[] = [];
  for (let at = first; at <= end; at += width) {
    points.push({ at, fixes: counts.get(at) ?? 0 });
  }

  // Anything outside the generated grid (clock skew between API and browser)
  // is better shown at the edge than dropped.
  for (const [at, fixes] of counts) {
    if (!points.some((point) => point.at === at)) {
      points.push({ at, fixes });
    }
  }
  points.sort((a, b) => a.at - b.at);
  return points;
}

function labelFor(at: number, bucketMinutes: number): string {
  const date = new Date(at);
  return bucketMinutes >= 1440
    ? date.toLocaleDateString(displayLocale(), {
        month: 'short',
        day: 'numeric',
        timeZone: DISPLAY_TIMEZONE,
      })
    : date.toLocaleString(displayLocale(), {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: DISPLAY_TIMEZONE,
      });
}

function shortLabel(at: number): string {
  return new Date(at).toLocaleTimeString(displayLocale(), {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: DISPLAY_TIMEZONE,
  });
}
