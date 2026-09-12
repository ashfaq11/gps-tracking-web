import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import {
  provideRouter,
  withComponentInputBinding,
  withInMemoryScrolling,
} from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { routes } from './app.routes';
import { apiErrorInterceptor } from './core/api-error.interceptor';
import { authInterceptor } from './core/auth.interceptor';
import { AuthService } from './core/auth.service';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(
      routes,
      // Route params arrive as component inputs, so DeviceDetail can take a
      // `deviceId` input instead of reading ActivatedRoute by hand.
      withComponentInputBinding(),
      withInMemoryScrolling({ scrollPositionRestoration: 'top' }),
    ),
    // withFetch keeps us off XHR: the dashboard polls, and fetch lets a
    // superseded request be aborted rather than left in flight.
    // Order matters: the auth interceptor adds the token on the way out, and
    // the error interceptor is outermost so it also sees failures from
    // requests the auth one touched.
    provideHttpClient(withFetch(), withInterceptors([apiErrorInterceptor, authInterceptor])),
    // A token restored from localStorage only proves someone signed in once
    // -- the account may since have been deactivated or reassigned. Checking
    // before the shell renders means a dead session shows the login page
    // directly, rather than a flash of the dashboard followed by a wall of
    // 401s from every poller on screen.
    provideAppInitializer(() => firstValueFrom(inject(AuthService).verify())),
  ],
};
