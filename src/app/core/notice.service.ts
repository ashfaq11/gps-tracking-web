import { Injectable, inject } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';

import { Language } from './language.service';

/**
 * One short message at the bottom of the screen after an action: "Saved", or what went wrong.
 * Pages call `notice.saved()` after a save and `notice.failed(message)` when one fails, so every
 * save says how it went the same way instead of each page inventing its own line.
 */
@Injectable({ providedIn: 'root' })
export class Notice {
  private readonly snackBar = inject(MatSnackBar);
  private readonly language = inject(Language);

  /** A green-ish confirmation; `key` picks other wording than plain "Saved". */
  saved(key = 'common.saved', params?: Record<string, string | number>): void {
    this.show(this.language.t(key, params), 'notice-ok', 3000);
  }

  /** A failure that stays a little longer, with the reason already in the person's language. */
  failed(message: string): void {
    this.show(this.language.t('common.saveFailed', { message }), 'notice-error', 6000);
  }

  private show(text: string, panelClass: string, duration: number): void {
    this.snackBar.open(text, this.language.t('common.dismiss'), {
      duration,
      panelClass: ['app-notice', panelClass],
      horizontalPosition: 'center',
      verticalPosition: 'bottom',
      politeness: panelClass === 'notice-error' ? 'assertive' : 'polite',
    });
  }
}
