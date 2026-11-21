import { Component, effect, inject, input, signal, untracked } from '@angular/core';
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
            @for (place of places(); track $index) {
              <li>
                <a [href]="mapUrl(place)" target="_blank" rel="noopener">
                  <strong>{{ $index + 1 }}. {{ name(place) }}</strong>
                </a>
                <span class="faint">
                  {{ summary(place) }}
                </span>
                @if (!auth.isReadOnly()) {
                  @if (naming() === $index) {
                    <app-save-place-form
                      [latitude]="place.latitude"
                      [longitude]="place.longitude"
                      (saved)="naming.set(null)"
                      (cancelled)="naming.set(null)"
                    />
                  } @else {
                    <button type="button" class="link" (click)="naming.set($index)">
                      {{ 'saved.nameThis' | translate }}
                    </button>
                  }
                }
              </li>
            }
          </ol>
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
      color: #fff;
    }
    .places a {
      color: inherit;
      text-decoration: none;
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
