import { Component, computed, inject, input } from '@angular/core';

import { IgnitionHealthStore } from '../../core/ignition-health-store';
import { Language } from '../../core/language.service';

/**
 * A small amber "Ignition?" chip for a vehicle whose tracker's ignition wire looks wrong, with the reason as
 * its tooltip. Nothing at all when the ignition looks fine, or when the list could not be loaded.
 */
@Component({
  selector: 'app-ignition-chip',
  template: `
    @if (hint(); as text) {
      <span class="chip" [title]="text" role="note">&#9888; {{ chipText() }}</span>
    }
  `,
  styles: `
    .chip {
      display: inline-block;
      padding: 1px 8px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
      color: var(--idle);
      background: color-mix(in srgb, var(--idle) 14%, transparent);
      cursor: help;
    }
  `,
})
export class IgnitionChip {
  private readonly store = inject(IgnitionHealthStore);
  private readonly lang = inject(Language);

  readonly deviceId = input.required<string>();

  constructor() {
    this.store.ensureLoaded();
  }

  protected readonly chipText = computed(() => this.lang.t('ignition.chip'));

  protected readonly hint = computed(() => {
    const status = this.store.problemFor(this.deviceId());
    return status ? this.lang.t(`ignition.hint.${status}`) : null;
  });
}
