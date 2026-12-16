import { Component, computed, inject, input } from '@angular/core';

import { Clock } from '../../core/clock';
import { formatDurationMin, formatTimestamp, parseTime } from '../../core/format';
import { Language } from '../../core/language.service';

/**
 * Ignition (ACC) on/off: a key symbol and the one word.
 *
 * "Ignition off · 11h 38m" was most of a table row on a phone, and the
 * word the eye wants is the last one. How long it has been that way, and
 * since when, is in the tooltip -- re-evaluated on the shared clock, so it
 * keeps counting without a refresh.
 *
 * Renders nothing when ignition is unknown: a tracker that has never
 * reported it (most classic GT06 units until their first heartbeat, or an
 * HTTP client that does not send it) must not read as "off".
 */
@Component({
  selector: 'app-ignition-badge',
  template: `
    @if ((ignition() ?? null) !== null) {
      <span
        class="badge"
        [class.status-live]="ignition()"
        [class.status-offline]="!ignition()"
        [attr.title]="title()"
        [attr.aria-label]="state()"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="8" cy="15" r="4.2" />
          <path d="M11 12l8.5-8.5M16 7l3 3M13.5 9.5l2 2" />
        </svg>
        {{ label() }}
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
    svg {
      width: 13px;
      height: 13px;
      flex: none;
      fill: none;
      stroke: currentColor;
      stroke-width: 2;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
  `,
})
export class IgnitionBadge {
  readonly ignition = input<boolean | null | undefined>(null);
  readonly changedAt = input<string | null | undefined>(null);
  private readonly clock = inject(Clock);
  private readonly language = inject(Language);

  /** What is on screen: "On" / "Off". */
  protected readonly label = computed(() =>
    this.language.t(this.ignition() ? 'ignition.short.on' : 'ignition.short.off'),
  );

  /** The full phrase, for a screen reader: the symbol alone says nothing. */
  protected readonly state = computed(() =>
    this.language.t(this.ignition() ? 'ignition.on' : 'ignition.off'),
  );

  /** "Ignition off · 11h 38m · Since 3 Oct 2026, 3:10:00 pm" */
  protected readonly title = computed(() => {
    const since = parseTime(this.changedAt());
    if (since === null) {
      return this.state();
    }
    const lasted = formatDurationMin((this.clock.now() - since) / 60_000);
    const when = this.language.t('ignition.since', { time: formatTimestamp(this.changedAt()) });
    return `${this.state()} · ${lasted} · ${when}`;
  });
}
