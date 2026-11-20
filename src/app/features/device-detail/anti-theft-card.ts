import { Component, inject, input, signal } from '@angular/core';

import { AntiTheftStore } from '../../core/anti-theft-store';
import { AuthService } from '../../core/auth.service';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';

/** The anti-theft switch of one vehicle. Hidden when the backend does not have the feature. */
@Component({
  selector: 'app-anti-theft',
  imports: [TranslatePipe],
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
              (change)="toggle($any($event.target).checked)"
            />
            <span>{{ (store.isArmed(deviceId()) ? 'antitheft.on' : 'antitheft.off') | translate }}</span>
          </label>
        </div>
        <p class="faint">{{ 'antitheft.hint' | translate }}</p>
        @if (failed()) {
          <p class="alert" role="alert">{{ 'antitheft.failed' | translate }}</p>
        }
      </section>
    }
  `,
})
export class AntiTheftCard {
  protected readonly store = inject(AntiTheftStore);
  protected readonly auth = inject(AuthService);
  readonly deviceId = input.required<string>();
  protected readonly busy = signal(false);
  protected readonly failed = signal(false);

  constructor() {
    this.store.ensureLoaded();
  }

  protected toggle(enabled: boolean): void {
    this.busy.set(true);
    this.failed.set(false);
    this.store.set(this.deviceId(), enabled, (ok) => {
      this.busy.set(false);
      this.failed.set(!ok);
    });
  }
}
