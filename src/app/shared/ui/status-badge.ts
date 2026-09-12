import { Component, computed, inject, input } from '@angular/core';

import { Clock } from '../../core/clock';
import { statusOf } from '../../core/format';
import { Language } from '../../core/language.service';

/** DeviceStatus -> i18n key, so this one component localizes every status
 * badge in the app (device lists, device-detail, the map) without each
 * screen having to know the mapping itself. */
export const STATUS_KEYS = {
  live: 'status.live',
  idle: 'status.idle',
  stale: 'status.stale',
  offline: 'status.offline',
} as const;

/**
 * How recently a device reported. Re-evaluates on the shared clock, so a
 * device sitting on screen visibly ages from Live to Idle without a refresh.
 */
@Component({
  selector: 'app-status-badge',
  template: `
    <span class="badge status-{{ status() }}" [class.pulse]="status() === 'live'">
      <span class="dot"></span>{{ label() }}
    </span>
  `,
  styles: `
    :host {
      display: inline-flex;
    }
  `,
})
export class StatusBadge {
  readonly lastSeen = input<string | null>(null);
  private readonly clock = inject(Clock);
  private readonly language = inject(Language);

  protected readonly status = computed(() => statusOf(this.lastSeen(), this.clock.now()));
  protected readonly label = computed(() => this.language.t(STATUS_KEYS[this.status()]));
}
