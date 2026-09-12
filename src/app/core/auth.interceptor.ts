import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';

import { AuthService } from './auth.service';
import { environment } from '../../environments/environment';

/**
 * Attach the session token to API calls.
 *
 * Every account-aware endpoint needs it and a screen should not be able to
 * forget, which is why this is an interceptor rather than a per-call
 * argument. The ingest key stays a per-call argument for the opposite
 * reason: exactly one call uses it.
 *
 * The header is added only for this app's own API. A token belongs to that
 * origin, and sending it to a tile server or anything else the app fetches
 * would leak it.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const token = inject(AuthService).token();
  const apiRoot = `${environment.apiBaseUrl}/api/v1`;

  if (!token || !req.url.startsWith(apiRoot)) {
    return next(req);
  }
  // Never overwrite an Authorization header a caller set deliberately.
  if (req.headers.has('Authorization')) {
    return next(req);
  }
  return next(req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }));
};
