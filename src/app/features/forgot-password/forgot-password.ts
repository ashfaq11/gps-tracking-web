import { MatFormField, MatHint, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { ApiService } from '../../core/api.service';
import { Language } from '../../core/language.service';
import { RecoveryQuestion } from '../../core/models';
import { isStrongPassword } from '../../core/password-rule';
import { messageFor } from '../../core/tracking-store';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';

/**
 * "Forgot password" with no email or SMS: the account's mobile number or username, then the
 * security question's answer and a new password (api/routers/recovery.py). An account with no
 * question, or someone who forgot the answer, asks the admins to reset it instead.
 */
@Component({
  selector: 'app-forgot-password',
  imports: [FormsModule, RouterLink, TranslatePipe, MatFormField, MatLabel, MatHint, MatInput],
  templateUrl: './forgot-password.html',
  styleUrls: ['../login/login.css', '../signup/signup.css', './forgot-password.css'],
})
export class ForgotPassword {
  private readonly api = inject(ApiService);
  private readonly language = inject(Language);

  protected readonly step = signal<'identify' | 'answer' | 'noQuestion' | 'done' | 'asked'>('identify');
  protected readonly identifier = signal('');
  protected readonly username = signal('');
  protected readonly question = signal<RecoveryQuestion | null>(null);
  protected readonly answer = signal('');
  protected readonly password = signal('');
  protected readonly confirmPassword = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly mismatch = computed(
    () => this.confirmPassword().length > 0 && this.password() !== this.confirmPassword(),
  );

  protected start(): void {
    const identifier = this.identifier().trim();
    if (this.busy() || identifier.length < 3) {
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    this.api.recoveryStart(identifier).subscribe({
      next: (found) => {
        this.busy.set(false);
        this.username.set(found.username);
        this.question.set(found.question);
        this.step.set(found.question ? 'answer' : 'noQuestion');
      },
      error: (error: unknown) => {
        this.busy.set(false);
        this.error.set(messageFor(error));
      },
    });
  }

  protected reset(): void {
    if (this.busy() || this.mismatch()) {
      return;
    }
    if (!isStrongPassword(this.password())) {
      this.error.set(this.language.t('signup.password.hint'));
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    this.api.recoveryReset(this.identifier().trim(), this.answer(), this.password()).subscribe({
      next: () => {
        this.busy.set(false);
        this.step.set('done');
      },
      error: (error: unknown) => {
        this.busy.set(false);
        this.error.set(messageFor(error));
      },
    });
  }

  /** No question, or the answer is forgotten: a support ticket for the admins, who reset it. */
  protected askAdmin(): void {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    this.api.recoveryHelp(this.identifier().trim()).subscribe({
      next: () => {
        this.busy.set(false);
        this.step.set('asked');
      },
      error: (error: unknown) => {
        this.busy.set(false);
        this.error.set(messageFor(error));
      },
    });
  }
}
