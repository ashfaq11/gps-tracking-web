import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';

import { AddressService } from '../../core/address.service';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { formatCoords, formatDurationMin, formatShortTimestamp } from '../../core/format';
import { Language } from '../../core/language.service';
import { TopPlace } from '../../core/models';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { SavePlaceForm } from '../../shared/ui/save-place-form';

const PERIODS = [7, 14, 30] as const;
/** Places shown at a time; the pager below the list moves through the rest. */
const PAGE_SIZE = 5;

/**
 * Where a vehicle stands most: the spots it stopped for 10+ minutes over the last 7, 14 or 30
 * days, longest total first. Hidden when the backend does not have the route (404).
 */
@Component({
  selector: 'app-top-places',
  imports: [TranslatePipe, SavePlaceForm],
  template: `
    @if (available()) {
      <section class="card">
        <div class="card-head">
          <h2>{{ 'places.title' | translate }}</h2>
          <div class="row" role="group">
            @for (d of periods; track d) {
              <button
                type="button"
                class="chip"
                [class.active]="days() === d"
                [attr.aria-pressed]="days() === d"
                (click)="days.set(d)"
              >
                {{ d }} {{ 'places.days' | translate }}
              </button>
            }
          </div>
        </div>
        @if (loading()) {
          <p class="faint">{{ 'places.loading' | translate }}</p>
        } @else if (places().length === 0) {
          <p class="faint">{{ 'places.empty' | translate }}</p>
        } @else {
          <ol class="places">
            @for (place of shown(); track $index; let i = $index) {
              <li>
                <a [href]="mapUrl(place)" target="_blank" rel="noopener">
                  <strong>{{ first() + i + 1 }}. {{ name(place) }}</strong>
                </a>
                <span class="faint">
                  {{ summary(place) }}
                </span>
                @if (!auth.isReadOnly()) {
                  @if (naming() === first() + i) {
                    <app-save-place-form
                      [latitude]="place.latitude"
                      [longitude]="place.longitude"
                      (saved)="naming.set(null)"
                      (cancelled)="naming.set(null)"
                    />
                  } @else {
                    <button type="button" class="link" (click)="naming.set(first() + i)">
                      {{ 'saved.nameThis' | translate }}
                    </button>
                  }
                }
              </li>
            }
          </ol>
          @if (pages().length > 1) {
            <nav class="pager" [attr.aria-label]="'places.title' | translate">
              <button
                type="button"
                class="page-btn"
                [disabled]="page() === 0"
                (click)="goTo(page() - 1)"
                [attr.aria-label]="'pager.prev' | translate"
              >‹</button>
              @for (n of pages(); track n) {
                <button
                  type="button"
                  class="page-btn"
                  [class.active]="page() === n"
                  [attr.aria-current]="page() === n ? 'page' : null"
                  (click)="goTo(n)"
                >{{ n + 1 }}</button>
              }
              <button
                type="button"
                class="page-btn"
                [disabled]="page() === pages().length - 1"
                (click)="goTo(page() + 1)"
                [attr.aria-label]="'pager.next' | translate"
              >›</button>
            </nav>
          }
        }
      </section>
    }
  `,
  styles: `
    .places {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 0.6rem;
    }
    .places li {
      display: grid;
      gap: 0.15rem;
    }
    .chip {
      border: 1px solid var(--border, #cbd5e1);
      background: transparent;
      color: inherit;
      border-radius: 999px;
      padding: 0.2rem 0.7rem;
      font: inherit;
      cursor: pointer;
    }
    .chip.active {
      background: var(--accent, #4f46e5);
      border-color: var(--accent, #4f46e5);
      color: var(--on-accent);
    }
    .places a {
      color: inherit;
      text-decoration: none;
    }
    .pager {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 6px;
      margin-top: 14px;
    }
    .page-btn {
      min-width: 34px;
      height: 34px;
      padding: 0 10px;
      border: 1px solid var(--border);
      border-radius: 10px;
      background: var(--bg-raised);
      color: var(--text);
      font: inherit;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      cursor: pointer;
    }
    .page-btn:hover:not(:disabled) {
      border-color: var(--accent);
      color: var(--accent);
    }
    .page-btn.active {
      background: var(--accent);
      border-color: var(--accent);
      color: var(--on-accent);
    }
    .page-btn:disabled {
      opacity: 0.4;
      cursor: default;
    }
    .link {
      justify-self: start;
      background: none;
      border: 0;
      padding: 0;
      color: var(--accent, #4f46e5);
      font: inherit;
      cursor: pointer;
    }
  `,
})
export class TopPlaces {
  private readonly api = inject(ApiService);
  private readonly addresses = inject(AddressService);
  private readonly language = inject(Language);
  protected readonly auth = inject(AuthService);

  readonly deviceId = input.required<string>();
  protected readonly periods = PERIODS;
  protected readonly days = signal<number>(14);
  protected readonly places = signal<readonly TopPlace[]>([]);
  protected readonly loading = signal(true);
  protected readonly available = signal(true);
  /** The page of places on show, from 0. */
  protected readonly page = signal(0);
  protected readonly pages = computed(() =>
    Array.from({ length: Math.ceil(this.places().length / PAGE_SIZE) }, (_, n) => n),
  );
  /** Index of the first place on this page. */
  protected readonly first = computed(() => this.page() * PAGE_SIZE);
  protected readonly shown = computed(() => this.places().slice(this.first(), this.first() + PAGE_SIZE));

  protected goTo(n: number): void {
    this.page.set(Math.min(Math.max(n, 0), Math.max(this.pages().length - 1, 0)));
    this.naming.set(null);
  }

  /** The row whose "Name this place" form is open. */
  protected readonly naming = signal<number | null>(null);

  constructor() {
    effect(() => {
      const id = this.deviceId();
      const days = this.days();
      untracked(() => this.load(id, days));
    });
  }

  private load(id: string, days: number): void {
    this.loading.set(true);
    this.api.topPlaces(id, days).subscribe({
      next: (rows) => {
        if (this.deviceId() !== id || this.days() !== days) return;
        this.places.set(rows);
        this.page.set(0);
        this.loading.set(false);
      },
      error: (e: HttpErrorResponse) => {
        // An older backend (404) has no such route: the card is simply not there.
        if (e?.status === 404) this.available.set(false);
        this.places.set([]);
        this.loading.set(false);
      },
    });
  }

  protected name(place: TopPlace): string {
    return this.addresses.addressFor(place.latitude, place.longitude) ?? formatCoords(place.latitude, place.longitude);
  }

  protected summary(place: TopPlace): string {
    return this.language.t('places.summary', {
      visits: String(place.visits),
      total: formatDurationMin(place.total_minutes),
      longest: formatDurationMin(place.longest_minutes),
      last: formatShortTimestamp(place.last_visit),
    });
  }

  protected mapUrl(place: TopPlace): string {
    return `https://www.google.com/maps?q=${place.latitude},${place.longitude}`;
  }
}
