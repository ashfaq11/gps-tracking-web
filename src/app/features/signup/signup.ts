import { MatFormField, MatLabel, MatHint } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatOption, MatSelect } from '@angular/material/select';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';

import { AuthService } from '../../core/auth.service';
import { digitsOnly } from '../../core/format';
import { Language } from '../../core/language.service';
import { RECOVERY_QUESTIONS, RecoveryQuestion } from '../../core/models';
import { isStrongPassword } from '../../core/password-rule';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';

/**
 * Self-service onboarding: one form creates the account, claims the tracker
 * by IMEI and signs the person in. The IMEI is optional: someone with no
 * tracker yet signs up without one and lands on the page to order one.
 *
 * There is no activation code -- see api/routers/users.py's signup for why
 * that is safe (the device must already be reporting, and first claim
 * wins) -- so the only thing this screen validates client-side is shape;
 * every real rule (device unclaimed, username/email free) is the API's
 * answer, surfaced verbatim through AuthService.signUp.
 */
@Component({
  selector: 'app-signup',
  imports: [FormsModule, RouterLink, TranslatePipe, MatFormField, MatLabel, MatHint, MatInput, MatSelect, MatOption],
  templateUrl: './signup.html',
  styleUrls: ['../login/login.css', './signup.css'],
})
export class Signup {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly language = inject(Language);

  /** IMEI is numeric only -- bound directly in the template. */
  protected readonly digitsOnly = digitsOnly;

  protected readonly username = signal('');
  protected readonly password = signal('');
  protected readonly confirmPassword = signal('');
  protected readonly fullName = signal('');
  protected readonly email = signal('');
  protected readonly mobile = signal('');
  protected readonly deviceId = signal('');
  protected readonly acceptedTerms = signal(false);
  /** Security question for "Forgot password" (there is no email or SMS reset). */
  protected readonly questions = RECOVERY_QUESTIONS;
  protected readonly recoveryQuestion = signal<RecoveryQuestion | null>(null);
  protected readonly recoveryAnswer = signal('');
  protected readonly error = signal<string | null>(null);
  protected readonly submitting = signal(false);

  protected submit(): void {
    if (this.submitting()) {
      return;
    }
    // Caught here, not left to the API: a typo in the confirmation field is
    // the one mistake this form can actually see and the backend cannot --
    // it never receives the second copy.
    if (!this.acceptedTerms()) {
      this.error.set(this.language.t('signup.terms.required'));
      return;
    }
    if (!this.recoveryQuestion() || this.recoveryAnswer().trim().length < 2) {
      this.error.set(this.language.t('signup.recovery.required'));
      return;
    }
    if (this.password() !== this.confirmPassword()) {
      this.error.set(this.language.t('signup.passwordMismatch'));
      return;
    }
    // The API refuses a weak password anyway; saying so here is clearer.
    if (!isStrongPassword(this.password())) {
      this.error.set(this.language.t('signup.password.hint'));
      return;
    }
    this.submitting.set(true);
    this.error.set(null);

    this.auth
      .signUp({
        username: this.username().trim(),
        password: this.password(),
        full_name: this.fullName().trim() || null,
        email: this.email().trim() || null,
        mobile: this.mobile().trim() || null,
        device_id: this.deviceId().trim() || null,
        accepted_terms: true,
        recovery_question: this.recoveryQuestion(),
        recovery_answer: this.recoveryAnswer().trim(),
      })
      .subscribe((failure) => {
        this.submitting.set(false);
        if (failure) {
          this.error.set(failure);
          return;
        }
        // No tracker yet: straight to ordering one.
        void this.router.navigateByUrl(this.deviceId().trim() ? '/dashboard' : '/order');
      });
  }
}
