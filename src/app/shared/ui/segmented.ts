import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MatButtonToggle, MatButtonToggleGroup } from '@angular/material/button-toggle';

/** One choice of a segmented control. `value` is what comes back in `picked`. */
export interface SegmentedOption {
  value: string;
  label: string;
  /** A small count shown after the label (orders per status, say). */
  count?: number | null;
  title?: string;
  disabled?: boolean;
}

/**
 * The app's one-of-few switch (periods, filters, levels) as a Material button-toggle group.
 *
 * It replaces the hand-written `.segmented` strips: the same choices, the same one-selected-at-a-time
 * behaviour, with Material's focus, ripple and 44 px touch targets, in the app's own colours (the theme
 * maps Material's tokens onto the app's CSS variables, so light and dark follow the usual switch).
 *
 * Values are strings so that "none" and "all" are ordinary choices; the parent maps them back.
 * `picked` fires on a person's choice only, never when the parent changes `value`.
 */
@Component({
  selector: 'app-segmented',
  imports: [MatButtonToggleGroup, MatButtonToggle],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: inline-block;
      max-width: 100%;
    }
    mat-button-toggle-group {
      --mat-button-toggle-height: 40px;
      --mat-button-toggle-shape: var(--radius-sm, 8px);
      --mat-button-toggle-background-color: transparent;
      --mat-button-toggle-text-color: var(--text-muted);
      --mat-button-toggle-divider-color: var(--border);
      --mat-button-toggle-selected-state-background-color: var(--accent-soft);
      --mat-button-toggle-selected-state-text-color: var(--accent);
      --mat-button-toggle-label-text-size: 0.875rem;
      border-color: var(--border-strong);
      max-width: 100%;
      overflow-x: auto;
      scrollbar-width: none;
    }
    mat-button-toggle-group::-webkit-scrollbar {
      display: none;
    }
    /* A touch target of 44 px on every width, whatever the height token says. */
    :host ::ng-deep .mat-button-toggle-button {
      min-height: 44px;
    }
    :host ::ng-deep .mat-button-toggle-label-content {
      line-height: 1.2;
      padding: 0 12px;
      white-space: nowrap;
    }
    .n {
      margin-left: 6px;
      font-size: 0.75rem;
      opacity: 0.75;
    }
    @media (prefers-reduced-motion: reduce) {
      :host ::ng-deep .mat-button-toggle,
      :host ::ng-deep .mat-ripple-element {
        transition: none !important;
        animation: none !important;
      }
    }
  `,
  template: `
    <mat-button-toggle-group
      [value]="value()"
      [disabled]="disabled()"
      [attr.aria-label]="label() || null"
      hideSingleSelectionIndicator
      (change)="picked.emit($event.value)"
    >
      @for (option of options(); track option.value) {
        <mat-button-toggle
          [value]="option.value"
          [disabled]="option.disabled ?? false"
          [attr.title]="option.title ?? null"
        >
          {{ option.label }}
          @if ((option.count ?? null) !== null) {
            <span class="n">{{ option.count }}</span>
          }
        </mat-button-toggle>
      }
    </mat-button-toggle-group>
  `,
})
export class Segmented {
  readonly options = input.required<readonly SegmentedOption[]>();
  /** The selected option's `value`; any other value (or empty) selects nothing. */
  readonly value = input<string | null>(null);
  /** Names the group for screen readers. */
  readonly label = input<string>('');
  readonly disabled = input<boolean>(false);
  readonly picked = output<string>();
}
