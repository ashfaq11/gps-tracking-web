import { Component, ElementRef, computed, inject, input, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslatePipe } from '../pipes/translate.pipe';

import { DeviceNames } from '../../core/device-names.service';

/**
 * A device's name.
 *
 * Editing lives in Settings, not here -- one place to rename a device rather
 * than a pencil on every screen it happens to appear on. Every other caller
 * therefore just shows the label; only Settings passes `[editable]="true"`.
 */
@Component({
  selector: 'app-device-name',
  imports: [FormsModule, TranslatePipe],
  template: `
    @if (editing()) {
      <span class="edit" role="presentation" (click)="$event.stopPropagation()" (keyup)="$event.stopPropagation()">
        <input
          #field
          [ngModel]="draft()"
          (ngModelChange)="draft.set($event)"
          (keydown.enter)="save()"
          (keydown.escape)="cancel()"
          [attr.aria-label]="'Name for device ' + deviceId()"
          [placeholder]="'deviceName.placeholder' | translate"
          maxlength="64"
        />
        <button type="button" class="primary tiny" (click)="save()">{{ 'common.save' | translate }}</button>
        <button type="button" class="ghost tiny" (click)="cancel()">{{ 'common.cancel' | translate }}</button>
      </span>
    } @else {
      <span class="shown">
        <span class="names">
          <span class="label" [class.unnamed]="!named()">{{ label() }}</span>
          @if (named() && !idShownElsewhere()) {
            <!-- A real name is given, not the id-as-name fallback below it
                 -- only then is there something for a second line to add;
                 for an unnamed device the label above already is the id. -->
            <span class="id-sub">{{ deviceId() }}</span>
          }
        </span>
        @if (editable()) {
          <button
            type="button"
            class="ghost tiny pencil"
            (click)="$event.stopPropagation(); start()"
            [title]="(named() ? 'deviceName.rename' : 'deviceName.name') | translate"
            [attr.aria-label]="(named() ? 'deviceName.rename' : 'deviceName.name') | translate"
          >
            ✎
          </button>
        }
      </span>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
      min-width: 0;
    }

    .shown,
    .edit {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      min-width: 0;
    }

    .names {
      display: flex;
      flex-direction: column;
      min-width: 0;
      line-height: 1.25;
    }

    .label {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    /* A real name is what tells vehicles apart, so it wraps to a second
       line before it is cut: in a phone's table column "Delivery Va…" and
       "Delivery Va…" were two different vans. An id below stays on one. */
    .label:not(.unnamed) {
      white-space: normal;
      overflow-wrap: anywhere;
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
    }

    /* An unnamed device falls back to its IMEI, which is a serial number --
       show it in the mono face so it does not read as a name. */
    .label.unnamed {
      font-family: var(--font-mono);
      font-size: 0.8125rem;
      color: var(--text-muted);
    }

    /* The real id, once a name means it is no longer the label above --
       DeviceNames.hasName's own doc comment calls this out as the point:
       "the id can be shown as secondary". */
    .id-sub {
      font-family: var(--font-mono);
      font-size: 0.75rem;
      color: var(--text-faint);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .tiny {
      padding: 2px 6px;
      font-size: 0.75rem;
    }

    /* The pencil stays out of the way until the row is worth acting on. */
    .pencil {
      opacity: 0;
      transition: opacity 0.12s ease;
    }

    :host(:hover) .pencil,
    .pencil:focus-visible {
      opacity: 1;
    }

    input {
      padding: 3px 7px;
      font-size: 0.8125rem;
      width: 160px;
    }
  `,
})
export class DeviceName {
  readonly deviceId = input.required<string>();
  /** Only Settings sets this; every other screen is display-only. */
  readonly editable = input(false);
  /**
   * Set where a caller already shows the raw id right next to this
   * component (devices.html's separate ID column, device-detail.html's
   * id-line under the heading) -- an unnamed device would otherwise show
   * that identical id twice, once as this component's own id-as-name
   * fallback and once in the caller's own id text right beside it. With
   * this set, an unnamed device shows nothing here instead, since the
   * id is already visible -- and a named one leaves out its own id line
   * under the name, for the same reason.
   */
  readonly idShownElsewhere = input(false);

  private readonly names = inject(DeviceNames);
  private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');

  protected readonly editing = signal(false);
  protected readonly draft = signal('');

  protected readonly label = computed(() =>
    !this.named() && this.idShownElsewhere() ? '' : this.names.labelFor(this.deviceId()),
  );
  protected readonly named = computed(() => this.names.hasName(this.deviceId()));

  protected start(): void {
    this.draft.set(this.names.nameFor(this.deviceId()) ?? '');
    this.editing.set(true);
    // The input does not exist until this render lands.
    setTimeout(() => this.field()?.nativeElement.select());
  }

  protected save(): void {
    this.names.set(this.deviceId(), this.draft());
    this.editing.set(false);
  }

  protected cancel(): void {
    this.editing.set(false);
  }
}
