import { Pipe, PipeTransform, inject } from '@angular/core';

import { Clock } from '../../core/clock';
import { relativeTime } from '../../core/format';

/**
 * "4 min ago", recomputed as the shared clock ticks.
 *
 * Impure, because the answer changes with time and not with its input. The
 * cost is bounded: it only re-runs when a signal the template already reads
 * changes, and the app never renders more than a page of rows.
 */
@Pipe({ name: 'relativeTime', pure: false })
export class RelativeTimePipe implements PipeTransform {
  private readonly clock = inject(Clock);

  transform(value: string | null | undefined): string {
    return relativeTime(value, this.clock.now());
  }
}
