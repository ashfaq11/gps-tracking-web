import { Pipe, PipeTransform, inject } from '@angular/core';

import { Language } from '../../core/language.service';

/**
 * `{{ 'nav.dashboard' | translate }}`, or with placeholders:
 * `{{ 'users.devices.assigned' | translate: { count: 3 } }}`.
 *
 * Impure, like relative-time.pipe.ts: the answer changes when the language
 * signal changes, not when the key does, so a pure pipe would never
 * re-render an already-open screen after a language switch.
 */
@Pipe({ name: 'translate', pure: false })
export class TranslatePipe implements PipeTransform {
  private readonly language = inject(Language);

  transform(key: string, params?: Record<string, string | number>): string {
    return this.language.t(key, params);
  }
}
