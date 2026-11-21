import { Component, inject, input, output, signal } from '@angular/core';

import { AuthService } from '../../core/auth.service';
import { SavedPlacesService } from '../../core/saved-places.service';
import { TranslatePipe } from '../pipes/translate.pipe';

/**
 * "Name this place": a small inline form that saves the given position as a saved place. An admin also
 * sees "Share with everyone". On success it tells the parent (`saved`) and the list refreshes itself.
 */
@Component({
  selector: 'app-save-place-form',
  imports: [TranslatePipe],
  template: `
    <form class="save-place" (submit)="save($event)">
      <input
        type="text"
        name="place-name"
        maxlength="60"
        [value]="name()"
        [attr.aria-label]="'saved.nameLabel' | translate"
        [placeholder]="'saved.namePlaceholder' | translate"
        (input)="name.set($any($event.target).value)"
      />
      <label class="inline">
        {{ 'saved.radiusLabel' | translate }}
        <input
          type="number"
          name="place-radius"
          min="20"
          max="2000"
          step="10"
          [value]="radius()"
          (input)="radius.set(+$any($event.target).value)"
        />
      </label>
      @if (auth.isAdmin()) {
        <label class="inline">
          <input type="checkbox" name="place-shared" [checked]="shared()" (change)="shared.set($any($event.target).checked)" />
          {{ 'saved.share' | translate }}
        </label>
      }
      <button type="submit" [disabled]="busy() || !name().trim()">{{ 'common.save' | translate }}</button>
      <button type="button" class="ghost" (click)="cancelled.emit()">{{ 'common.cancel' | translate }}</button>
      @if (failed()) {
        <span class="error" role="alert">{{ 'saved.failed' | translate }}</span>
      }
    </form>
  `,
  styles: `
    .save-place {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      align-items: center;
      margin-top: 0.4rem;
    }
    .save-place input[type='text'] {
      min-width: 10rem;
    }
    .save-place input[type='number'] {
      width: 5.5rem;
    }
    .inline {
      display: inline-flex;
      gap: 0.3rem;
      align-items: center;
    }
  `,
})
export class SavePlaceForm {
  protected readonly auth = inject(AuthService);
  private readonly places = inject(SavedPlacesService);

  readonly latitude = input.required<number>();
  readonly longitude = input.required<number>();
  readonly saved = output<void>();
  readonly cancelled = output<void>();

  protected readonly name = signal('');
  protected readonly radius = signal(150);
  protected readonly shared = signal(false);
  protected readonly busy = signal(false);
  protected readonly failed = signal(false);

  protected save(event: Event): void {
    event.preventDefault();
    const name = this.name().trim();
    if (!name || this.busy()) return;
    this.busy.set(true);
    this.failed.set(false);
    this.places
      .add({
        name,
        latitude: this.latitude(),
        longitude: this.longitude(),
        radius_m: Math.min(2000, Math.max(20, Math.round(this.radius() || 150))),
        shared: this.auth.isAdmin() && this.shared(),
      })
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.saved.emit();
        },
        error: () => {
          this.busy.set(false);
          this.failed.set(true);
        },
      });
  }
}
