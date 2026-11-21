import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';

import { environment } from '../../environments/environment';
import { AuthService } from './auth.service';
import { Language } from './language.service';
import { ApiError } from './models';

/**
 * A failed call that reaches a component should carry one readable sentence,
 * not an HttpErrorResponse the template has to unpack. The API's own error
 * body (api/errors.py) is `{ detail, request_id }`, so prefer `detail` when
 * it is there and fall back to the transport-level reason when it is not.
 */
export class ApiFailure extends Error {
  constructor(
    override readonly message: string,
    readonly status: number,
    readonly requestId?: string,
  ) {
    super(message);
    this.name = 'ApiFailure';
  }

  /** 0 means the request never reached the server -- API down, or CORS. */
  get isOffline(): boolean {
    return this.status === 0;
  }

  get isNotFound(): boolean {
    return this.status === 404;
  }

  /**
   * The server has no such endpoint -- it predates it. Usually a 404, but a
   * new literal route (GET /geofences/report) on an older server falls
   * through to a parameterised one (GET /geofences/{geofence_id}) and fails
   * path validation with a 422 instead. Only meaningful for requests that
   * carry no path parameters of their own.
   */
  get isMissingEndpoint(): boolean {
    // 405: the path exists on the older server, but not for this method
    // (GET /devices/{id}/relay where only POST was there yet).
    return (
      this.isNotFound ||
      this.status === 405 ||
      (this.status === 422 && this.message.startsWith('path.'))
    );
  }
}

function describe(error: HttpErrorResponse): string {
  if (error.status === 0) {
    return 'Cannot reach the API. Is the FastAPI service running?';
  }

  const body = error.error as Partial<ApiError> | string | null;
  if (typeof body === 'string' && body.trim()) {
    return body;
  }

  const detail = typeof body === 'object' && body ? body.detail : undefined;
  if (typeof detail === 'string' && detail.trim()) {
    return detail;
  }
  // A 422 detail is a list of per-field problems, reshaped by the API's
  // validation handler into { field, error, type }.
  if (Array.isArray(detail) && detail.length) {
    return detail
      .map((item) => {
        const problem = item as { field?: string; error?: string };
        return problem.field
          ? `${problem.field}: ${problem.error ?? 'invalid'}`
          : (problem.error ?? 'invalid');
      })
      .join('; ');
  }

  return error.statusText || `Request failed with status ${error.status}`;
}

const API_ROOT = `${environment.apiBaseUrl}/api/v1`;

/**
 * A 401 from anywhere except sign-in itself means the token this app is
 * holding no longer works -- expired, or the account was deactivated. Left
 * alone, every poller on screen would fail silently forever and the user
 * would look "signed in" against a wall of red banners with no way out. This
 * clears the stale session and sends them back to sign in explicitly.
 *
 * Three endpoints are excluded, all for the same reason -- `AuthService`
 * already has this case covered without a forced navigation:
 *  - `/auth/login`: a wrong-password 401 carries no session to invalidate.
 *  - `/auth/logout`: already on its way out; nothing to redirect from.
 *  - `/auth/me`: only `verify()` calls this, at app startup. It already
 *    clears the session on failure, and app.config.ts sends the user to
 *    `/login` once the first screen has opened -- navigating here too would
 *    race the router's initial navigation instead of following it.
 */
function handleExpiredSession(req: { url: string }, router: Router, auth: AuthService): void {
  const isAuthEndpoint = ['/auth/login', '/auth/logout', '/auth/me'].some(
    (path) => req.url === `${API_ROOT}${path}`,
  );
  if (isAuthEndpoint || !req.url.startsWith(API_ROOT) || !auth.isAuthenticated()) {
    return;
  }
  if (auth.viewing()) {
    // The 30-minute view ran out: back to the admin's own session, on the Users page.
    auth.endView().subscribe();
    void router.navigate(['/users']);
    return;
  }
  auth.signOut().subscribe();
  void router.navigate(['/login'], { queryParams: { returnUrl: router.url } });
}

export const apiErrorInterceptor: HttpInterceptorFn = (req, next) => {
  const router = inject(Router);
  const auth = inject(AuthService);
  const language = inject(Language);

  return next(req).pipe(
    catchError((error: unknown) => {
      if (!(error instanceof HttpErrorResponse)) {
        return throwError(() => error);
      }
      if (error.status === 401) {
        handleExpiredSession(req, router, auth);
      }
      const body = error.error as Partial<ApiError> | null;
      const requestId =
        body && typeof body === 'object' && typeof body.request_id === 'string'
          ? body.request_id
          : undefined;
      // Looking in as someone else is read-only: say so plainly rather than "Forbidden".
      const message =
        error.status === 403 && auth.viewing() ? language.t('viewas.readOnly') : describe(error);
      return throwError(() => new ApiFailure(message, error.status, requestId));
    }),
  );
};
