import { Component, computed, inject, input } from '@angular/core';

import { Clock } from '../../core/clock';
import { formatDurationMin, formatTimestamp, parseTime } from '../../core/format';
import { Language } from '../../core/language.service';

/**
 * Ignition (ACC) on/off, with how long it has been that way.
 *
 * Renders nothing when ignition is unknown: a tracker that has never
 * reported it (most classic GT06 units until their first heartbeat, or an
 * HTTP client that does not send it) must not read as "off". The duration
 * re-evaluates on the shared clock, so "Ignition off · 12m" keeps counting
 * without a refresh.
 */
@Component({
  selector: 'app-ignition-badge',
  template: `
    @if (ignition() != null) {
      <span
        class="badge"
        [class.status-live]="ignition()"
        [class.status-offline]="!ignition()"
        [attr.title]="title()"
      >
        <span class="dot"></span>{{ label() }}
      </span>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
    }
    :host:empty {
      display: none;
    }
  `,
})
export class IgnitionBadge {
  readonly ignition = input<boolean | null | undefined>(null);
  readonly changedAt = input<string | null | undefined>(null);
  private readonly clock = inject(Clock);
  private readonly language = inject(Language);

  protected readonly label = computed(() => {
    const state = this.language.t(this.ignition() ? 'ignition.on' : 'ignition.off');
    const since = parseTime(this.changedAt());
    return since === null
      ? state
      : `${state} · ${formatDurationMin((this.clock.now() - since) / 60_000)}`;
  });

  protected readonly title = computed(() =>
    this.changedAt()
      ? this.language.t('ignition.since', { time: formatTimestamp(this.changedAt()) })
      : null,
  );
}
