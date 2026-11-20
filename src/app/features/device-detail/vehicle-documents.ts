import { Component, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { ApiService } from '../../core/api.service';
import { DocumentKind, VehicleDocument } from '../../core/models';
import { messageFor } from '../../core/tracking-store';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';

export const DOCUMENT_KINDS: DocumentKind[] = ['insurance', 'puc', 'rc', 'fitness', 'permit', 'service', 'other'];

/** red once past, amber within a week, green otherwise */
export function documentTone(daysLeft: number): 'late' | 'soon' | 'ok' {
  return daysLeft < 0 ? 'late' : daysLeft <= 7 ? 'soon' : 'ok';
}

/**
 * Insurance, PUC, RC, fitness, permit and next-service dates of one vehicle. The backend pushes a
 * reminder a week and a day ahead; this is where the dates are kept. An older backend answers 404
 * for the list -- the card then hides itself.
 */
@Component({
  selector: 'app-vehicle-documents',
  imports: [FormsModule, TranslatePipe],
  template: `
    @if (available()) {
      <section class="card docs-card">
        <div class="card-head">
          <h2>{{ 'doc.title' | translate }}</h2>
          @if (!editing()) {
            <button type="button" (click)="startAdd()">{{ 'doc.add' | translate }}</button>
          }
        </div>
        @if (error(); as message) {
          <p class="alert" role="alert">{{ message }}</p>
        }
        @if (editing()) {
          <form class="docs-form" (ngSubmit)="save()">
            <label>{{ 'doc.kind' | translate }}
              <select name="kind" [ngModel]="kind()" (ngModelChange)="kind.set($event)">
                @for (k of kinds; track k) {
                  <option [value]="k">{{ 'doc.kind.' + k | translate }}</option>
                }
              </select>
            </label>
            <label>{{ 'doc.date' | translate }}
              <input type="date" name="date" required [ngModel]="date()" (ngModelChange)="date.set($event)" />
            </label>
            <label>{{ 'doc.note' | translate }}
              <input type="text" name="note" maxlength="200" [ngModel]="note()" (ngModelChange)="note.set($event)" />
            </label>
            @if (kind() === 'service') {
              <label>{{ 'doc.repeat' | translate }}
                <input type="number" name="repeat" min="1" max="3650" [ngModel]="repeat()" (ngModelChange)="repeat.set($event)" />
              </label>
            }
            <div class="row">
              <button type="submit" [disabled]="saving() || !date()">{{ 'common.save' | translate }}</button>
              <button type="button" class="ghost" (click)="editing.set(false)">{{ 'common.cancel' | translate }}</button>
            </div>
          </form>
        }
        @if (!rows().length && !editing()) {
          <p class="faint">{{ 'doc.empty' | translate }}</p>
        }
        <ul class="docs-list">
          @for (d of rows(); track d.kind) {
            <li [class]="'tone-' + tone(d.days_left)">
              <div class="what">
                <strong>{{ 'doc.kind.' + d.kind | translate }}</strong>
                <span class="faint">{{ d.expires_on }}@if (d.note) { · {{ d.note }} }</span>
              </div>
              <span class="when">
                @if (d.days_left < 0) {
                  {{ 'doc.overdue' | translate: { days: -d.days_left } }}
                } @else if (d.days_left === 0) {
                  {{ 'doc.today' | translate }}
                } @else {
                  {{ 'doc.left' | translate: { days: d.days_left } }}
                }
              </span>
              <span class="row">
                @if (d.repeat_days) {
                  <button type="button" class="ghost" (click)="done(d)">{{ 'doc.done' | translate }}</button>
                }
                <button type="button" class="ghost" (click)="startEdit(d)">{{ 'doc.edit' | translate }}</button>
                <button type="button" class="ghost" (click)="remove(d)">{{ 'doc.delete' | translate }}</button>
              </span>
            </li>
          }
        </ul>
      </section>
    }
  `,
  styles: `
    .docs-card { margin-top: 16px; padding-bottom: 16px; }
    .docs-card > :not(.card-head) { margin-left: 16px; margin-right: 16px; }
    .docs-form { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; margin-bottom: 14px; align-items: end; }
    .docs-form label { display: grid; gap: 4px; font-size: 0.75rem; color: var(--text-muted); }
    .docs-list { list-style: none; padding: 0; margin: 0; display: grid; gap: 8px; }
    .docs-list li { display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: center; justify-content: space-between; padding: 10px 12px; border-radius: 10px; border-left: 4px solid var(--border); background: var(--surface-2, transparent); }
    .what { display: grid; min-width: 140px; }
    .when { font-weight: 600; }
    .tone-late { border-left-color: #dc2626; } .tone-late .when { color: #dc2626; }
    .tone-soon { border-left-color: #d97706; } .tone-soon .when { color: #d97706; }
    .tone-ok { border-left-color: #16a34a; } .tone-ok .when { color: #16a34a; }
  `,
})
export class VehicleDocuments {
  readonly deviceId = input.required<string>();

  private readonly api = inject(ApiService);
  protected readonly kinds = DOCUMENT_KINDS;
  protected readonly tone = documentTone;
  protected readonly rows = signal<VehicleDocument[]>([]);
  protected readonly available = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly editing = signal(false);
  protected readonly saving = signal(false);
  protected readonly kind = signal<DocumentKind>('insurance');
  protected readonly date = signal('');
  protected readonly note = signal('');
  protected readonly repeat = signal<number | null>(null);

  constructor() {
    effect(() => {
      const id = this.deviceId();
      if (id) {
        this.load(id);
      }
    });
  }

  private load(id: string): void {
    this.api.vehicleDocuments(id).subscribe({
      next: (rows) => {
        this.available.set(true);
        this.rows.set(rows);
      },
      // An older backend has no such route: hide the card rather than show an error.
      error: () => this.available.set(false),
    });
  }

  protected startAdd(): void {
    this.kind.set('insurance');
    this.date.set('');
    this.note.set('');
    this.repeat.set(null);
    this.error.set(null);
    this.editing.set(true);
  }

  protected startEdit(d: VehicleDocument): void {
    this.kind.set(d.kind);
    this.date.set(d.expires_on);
    this.note.set(d.note ?? '');
    this.repeat.set(d.repeat_days);
    this.error.set(null);
    this.editing.set(true);
  }

  protected save(): void {
    if (this.saving() || !this.date()) {
      return;
    }
    this.saving.set(true);
    const repeat = this.kind() === 'service' && this.repeat() ? Number(this.repeat()) : null;
    this.api
      .setVehicleDocument(this.deviceId(), this.kind(), {
        expires_on: this.date(),
        note: this.note().trim() || null,
        repeat_days: repeat,
      })
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.editing.set(false);
          this.load(this.deviceId());
        },
        error: (e: unknown) => {
          this.saving.set(false);
          this.error.set(messageFor(e));
        },
      });
  }

  protected done(d: VehicleDocument): void {
    this.api.vehicleServiceDone(this.deviceId(), d.kind).subscribe({
      next: () => this.load(this.deviceId()),
      error: (e: unknown) => this.error.set(messageFor(e)),
    });
  }

  protected remove(d: VehicleDocument): void {
    this.api.deleteVehicleDocument(this.deviceId(), d.kind).subscribe({
      next: () => this.load(this.deviceId()),
      error: (e: unknown) => this.error.set(messageFor(e)),
    });
  }
}
