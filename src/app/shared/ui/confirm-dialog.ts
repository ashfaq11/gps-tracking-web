import { Component, Injectable, inject } from '@angular/core';
import { MatButton } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogActions,
  MatDialogClose,
  MatDialogContent,
  MatDialogTitle,
} from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';

import { Language } from '../../core/language.service';

/** What the confirm box says. Every text is already in the person's language. */
export interface ConfirmData {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  /** Paints the confirm button as a destructive action. */
  danger?: boolean;
  /** Set on the box so a test (or a person's screen reader tool) can find which question this is. */
  testId?: string;
}

/** The yes/no box: `Confirm.ask()` resolves true on the confirm button, false on Cancel, Esc or a click outside. */
@Component({
  selector: 'app-confirm-dialog',
  imports: [MatButton, MatDialogTitle, MatDialogContent, MatDialogActions, MatDialogClose],
  styles: `
    .danger {
      --mat-button-filled-container-color: var(--danger);
      --mat-button-filled-label-text-color: var(--bg-raised);
    }
    p {
      margin: 0;
      white-space: pre-line;
    }
  `,
  template: `
    <div [attr.data-testid]="data.testId ?? null">
      @if (data.title) {
        <h2 mat-dialog-title>{{ data.title }}</h2>
      }
      <mat-dialog-content>
        <p>{{ data.message }}</p>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button
          mat-flat-button
          type="button"
          [class.danger]="data.danger"
          [mat-dialog-close]="true"
          cdkFocusInitial
        >
          {{ data.confirmLabel }}
        </button>
        <button mat-button type="button" [mat-dialog-close]="false">{{ data.cancelLabel }}</button>
      </mat-dialog-actions>
    </div>
  `,
})
export class ConfirmDialog {
  protected readonly data = inject<ConfirmData>(MAT_DIALOG_DATA);
}

/**
 * Asks a yes/no question in a Material dialog, in place of the hand-made inline confirm boxes:
 * `if (await this.confirm.ask({ titleKey: ..., messageKey: ..., confirmKey: ... })) { ... }`.
 * Keys go through the usual translation tables; the cancel button is `common.cancel` unless given.
 */
@Injectable({ providedIn: 'root' })
export class Confirm {
  private readonly dialog = inject(MatDialog);
  private readonly language = inject(Language);

  ask(options: {
    titleKey?: string;
    /** Give a key, or `message` when the text is already built and translated. */
    messageKey?: string;
    message?: string;
    confirmKey: string;
    cancelKey?: string;
    danger?: boolean;
    testId?: string;
    params?: Record<string, string | number>;
  }): Promise<boolean> {
    const t = (key: string) => this.language.t(key, options.params);
    const ref = this.dialog.open<ConfirmDialog, ConfirmData, boolean>(ConfirmDialog, {
      role: 'alertdialog',
      width: 'min(420px, calc(100vw - 32px))',
      data: {
        title: options.titleKey ? t(options.titleKey) : '',
        message: options.message ?? t(options.messageKey ?? ''),
        confirmLabel: t(options.confirmKey),
        cancelLabel: t(options.cancelKey ?? 'common.cancel'),
        danger: options.danger,
        testId: options.testId,
      },
    });
    return firstValueFrom(ref.afterClosed()).then((result) => result === true);
  }
}
