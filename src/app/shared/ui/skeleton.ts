import { Component, computed, input } from '@angular/core';

/**
 * Grey placeholder rows with a soft shimmer, shown where a list or table is
 * still loading: `<app-skeleton [rows]="5" />`. It says "something is coming
 * here" and keeps the page from jumping when the data arrives, which a lone
 * spinner does not. Silent for screen readers apart from one "Loading"
 * status, and still (no shimmer) for people who asked for reduced motion.
 */
@Component({
  selector: 'app-skeleton',
  template: `
    <div class="skeleton" role="status" aria-live="polite" [attr.aria-label]="label()">
      @for (row of items(); track row) {
        <div class="row" aria-hidden="true">
          <span class="bar wide"></span>
          <span class="bar"></span>
          <span class="bar short"></span>
        </div>
      }
    </div>
  `,
  styles: `
    .skeleton {
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 14px 16px;
    }

    .row {
      display: grid;
      grid-template-columns: 2.4fr 1.4fr 0.8fr;
      gap: 16px;
      align-items: center;
      padding: 10px 0;
      border-bottom: 1px solid var(--border, rgba(128, 128, 128, 0.18));
    }

    .bar {
      height: 14px;
      border-radius: 7px;
      background: linear-gradient(
        90deg,
        var(--skeleton-base, rgba(128, 128, 128, 0.16)) 25%,
        var(--skeleton-shine, rgba(128, 128, 128, 0.3)) 50%,
        var(--skeleton-base, rgba(128, 128, 128, 0.16)) 75%
      );
      background-size: 200% 100%;
      animation: skeleton-shimmer 1.3s ease-in-out infinite;
    }

    .bar.wide {
      height: 16px;
    }

    .bar.short {
      width: 60%;
    }

    @keyframes skeleton-shimmer {
      from {
        background-position: 200% 0;
      }
      to {
        background-position: -200% 0;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .bar {
        animation: none;
      }
    }

    @media (max-width: 600px) {
      .row {
        grid-template-columns: 1fr 0.6fr;
      }

      .bar.short {
        display: none;
      }
    }
  `,
})
export class Skeleton {
  /** How many placeholder rows to draw. */
  readonly rows = input(4);
  /** The word a screen reader says; the page passes its own translated "Loading". */
  readonly label = input('Loading');

  protected readonly items = computed(() => Array.from({ length: Math.max(1, Math.min(12, this.rows())) }, (_, i) => i));
}
