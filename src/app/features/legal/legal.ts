import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';

import { AuthService } from '../../core/auth.service';

export type LegalKind = 'privacy' | 'terms' | 'refunds';

/**
 * DRAFT legal texts. Not legal advice: have them checked before relying on them.
 * Fill every [bracketed] placeholder, then set this to false to drop the draft banner.
 * When the privacy policy or terms change materially, bump TERMS_VERSION in the API
 * (gps-tracking: api/routers/users.py) so new signups record the version they agreed to.
 */
export const LEGAL_DRAFT = true;

/** The date shown as "Last updated" on all three pages. */
export const LEGAL_UPDATED = '3 December 2026';

/**
 * The privacy policy, terms of service and refund policy: public pages (no sign-in), linked
 * from sign-in, sign-up and Settings, and from the Android app. English only, as is usual for
 * legal text; the app's own language setting does not translate them.
 */
@Component({
  selector: 'app-legal',
  imports: [RouterLink],
  templateUrl: './legal.html',
  styleUrl: './legal.css',
})
export class Legal {
  private readonly route = inject(ActivatedRoute);
  private readonly auth = inject(AuthService);

  protected readonly draft = LEGAL_DRAFT;
  protected readonly updated = LEGAL_UPDATED;
  protected readonly kind = toSignal(
    this.route.data.pipe(map((data) => (data['kind'] as LegalKind) ?? 'privacy')),
    { initialValue: 'privacy' as LegalKind },
  );
  protected readonly signedIn = this.auth.isAuthenticated;
}
