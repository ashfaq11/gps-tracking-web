import { Component, OnInit, inject, input, signal } from '@angular/core';

import { AntiTheftStore } from '../../core/anti-theft-store';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { IgnitionHealthStatus } from '../../core/models';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';

/**
 * The anti-theft switch of one vehicle. Hidden when the backend does not have the feature.
 *
 * Turning it ON asks first when the tracker's ignition wire does not look connected (never reported,
 * always off although the vehicle drives, or on for days): anti-theft would then raise a false alarm on
 * every drive, or never alert. Turning it OFF always asks. The note under the switch says the same while
 * the problem lasts; nothing is blocked.
 */
@Component({
  selector: 'app-anti-theft',
  imports: [TranslatePipe],
  styles: `
    .warn {
      color: var(--warning, #b45309);
      margin: 6px 0 0;
    }
    .confirm-box {
      margin-top: 8px;
      padding: 10px 12px;
      border: 1px solid var(--border-strong);
      border-radius: 10px;
      background: var(--bg-raised);
    }
    .confirm-box p {
      margin: 0 0 8px;
    }
    .confirm-box .row {
      display: flex;
      gap: 8px;
    }
  `,
  template: `
    @if (store.available()) {
      <section class="card">
        <div class="card-head">
          <h2>{{ 'antitheft.title' | translate }}</h2>
          <label class="switch">
            <input
              type="checkbox"
              role="switch"
              [checked]="store.isArmed(deviceId())"
              [disabled]="busy() || auth.isReadOnly()"
              (change)="onChange($event)"
            />
            <span>{{ (store.isArmed(deviceId()) ? 'antitheft.on' : 'antitheft.off') | translate }}</span>
          </label>
        </div>
        <p class="faint">{{ 'antitheft.hint' | translate }}</p>
        @if (health() !== 'ok') {
          <p class="warn" data-testid="ignition-note">{{ ('antitheft.warn.' + health()) | translate }}</p>
        }
        @if (pending(); as p) {
          <div class="confirm-box" role="alertdialog" aria-live="assertive" data-testid="antitheft-confirm">
            @if (p.enable) {
              <strong>{{ 'antitheft.warn.title' | translate }}</strong>
              <p>{{ ('antitheft.warn.' + health()) | translate }}</p>
            } @else {
              <p>{{ 'antitheft.confirmOff' | translate }}</p>
            }
            <div class="row">
              <button type="button" (click)="confirm()">
                {{ (p.enable ? 'antitheft.enableAnyway' : 'antitheft.turnOff') | translate }}
              </button>
              <button type="button" (click)="cancel()">{{ 'common.cancel' | translate }}</button>
            </div>
          </div>
        }
        @if (failed()) {
          <p class="alert" role="alert">{{ 'antitheft.failed' | translate }}</p>
        }
      </section>
    }
  `,
})
export class AntiTheftCard implements OnInit {
  protected readonly store = inject(AntiTheftStore);
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  readonly deviceId = input.required<string>();
  protected readonly busy = signal(false);
  protected readonly failed = signal(false);
  /** Whether the ignition wire looks connected; anything but "ok" warns. An older server counts as ok. */
  protected readonly health = signal<IgnitionHealthStatus>('ok');
  /** The change waiting for a yes: turning on despite a warning, or turning off. */
  protected readonly pending = signal<{ enable: boolean } | null>(null);

  constructor() {
    this.store.ensureLoaded();
  }

  ngOnInit(): void {
    this.api.ignitionHealth(this.deviceId()).subscribe({
      next: (r) => this.health.set(r.status),
      error: () => this.health.set('ok'),
    });
  }

  protected onChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const enabled = input.checked;
    if (!enabled || this.health() !== 'ok') {
      // Not yet: put the switch back, ask, and apply only on a yes.
      input.checked = !enabled;
      this.pending.set({ enable: enabled });
      return;
    }
    this.apply(true);
  }

  protected confirm(): void {
    const p = this.pending();
    this.pending.set(null);
    if (p) this.apply(p.enable);
  }

  protected cancel(): void {
    this.pending.set(null);
  }

  private apply(enabled: boolean): void {
    this.busy.set(true);
    this.failed.set(false);
    this.store.set(this.deviceId(), enabled, (ok) => {
      this.busy.set(false);
      this.failed.set(!ok);
    });
  }
}
