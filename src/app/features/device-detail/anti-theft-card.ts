import { Component, OnInit, inject, input, signal } from '@angular/core';

import { AntiTheftStore } from '../../core/anti-theft-store';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { IgnitionHealthStatus } from '../../core/models';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { Confirm } from '../../shared/ui/confirm-dialog';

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
    /* Inset like the card's title; no .card-body wrapper here. */
    .card > p {
      margin: 0;
      padding: 12px var(--card-inset) 0;
    }
    .card > p:last-child {
      padding-bottom: 14px;
    }
    .warn {
      color: var(--warning, #b45309);
    }
  `,
  template: `
    @if (store.available()) {
      <section class="card" [class.folded]="!open() && health() === 'ok' && !failed()">
        <div class="card-head">
          <h2>
            <button type="button" class="fold" [attr.aria-expanded]="open()" (click)="open.set(!open())">
              {{ 'antitheft.title' | translate }}
            </button>
          </h2>
          <label class="switch">
            <input
              type="checkbox"
              role="switch"
              [checked]="store.isArmed(deviceId())"
              [disabled]="busy() || auth.isReadOnly()"
              (change)="onChange($event)"
            />
            <span>{{
              (store.isArmed(deviceId()) ? 'antitheft.on' : 'antitheft.off') | translate
            }}</span>
          </label>
        </div>
        <!-- Closed by default; the switch stays in the head, and a warning
             or a failed change shows whether it is open or not. -->
        <p class="faint" [hidden]="!open()">{{ 'antitheft.hint' | translate }}</p>
        @if (health() !== 'ok') {
          <p class="warn" data-testid="ignition-note">
            {{ 'antitheft.warn.' + health() | translate }}
          </p>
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
  protected readonly open = signal(false);
  protected readonly failed = signal(false);
  /** Whether the ignition wire looks connected; anything but "ok" warns. An older server counts as ok. */
  protected readonly health = signal<IgnitionHealthStatus>('ok');
  /** The change waiting for a yes: turning on despite a warning, or turning off. */
  private readonly confirmBox = inject(Confirm);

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
      void this.ask(enabled);
      return;
    }
    this.apply(true);
  }

  private async ask(enable: boolean): Promise<void> {
    const yes = await this.confirmBox.ask(
      enable
        ? {
            titleKey: 'antitheft.warn.title',
            messageKey: 'antitheft.warn.' + this.health(),
            confirmKey: 'antitheft.enableAnyway',
            testId: 'antitheft-confirm',
          }
        : {
            messageKey: 'antitheft.confirmOff',
            confirmKey: 'antitheft.turnOff',
            testId: 'antitheft-confirm',
          },
    );
    if (yes) {
      this.apply(enable);
    }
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
