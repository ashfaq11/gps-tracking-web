import { Component, computed, inject, input } from '@angular/core';

import { Language } from '../../core/language.service';
import { batteryBars, batteryVoltsState, signalIsFresh } from '../../core/format';
import { Device } from '../../core/models';

const GREEN = 'var(--live)';
const AMBER = 'var(--idle)';
const RED = 'var(--danger)';
const DIM = 'var(--text-faint)';

/**
 * The tracker's mobile signal (four bars) and battery (six steps) from its last
 * heartbeat, as two small icons for a vehicle list; the words are in the tooltip.
 * Nothing at all for a tracker that does not send them.
 */
@Component({
  selector: 'app-tracker-signal',
  template: `
    @if (gsm() !== null || battery() !== null) {
      <span class="sig" [attr.title]="title()">
        @if (gsm() !== null) {
          <svg width="16" height="12" viewBox="0 0 16 12" aria-hidden="true">
            @for (i of bars; track i) {
              <rect [attr.x]="i * 4" [attr.y]="12 - (i + 1) * 3" width="3" [attr.height]="(i + 1) * 3" rx="0.8" [attr.fill]="i < (gsm() ?? 0) ? gsmColor() : dim" />
            }
          </svg>
        }
        @if (battery() !== null) {
          <svg width="21" height="12" viewBox="0 0 21 12" aria-hidden="true">
            <rect x="0.5" y="1.5" width="17" height="9" rx="2" fill="none" stroke="currentColor" opacity="0.55" />
            <rect x="19" y="4" width="2" height="4" rx="0.6" fill="currentColor" opacity="0.55" />
            <rect x="2" y="3" [attr.width]="(13 * (battery() ?? 0)) / 6" height="6" rx="1" [attr.fill]="batteryColor()" />
          </svg>
        }
      </span>
    }
  `,
  styles: `
    .sig {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      margin-left: 8px;
      vertical-align: middle;
    }
  `,
})
export class TrackerSignal {
  readonly device = input.required<Device>();
  private readonly language = inject(Language);
  protected readonly bars = [0, 1, 2, 3];
  protected readonly dim = DIM;

  // Only a recent reading: an offline vehicle's last one is old news, not its network now.
  protected readonly gsm = computed(() => (signalIsFresh(this.device()) ? (this.device().gsm_level ?? null) : null));
  protected readonly battery = computed(() => (signalIsFresh(this.device()) ? batteryBars(this.device()) : null));
  protected readonly gsmColor = computed(() => ((this.gsm() ?? 0) >= 3 ? GREEN : (this.gsm() ?? 0) === 2 ? AMBER : RED));
  protected readonly batteryColor = computed(() => ((this.battery() ?? 0) >= 4 ? GREEN : (this.battery() ?? 0) === 3 ? AMBER : RED));

  protected readonly title = computed(() => {
    const parts: string[] = [];
    const gsm = this.gsm();
    const battery = this.battery();
    if (gsm !== null) {
      parts.push(`${this.language.t('signal.gsm')}: ${this.language.t(`signal.gsm.${gsm}`)}`);
    }
    const volts = this.device().power_volts;
    if (battery !== null && volts != null) {
      parts.push(
        `${this.language.t('signal.battery')}: ${this.language.t(`signal.volts.${batteryVoltsState(volts)}`, { volts: volts.toFixed(1) })}`,
      );
    } else if (battery !== null) {
      parts.push(`${this.language.t('signal.battery')}: ${this.language.t(`signal.battery.${battery}`)}`);
    }
    return parts.join(' · ');
  });
}
