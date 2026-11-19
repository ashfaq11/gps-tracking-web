import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';

import { AuthService } from './auth.service';
import { Feature } from './models';

/** Bounces anonymous visitors to the sign-in page, remembering where they were headed. */
export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (auth.isAuthenticated()) {
    return true;
  }
  return router.createUrlTree(['/login'], {
    queryParams: state.url === '/' ? {} : { returnUrl: state.url },
  });
};

/**
 * Admin-only screens.
 *
 * Redirects rather than blocking: a non-admin who reaches /users by typing
 * it should land on something useful, not a dead route. The API enforces the
 * same rule with a 403 -- this only saves the round trip.
 */
export const adminGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (!auth.isAuthenticated()) {
    return router.createUrlTree(['/login']);
  }
  return auth.isAdmin() ? true : router.createUrlTree(['/dashboard']);
};

/**
 * Geofence screens: for an admin, or an account an admin switched geofences
 * on for. Redirects, like adminGuard; the API answers 403 regardless.
 */
export const geofenceGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (!auth.isAuthenticated()) {
    return router.createUrlTree(['/login']);
  }
  return auth.canUseGeofences() ? true : router.createUrlTree(['/dashboard']);
};

/**
 * An everyday feature an admin can switch off per account (history, reports,
 * shop). Redirects, like the others; the API answers 403 where it enforces it.
 */
export const featureGuard =
  (name: Feature): CanActivateFn =>
  () => {
    const auth = inject(AuthService);
    const router = inject(Router);

    if (!auth.isAuthenticated()) {
      return router.createUrlTree(['/login']);
    }
    return auth.hasFeature(name) ? true : router.createUrlTree(['/dashboard']);
  };

/** Keeps a signed-in user off the login page. */
export const guestGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return auth.isAuthenticated() ? router.createUrlTree(['/dashboard']) : true;
};
