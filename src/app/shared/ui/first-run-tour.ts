import { Component, computed, effect, ElementRef, inject, signal, untracked, viewChild } from '@angular/core';

import { AuthService } from '../../core/auth.service';
import { TourService } from '../../core/tour.service';
import { TranslatePipe } from '../pipes/translate.pipe';

interface Step {
  key: string;
}

/**
 * A short intro (four steps, five for an admin) over the page: Live map,
 * Vehicles, Alerts, History and reports, and for an admin the Announcements
 * and Users menus. Back / Next / Skip, step dots, Escape skips, and Done on the
 * last step; all of them mark it seen (see TourService). Nothing in it asks
 * anything of the person, and the page under it is not touched.
 */
@Component({
  selector: 'app-first-run-tour',
  imports: [TranslatePipe],
  template: `
    @if (tour.open()) {
      <div class="scrim" (click)="tour.close()" (keydown.escape)="tour.close()" role="presentation">
        <div
          class="dialog card"
          role="dialog"
          aria-modal="true"
          [attr.aria-labelledby]="'tour-title'"
          (click)="$event.stopPropagation()"
          (keydown.escape)="tour.close()"
        >
          <p class="count faint">{{ 'tour.step' | translate: { n: index() + 1, total: steps().length } }}</p>
          <h2 id="tour-title">{{ ('tour.' + current().key + '.title') | translate }}</h2>
          <p class="text">{{ ('tour.' + current().key + '.text') | translate }}</p>
          <div class="dots" aria-hidden="true">
            @for (step of steps(); track step.key; let i = $index) {
              <span class="dot" [class.on]="i === index()"></span>
            }
          </div>
          <div class="actions">
            <button type="button" class="ghost" (click)="tour.close()">{{ 'tour.skip' | translate }}</button>
            <span class="spacer"></span>
            @if (index() > 0) {
              <button type="button" (click)="back()">{{ 'tour.back' | translate }}</button>
            }
            <button #primary type="button" class="primary" (click)="next()">
              {{ (last() ? 'tour.done' : 'tour.next') | translate }}
            </button>
          </div>
        </div>
      </div>
    }
  `,
  styles: `
    .scrim {
      position: fixed;
      inset: 0;
      z-index: 900;
      display: grid;
      place-items: center;
      padding: 16px;
      background: rgba(0, 0, 0, 0.5);
    }

    .dialog {
      width: min(420px, 100%);
      padding: 20px;
      background: var(--bg-raised);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      box-shadow: var(--shadow);
    }

    .count {
      margin: 0 0 4px;
      font-size: 0.75rem;
    }

    h2 {
      margin: 0 0 8px;
      font-size: 1.125rem;
    }

    .text {
      margin: 0 0 16px;
      line-height: 1.5;
    }

    .dots {
      display: flex;
      gap: 6px;
      margin-bottom: 16px;
    }

    .dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--border-strong);
    }

    .dot.on {
      background: var(--accent);
    }

    .actions {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .spacer {
      flex: 1;
    }
  `,
})
export class FirstRunTour {
  protected readonly tour = inject(TourService);
  private readonly auth = inject(AuthService);
  private readonly primary = viewChild<ElementRef<HTMLButtonElement>>('primary');

  protected readonly index = signal(0);

  protected readonly steps = computed<Step[]>(() => {
    const steps = [{ key: 'map' }, { key: 'vehicles' }, { key: 'alerts' }, { key: 'history' }];
    return this.auth.isAdmin() ? [...steps, { key: 'admin' }] : steps;
  });

  protected readonly current = computed(() => this.steps()[Math.min(this.index(), this.steps().length - 1)]);
  protected readonly last = computed(() => this.index() >= this.steps().length - 1);

  constructor() {
    // Another opening (Settings > "Show the tour again") starts from the first step.
    effect(() => {
      if (this.tour.open()) {
        untracked(() => this.index.set(0));
      }
    });
    // Keyboard users land on the button that moves on.
    effect(() => {
      const button = this.primary();
      if (button) {
        untracked(() => button.nativeElement.focus());
      }
    });
    this.tour.openIfFirstRun();
  }

  protected next(): void {
    if (this.last()) {
      this.tour.close();
    } else {
      this.index.update((i) => i + 1);
    }
  }

  protected back(): void {
    this.index.update((i) => Math.max(0, i - 1));
  }
}
