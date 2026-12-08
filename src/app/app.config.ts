import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import {
  NavigationEnd,
  PreloadAllModules,
  Router,
  TitleStrategy,
  provideRouter,
  withComponentInputBinding,
  withInMemoryScrolling,
  withPreloading,
  withViewTransitions,
} from '@angular/router';
import { filter, forkJoin, take } from 'rxjs';

import { routes } from './app.routes';
import { apiActivityInterceptor } from './core/api-activity';
import { apiErrorInterceptor } from './core/api-error.interceptor';
import { authInterceptor } from './core/auth.interceptor';
import { AuthService } from './core/auth.service';
import { PageTitleStrategy } from './core/page-title.strategy';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // Puts the unread alert count in the tab title; see PageTitleStrategy.
    { provide: TitleStrategy, useExisting: PageTitleStrategy },
    provideRouter(
      routes,
      // Route params arrive as component inputs, so DeviceDetail can take a
      // `deviceId` input instead of reading ActivatedRoute by hand.
      withComponentInputBinding(),
      withInMemoryScrolling({ scrollPositionRestoration: 'top' }),
      // Every screen's code is fetched in the background after the first
      // one opens, so a menu tap switches page at once instead of waiting
      // for that screen's download.
      withPreloading(PreloadAllModules),
      // A gentle fade and rise between screens. Left out for people who ask for less motion, and for the
      // map screens, whose canvas a page snapshot would only flash.
      withViewTransitions({
        onViewTransitionCreated: ({ transition, from, to }) => {
          if (skipsTransition(from?.routeConfig?.path) || skipsTransition(to?.routeConfig?.path) || prefersReducedMotion()) {
            transition.skipTransition();
          }
        },
      }),
    ),
    // withFetch keeps us off XHR: the dashboard polls, and fetch lets a
    // superseded request be aborted rather than left in flight.
    // Order matters: the auth interceptor adds the token on the way out, and
    // the error interceptor is outermost so it also sees failures from
    // requests the auth one touched. The activity one counts every request
    // for the loading bar, failed ones included.
    provideHttpClient(
      withFetch(),
      withInterceptors([apiActivityInterceptor, apiErrorInterceptor, authInterceptor]),
    ),
    // A token restored from localStorage only proves someone signed in once
    // -- the account may since have been deactivated or reassigned. That is
    // checked in the background rather than before the first screen: on a
    // slow API, waiting for it kept the app blank. The app opens on the
    // saved session at once, and if the check refuses the token, it goes to
    // the login page then.
    provideAppInitializer(() => {
      const auth = inject(AuthService);
      const router = inject(Router);
      const hadSession = auth.isAuthenticated();
      // Decided once the first screen has opened too, so router.url is
      // where the user actually is rather than '/' mid-navigation.
      const opened = router.events.pipe(
        filter((event) => event instanceof NavigationEnd),
        take(1),
      );
      forkJoin([auth.verify(), opened]).subscribe(([valid]) => {
        if (hadSession && !valid && !isPublicUrl(router.url)) {
          const returnUrl = router.url;
          void router.navigate(['/login'], {
            queryParams: returnUrl === '/' ? {} : { returnUrl },
          });
        }
      });
    }),
  ],
};

/** Screens open to anyone, which a dropped session should not leave. */
function isPublicUrl(url: string): boolean {
  return ['/track/', '/login', '/signup'].some((prefix) => url.startsWith(prefix));
}

/** Screens that draw a map canvas: no page snapshot around them. */
const MAP_SCREENS = ['map', 'history', 'track', 'geofences'];

export function skipsTransition(path: string | undefined | null): boolean {
  return !!path && MAP_SCREENS.some((screen) => path === screen || path.startsWith(`${screen}/`) || path.startsWith(`${screen}:`));
}

function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}
