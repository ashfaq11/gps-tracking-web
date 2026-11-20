import { Component } from '@angular/core';
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { AndroidBack, BACK_PLATFORM } from './android-back.service';

// Inside the APK, which is the only place any of this runs. The platform is supplied through
// BACK_PLATFORM rather than by mocking modules (a module mock does not hold across spec files
// that are bundled together, which made this suite pass alone and fail in a full cold run).
const exitApp = vi.fn();
let backButton: (() => void) | null = null;
const fakePlatform = {
  native: true,
  loadApp: () =>
    Promise.resolve({
      App: {
        addListener: (event: string, handler: () => void) => {
          if (event === 'backButton') {
            backButton = handler;
          }
          return Promise.resolve({ remove: () => {} });
        },
        exitApp: () => {
          exitApp();
          return Promise.resolve();
        },
      },
    }),
};

@Component({ selector: 'app-blank', template: '', standalone: true })
class Blank {}

describe('AndroidBack', () => {
  let service: AndroidBack;
  let router: Router;
  let back: ReturnType<typeof vi.spyOn>;

  async function setup(dismissOverlay: () => boolean = () => false) {
    backButton = null;
    exitApp.mockClear();

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: BACK_PLATFORM, useValue: fakePlatform },
        provideRouter([
          { path: 'dashboard', component: Blank },
          { path: 'devices/:id', component: Blank },
        ]),
      ],
    });

    service = TestBed.inject(AndroidBack);
    router = TestBed.inject(Router);
    back = vi.spyOn(TestBed.inject(Location), 'back').mockImplementation(() => {});

    service.start(dismissOverlay);
    // start() registers the listener through a dynamic import, which settles when the module
    // loader gets to it -- a fixed number of microtask turns is not enough when the machine is busy.
    await vi.waitFor(() => expect(backButton).not.toBeNull(), { timeout: 15000, interval: 20 });
  }

  const press = () => backButton?.();
  /** Exiting goes through a dynamic import, so it lands a microtask later
   * than the press that asked for it. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 100));

  it('goes back a screen rather than leaving the app', async () => {
    await setup();

    await router.navigateByUrl('/dashboard');
    await router.navigateByUrl('/devices/dev-a');

    press();

    expect(back).toHaveBeenCalledTimes(1);
    expect(exitApp).not.toHaveBeenCalled();
  });

  it('asks before leaving from the first screen', async () => {
    await setup();
    await router.navigateByUrl('/dashboard');

    press();

    // Nothing to go back to, so this press arms the confirmation instead of
    // closing the app -- which is what it used to do from anywhere.
    expect(back).not.toHaveBeenCalled();
    expect(exitApp).not.toHaveBeenCalled();
    expect(service.confirmingExit()).toBe(true);
  });

  it('leaves on a second press', async () => {
    await setup();
    await router.navigateByUrl('/dashboard');

    press();
    press();
    await vi.waitFor(() => expect(exitApp).toHaveBeenCalledTimes(1), { timeout: 15000, interval: 20 });
  });

  it('does not count a filter change as a screen to go back to', async () => {
    await setup();
    await router.navigateByUrl('/dashboard');
    // What a report's filters do: rewrite the current entry, add none.
    await router.navigateByUrl('/dashboard?vehicle=a', { replaceUrl: true });
    await router.navigateByUrl('/dashboard?vehicle=b', { replaceUrl: true });

    press();
    press();
    await vi.waitFor(() => expect(exitApp).toHaveBeenCalledTimes(1), { timeout: 15000, interval: 20 });

    expect(back).not.toHaveBeenCalled();
  });

  it('lets whatever is covering the screen have the press first', async () => {
    const dismissed = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
    await setup(dismissed);

    await router.navigateByUrl('/dashboard');
    await router.navigateByUrl('/devices/dev-a');

    press();

    // The drawer closed; the screen behind it stayed put.
    expect(dismissed).toHaveBeenCalled();
    expect(back).not.toHaveBeenCalled();

    press();
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('counts a back navigation as coming out of a screen, not going into one', async () => {
    await setup();

    await router.navigateByUrl('/dashboard');
    await router.navigateByUrl('/devices/dev-a');
    press();
    // location.back() is stubbed, so drive the popstate the router would
    // otherwise see -- the point is that depth must come back down, or
    // pressing Back at the first screen would keep calling back() forever
    // instead of ever offering to exit.
    await router.navigateByUrl('/dashboard', { skipLocationChange: false, replaceUrl: true });

    press();
    press();
    await settle();

    expect(exitApp).toHaveBeenCalledTimes(0);
  });
});
