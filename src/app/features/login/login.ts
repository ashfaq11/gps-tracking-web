import { MatIconButton } from '@angular/material/button';
import { MatError, MatFormField, MatLabel, MatSuffix } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { Component, ElementRef, afterNextRender, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { AuthService } from '../../core/auth.service';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { QUICK_LOGIN } from './quick-login-creds';
import { FormFocus } from '../../shared/ui/form-focus';

@Component({
  selector: 'app-login',
  imports: [FormFocus, FormsModule, RouterLink, TranslatePipe, MatError, MatFormField, MatLabel, MatInput, MatIconButton, MatSuffix],
  templateUrl: './login.html',
  styleUrl: './login.css',
})
export class Login {
  /** The first field takes the cursor once the page is up (the `autofocus` attribute is avoided: it fires out of turn). */
  private readonly usernameField = viewChild<ElementRef<HTMLInputElement>>('usernameField');
  private readonly focusFirstField = afterNextRender(() => this.usernameField()?.nativeElement.focus());
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly username = signal('');
  protected readonly password = signal('');
  /** The eye on the password field: show what was typed. */
  protected readonly showPassword = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly submitting = signal(false);
  protected readonly trackingCode = signal('');

  /** Null in a production build -- see quick-login-creds.ts for why this is
   * a swapped-out file rather than a runtime flag. */
  protected readonly quickLoginCreds = QUICK_LOGIN;

  protected quickLogin(role: 'admin' | 'user'): void {
    const creds = this.quickLoginCreds?.[role];
    if (!creds) {
      return;
    }
    this.username.set(creds.username);
    this.password.set(creds.password);
    this.submit();
  }

  /** Opens the public tracker for a shared code -- no account needed. */
  protected trackByCode(): void {
    const code = this.trackingCode().trim();
    if (code) {
      void this.router.navigate(['/track', code]);
    }
  }

  protected submit(): void {
    if (this.submitting()) {
      return;
    }
    this.submitting.set(true);
    this.error.set(null);

    this.auth.signIn(this.username(), this.password()).subscribe((failure) => {
      this.submitting.set(false);
      if (failure) {
        this.error.set(failure);
        // Clear only the password: making someone retype their username
        // after a typo in the other field is pure friction.
        this.password.set('');
        return;
      }
      const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
      void this.router.navigateByUrl(returnUrl ?? '/dashboard');
    });
  }
}
