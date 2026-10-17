import { Injectable } from '@angular/core';

import { Fix } from './models';

/** Routes kept: a handful of vehicles and windows, the ones someone is
 * flicking between -- not every route ever opened. */
const MAX_ROUTES = 12;

/**
 * The last route fetched for each vehicle and window, so going back to a
 * vehicle page draws its route straight away instead of an empty map and a
 * spinner -- the page still re-fetches at once and swaps in the fresh copy.
 *
 * Memory only, never written to disk, oldest dropped first past MAX_ROUTES,
 * and cleared by AuthService whenever the signed-in account changes, so one
 * account never sees another's routes.
 */
@Injectable({ providedIn: 'root' })
export class RouteMemory {
  private readonly routes = new Map<string, Fix[]>();

  get(key: string): Fix[] | undefined {
    return this.routes.get(key);
  }

  set(key: string, fixes: Fix[]): void {
    // Re-inserting moves it to the back of the Map's order: most recent.
    this.routes.delete(key);
    this.routes.set(key, fixes);
    while (this.routes.size > MAX_ROUTES) {
      this.routes.delete(this.routes.keys().next().value!);
    }
  }

  clear(): void {
    this.routes.clear();
  }
}
