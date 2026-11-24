import { Component, computed, inject, signal } from '@angular/core';

import { AddressService } from '../../core/address.service';
import { AuthService } from '../../core/auth.service';
import { formatCoords } from '../../core/format';
import { Language } from '../../core/language.service';
import { SavedPlace } from '../../core/models';
import { SavedPlacesService } from '../../core/saved-places.service';
import { Confirm } from '../../shared/ui/confirm-dialog';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';

/**
 * Saved places: the names this account gave to spots ("Home", "Depot"), plus the ones an admin shared. A
 * name replaces the street address wherever a position is shown. New ones are added with "Name this place"
 * (on a vehicle's top places and its live position); here they are renamed, resized or deleted. A read-only
 * account sees the list without the edit buttons; a shared place can be changed by an admin only.
 */
@Component({
  selector: 'app-saved-places-page',
  imports: [TranslatePipe],
  template: `
    <div class="page">
      <div class="page-head">
        <div>
          <h1 class="tab-title">{{ 'nav.savedPlaces' | translate }}</h1>
          <p class="sub">{{ 'saved.hint' | translate }}</p>
        </div>
      </div>

      @if (!store.available()) {
        <p class="faint">{{ 'saved.unavailable' | translate }}</p>
      } @else if (!store.loaded()) {
        <p class="faint">{{ 'places.loading' | translate }}</p>
      } @else if (store.places().length === 0) {
        <p class="faint">{{ 'saved.empty' | translate }}</p>
      } @else {
        <ul class="list">
          @for (place of store.places(); track place.id) {
            <li class="card">
              @if (editing() === place.id) {
                <form class="edit" (submit)="saveEdit($event, place)">
                  <input type="text" maxlength="60" [value]="editName()" [attr.aria-label]="'saved.nameLabel' | translate" (input)="editName.set($any($event.target).value)" />
                  <label class="inline">
                    {{ 'saved.radiusLabel' | translate }}
                    <input type="number" min="20" max="2000" step="10" [value]="editRadius()" (input)="editRadius.set(+$any($event.target).value)" />
                  </label>
                  <button type="submit" [disabled]="busy() || !editName().trim()">{{ 'common.save' | translate }}</button>
                  <button type="button" class="ghost" (click)="editing.set(null)">{{ 'common.cancel' | translate }}</button>
                </form>
              } @else {
                <div class="row">
                  <strong>{{ place.name }}</strong>
                  @if (place.shared) {
                    <span class="tag">{{ 'saved.shared' | translate }}</span>
                  }
                </div>
                <div class="faint">{{ where(place) }}</div>
                <div class="faint">{{ 'saved.radius' | translate: { m: place.radius_m } }}</div>
                @if (canChange(place)) {
                  <div class="row">
                    <button type="button" (click)="startEdit(place)">{{ 'users.edit' | translate }}</button>
                    <button type="button" class="danger" (click)="remove(place)">{{ 'geofence.delete' | translate }}</button>
                  </div>
                }
              }
            </li>
          }
        </ul>
      }
      @if (failed()) {
        <p class="error" role="alert">{{ 'saved.failed' | translate }}</p>
      }
    </div>
  `,
  styles: `
    .list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 0.75rem;
    }
    .row,
    .edit {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      align-items: center;
    }
    .tag {
      border: 1px solid var(--border, #cbd5e1);
      border-radius: 999px;
      padding: 0 0.5rem;
      font-size: 0.8em;
    }
    .inline {
      display: inline-flex;
      gap: 0.3rem;
      align-items: center;
    }
    input[type='number'] {
      width: 5.5rem;
    }
  `,
})
export class SavedPlacesPage {
  protected readonly store = inject(SavedPlacesService);
  private readonly addresses = inject(AddressService);
  private readonly auth = inject(AuthService);
  private readonly lang = inject(Language);
  private readonly confirmBox = inject(Confirm);

  protected readonly editing = signal<number | null>(null);
  protected readonly editName = signal('');
  protected readonly editRadius = signal(150);
  protected readonly busy = signal(false);
  protected readonly failed = signal(false);
  protected readonly readOnly = computed(() => this.auth.isReadOnly());

  constructor() {
    this.store.ensureLoaded();
  }

  protected where(place: SavedPlace): string {
    return this.addresses.streetAddressFor(place.latitude, place.longitude) ?? formatCoords(place.latitude, place.longitude);
  }

  /** Your own places; a shared one only if you are an admin. Never for a read-only account. */
  protected canChange(place: SavedPlace): boolean {
    if (this.readOnly()) return false;
    return place.shared ? this.auth.isAdmin() : true;
  }

  protected startEdit(place: SavedPlace): void {
    this.editing.set(place.id);
    this.editName.set(place.name);
    this.editRadius.set(place.radius_m);
    this.failed.set(false);
  }

  protected saveEdit(event: Event, place: SavedPlace): void {
    event.preventDefault();
    const name = this.editName().trim();
    if (!name || this.busy()) return;
    this.busy.set(true);
    this.failed.set(false);
    this.store
      .update(place.id, {
        name,
        latitude: place.latitude,
        longitude: place.longitude,
        radius_m: Math.min(2000, Math.max(20, Math.round(this.editRadius() || 150))),
        shared: place.shared,
      })
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.editing.set(null);
        },
        error: () => {
          this.busy.set(false);
          this.failed.set(true);
        },
      });
  }

  protected async remove(place: SavedPlace): Promise<void> {
    const yes = await this.confirmBox.ask({
      messageKey: 'saved.deleteConfirm',
      confirmKey: 'geofence.delete',
      danger: true,
      testId: 'saved-delete-confirm',
      params: { name: place.name },
    });
    if (!yes) return;
    this.failed.set(false);
    this.store.remove(place.id).subscribe({ error: () => this.failed.set(true) });
  }
}
