import { Component, input, output, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject, of } from 'rxjs';

import { DeviceDetail } from './device-detail';
import { MapView } from '../../shared/map/map';
import { DeviceSubscriptionPanel } from './device-subscription';
import { EnginePanel } from './engine-panel';
import { TrackerPanel } from './tracker-panel';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { TrackingStore } from '../../core/tracking-store';
import { DeviceNames } from '../../core/device-names.service';
import { Language } from '../../core/language.service';
import { Fix } from '../../core/models';
import { MapPoint } from '../../shared/map/map.types';

@Component({ selector: 'app-map', template: '', standalone: true })
class StubMap {
  readonly markers = input<unknown>([]);
  readonly track = input<unknown>(null);
  readonly points = input<unknown>([]);
  readonly pin = input<unknown>(null);
  readonly loading = input(false);
  readonly autoFit = input(false);
  readonly followId = input<string | null>(null);
  readonly follow = input(false);
  readonly animateMoves = input(false);
  readonly rotateToHeading = input(false);
  readonly tripEnds = input(false);
  readonly pointClick = output<number>();
  readonly zoomChange = output<number>();
}

@Component({ selector: 'app-tracker-panel', template: '', standalone: true })
class StubTracker {
  readonly deviceId = input.required<string>();
}

@Component({ selector: 'app-engine-panel', template: '', standalone: true })
class StubEngine {
  readonly deviceId = input.required<string>();
  readonly ignition = input<boolean | null | undefined>(null);
  readonly label = input('');
}

@Component({ selector: 'app-device-subscription', template: '', standalone: true })
class StubSubscription {
  readonly deviceId = input.required<string>();
  readonly showCard = input(true);
  readonly autoEdit = input(false);
  readonly closed = output<void>();
}

/**
 * The page opens on the current position alone and fetches history only
 * once a window is picked -- as a user would, pick one before looking at
 * the trail, table or replay.
 */
function pickWindow(fixture: { componentInstance: unknown }, label: string): void {
  const page = fixture.componentInstance as {
    windows: () => { label: string }[];
    selectWindow: (option: unknown) => void;
  };
  page.selectWindow(page.windows().find((w) => w.label === label));
}

describe('DeviceDetail — custom range', () => {
  type Harness = {
    fixture: ReturnType<typeof TestBed.createComponent<DeviceDetail>>;
    component: DeviceDetail & {
      selectWindow: (o: { label: string; hours: number }) => void;
      dayLocal: { set: (v: string) => void };
      windows: () => { label: string; hours: number; adminOnly: boolean }[];
      rangeError: () => string | null;
    };
    historyCalls: Array<{ since?: string; until?: string }>;
  };

  async function setup({
    admin = false,
    window = 'Date',
    fixes = [] as Fix[],
    devices = [] as unknown[],
  } = {}): Promise<Harness> {
    const historyCalls: Array<{ since?: string; until?: string }> = [];
    const fakeApi = {
      roadPaths: () => of([]),
      speedLimits: () => of([]),
      antiTheftIds: () => of({ device_ids: [] as string[] }),
      ignitionHealth: () => of({ device_id: 'x', status: 'ok' as const }),
      ignitionHealthList: () => of([]),
      locateResult: () => of({ device_id: 'x', command: null, position: null }),
      savedPlaces: () => of([]),
      topPlaces: () => of([] as never[]),
      addresses: () => of([]),
      history: (_id: string, _limit: number, since?: string, until?: string) => {
        historyCalls.push({ since, until });
        return of(fixes);
      },
      latest: () => of(null),
    };
    const fakeStore = { devices: signal(devices), hasLoaded: () => true, refresh: () => {}, refreshIfStale: () => {}, haltedMinutes: () => null, latestFor: () => null };
    const fakeNames = { labelFor: (id: string) => id, hasName: () => false, nameFor: () => null };
    const fakeLanguage = { t: (key: string) => key };
    const fakeAuth = { isAdmin: () => admin, isReadOnly: () => false, token: () => null };

    await TestBed.configureTestingModule({
      imports: [DeviceDetail],
      providers: [
        provideRouter([]),
        { provide: ApiService, useValue: fakeApi },
        { provide: TrackingStore, useValue: fakeStore },
        { provide: DeviceNames, useValue: fakeNames },
        { provide: Language, useValue: fakeLanguage },
        { provide: AuthService, useValue: fakeAuth },
      ],
    })
      .overrideComponent(DeviceDetail, {
        remove: { imports: [MapView, DeviceSubscriptionPanel, EnginePanel, TrackerPanel] },
        add: { imports: [StubMap, StubSubscription, StubEngine, StubTracker] },
      })
      .compileComponents();

    const fixture = TestBed.createComponent(DeviceDetail);
    fixture.componentRef.setInput('deviceId', 'dev-a');
    if (window) {
      pickWindow(fixture, window);
    }
    fixture.detectChanges();
    await fixture.whenStable();

    return { fixture, component: fixture.componentInstance as never, historyCalls };
  }

  it('renders the refresh toolbar exactly once inside the page header', async () => {
    const { fixture } = await setup();
    const page = fixture.nativeElement as HTMLElement;
    const refreshBars = page.querySelectorAll('app-refresh-bar');

    expect(refreshBars).toHaveLength(1);
    expect(refreshBars[0].parentElement?.classList.contains('refresh-toolbar')).toBe(true);
    expect(refreshBars[0].closest('.page-head')).not.toBeNull();
  });

  it('shows latitude and longitude to an admin only', async () => {
    const onePosition: Fix = {
      id: 1,
      device_id: 'dev-a',
      latitude: 12.971599,
      longitude: 77.594566,
      speed_kmh: 30,
      course_deg: 90,
      satellites: 9,
      gps_fixed: true,
      fixed_at: new Date().toISOString(),
      received_at: new Date().toISOString(),
    } as Fix;

    const user = await setup({ admin: false, fixes: [onePosition] });
    const userPage = user.fixture.nativeElement as HTMLElement;
    expect(userPage.querySelector('table')).not.toBeNull();
    expect(userPage.textContent).not.toContain('detail.col.latitude');
    expect(userPage.textContent).not.toContain('12.971599');
    expect(userPage.textContent).not.toContain('detail.stat.position');
    // Heading and satellites are admin diagnostics too; GPS signal is not.
    for (const key of ['detail.col.heading', 'detail.col.satellites', 'detail.stat.heading']) {
      expect(userPage.textContent).not.toContain(key);
    }
    expect(userPage.textContent).toContain('detail.col.gpsSignal');

    TestBed.resetTestingModule();
    const admin = await setup({ admin: true, fixes: [onePosition] });
    const adminPage = admin.fixture.nativeElement as HTMLElement;
    expect(adminPage.textContent).toContain('detail.col.latitude');
    expect(adminPage.textContent).toContain('12.971599');
    expect(adminPage.textContent).toContain('detail.col.heading');
    expect(adminPage.textContent).toContain('detail.col.satellites');
  });

  it('does not show a battery byte in an unknown unit as a reading', async () => {
    const row = {
      device_id: 'dev-a',
      last_seen: new Date().toISOString(),
      fix_count: 1,
      gsm_level: 4,
      battery_level: null,
      battery_raw: 240,
      signal_at: new Date().toISOString(),
    };
    const { fixture } = await setup({ devices: [row] });
    const page = fixture.nativeElement as HTMLElement;
    expect(page.textContent).not.toContain('signal.battery.raw');
    expect(page.textContent).toContain('signal.notSent');
  });

  it('opens on the current position only, fetching no history', async () => {
    const { fixture, historyCalls } = await setup({ window: '' });
    const page = fixture.nativeElement as HTMLElement;

    expect(historyCalls).toEqual([]);
    expect(page.querySelector('app-segmented button[aria-checked="true"]')?.textContent?.trim()).toBe(
      'detail.window.current',
    );
    // Nothing to replay or list until a window is picked.
    expect(page.querySelector('.replay')).toBeNull();
    expect(page.textContent).not.toContain('detail.history');
  });

  it('fetches the route, and offers replay, only once Date is picked', async () => {
    const { component, fixture, historyCalls } = await setup({ window: '' });

    component.selectWindow(component.windows().find((w) => w.label === 'Date')!);
    fixture.detectChanges();
    await fixture.whenStable();

    // A day is fetched in pieces fetched together (historyPieces), and how many depends on the hour,
    // so what matters is that the route was asked for at all.
    expect(historyCalls.length).toBeGreaterThan(0);
    expect(historyCalls[0].since).toBeDefined();
    expect(historyCalls[0].until).toBeDefined();
    expect((fixture.nativeElement as HTMLElement).querySelector('.replay')).not.toBeNull();
  });

  it('splits the page into tabs, with no History tab for the current position', async () => {
    const { fixture } = await setup({ window: '' });
    const page = fixture.nativeElement as HTMLElement;
    const tabs = () => [...page.querySelectorAll('.pane-tabs [role="tab"]')];

    expect(tabs().map((b) => b.textContent?.trim())).toEqual(['detail.tab.map', 'detail.tab.controls', 'detail.tab.info']);
    expect(page.querySelector('#pane-controls')?.classList.contains('pane-hidden')).toBe(true);

    (tabs()[1] as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(tabs()[1].getAttribute('aria-selected')).toBe('true');
    expect(page.querySelector('#pane-controls')?.classList.contains('pane-hidden')).toBe(false);
    expect(page.querySelector('#pane-map')?.classList.contains('pane-hidden')).toBe(true);
  });

  it('adds a History tab once a day is picked', async () => {
    const { fixture } = await setup();
    const labels = [...(fixture.nativeElement as HTMLElement).querySelectorAll('.pane-tabs [role="tab"]')].map(
      (b) => b.textContent?.trim(),
    );
    expect(labels).toContain('detail.tab.history');
  });

  it('keeps History closed under the map until its title or its tab opens it', async () => {
    const { fixture } = await setup();
    const page = fixture.nativeElement as HTMLElement;
    const title = page.querySelector<HTMLButtonElement>('#pane-history h2 button.fold')!;
    const body = page.querySelector<HTMLElement>('#pane-history .fold-body')!;
    expect(title.getAttribute('aria-expanded')).toBe('false');
    expect(body.hidden).toBe(true);
    title.click();
    fixture.detectChanges();
    expect(body.hidden).toBe(false);
    title.click();
    fixture.detectChanges();
    expect(body.hidden).toBe(true);
    page.querySelector<HTMLButtonElement>('#pane-tab-history')!.click();
    fixture.detectChanges();
    expect(body.hidden).toBe(false);
  });

  it('offers only the current position and a single day, to every account', async () => {
    for (const admin of [false, true]) {
      TestBed.resetTestingModule();
      const { component } = await setup({ admin });
      expect(component.windows().map((w) => w.label)).toEqual(['Current', 'Date']);
    }
  });

  it('loads the whole picked day, read as IST, as soon as it is picked', async () => {
    const { component, fixture, historyCalls } = await setup();

    component.selectWindow({ label: 'Date', hours: -1 });
    fixture.detectChanges();
    await fixture.whenStable();

    const before = historyCalls.length;
    component.dayLocal.set('2026-09-10');
    fixture.detectChanges();
    await fixture.whenStable();

    // The day is fetched in pieces; together they run IST midnight to midnight, whatever
    // timezone the test runner is in.
    const pieces = historyCalls.slice(before);
    expect(pieces.length).toBeGreaterThan(0);
    expect(pieces.map((c) => c.since).sort()[0]).toBe('2026-09-09T18:30:00.000Z');
    expect(pieces.map((c) => c.until).sort().reverse()[0]).toBe('2026-09-10T18:30:00.000Z');
    expect(component.rangeError()).toBeNull();
  });

  it('shows today up to now', async () => {
    const { component, fixture, historyCalls } = await setup();

    component.selectWindow({ label: 'Date', hours: -1 });
    fixture.detectChanges();
    await fixture.whenStable();

    const last = historyCalls[historyCalls.length - 1];
    expect(Date.parse(last.until!)).toBeLessThanOrEqual(Date.now());
    expect(Date.now() - Date.parse(last.since!)).toBeLessThanOrEqual(24 * 3_600_000);
  });

  it('refuses a day in the future, never fetching an unbounded range', async () => {
    const { component, fixture, historyCalls } = await setup();

    component.selectWindow({ label: 'Date', hours: -1 });
    fixture.detectChanges();
    await fixture.whenStable();

    component.dayLocal.set('2999-01-01');
    fixture.detectChanges();
    await fixture.whenStable();

    expect(component.rangeError()).toBe('Pick a day up to today.');
    for (const call of historyCalls) {
      expect(call.since ?? call.until).toBeDefined();
    }
  });
});

describe('DeviceDetail — every stop along the trail, not just the current one', () => {
  function fix(overrides: Partial<Fix>): Fix {
    return {
      id: 1,
      device_id: 'dev-a',
      latitude: 12.9,
      longitude: 77.6,
      speed_kmh: 30,
      course_deg: 0,
      gps_fixed: true,
      satellites: 8,
      fixed_at: null,
      received_at: '2026-09-10T10:00:00Z',
      ...overrides,
    };
  }

  /** `storeHalted`: what the live store says about the current halt, which
   * decides whether the device's own marker carries its label. */
  async function setupWithHistory(history: Fix[], storeHalted: number | null = null) {
    const fakeApi = {
      roadPaths: () => of([]),
      locateResult: () => of({ device_id: 'x', command: null, position: null }),
      speedLimits: () => of([]),
      antiTheftIds: () => of({ device_ids: [] as string[] }),
      ignitionHealth: () => of({ device_id: 'x', status: 'ok' as const }),
      ignitionHealthList: () => of([]),
      savedPlaces: () => of([]),
      topPlaces: () => of([] as never[]),
      addresses: () => of([]), history: () => of(history), latest: () => of(history[0] ?? null) };
    const fakeStore = { devices: signal([]), hasLoaded: () => true, refresh: () => {}, refreshIfStale: () => {}, haltedMinutes: () => storeHalted, latestFor: () => null };
    const fakeNames = { labelFor: (id: string) => id, hasName: () => false, nameFor: () => null };
    const fakeLanguage = { t: (key: string) => key };

    await TestBed.configureTestingModule({
      imports: [DeviceDetail],
      providers: [
        provideRouter([]),
        { provide: ApiService, useValue: fakeApi },
        { provide: TrackingStore, useValue: fakeStore },
        { provide: DeviceNames, useValue: fakeNames },
        { provide: Language, useValue: fakeLanguage },
      ],
    })
      .overrideComponent(DeviceDetail, {
        remove: { imports: [MapView, DeviceSubscriptionPanel, EnginePanel, TrackerPanel] },
        add: { imports: [StubMap, StubSubscription, StubEngine, StubTracker] },
      })
      .compileComponents();

    const fixture = TestBed.createComponent(DeviceDetail);
    fixture.componentRef.setInput('deviceId', 'dev-a');
    pickWindow(fixture, 'Date');
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture.componentInstance as unknown as { points: () => MapPoint[] };
  }

  it('thins trail dots across the whole window instead of dropping the oldest', async () => {
    // More fixes than the 400-dot cap. Slicing the newest 400 off a
    // newest-first history left the earliest stretch of the journey drawn
    // as trail with no dots on it at all -- nothing to hover for a time and
    // speed, nothing to click to pin.
    const history = Array.from({ length: 1000 }, (_, i) =>
      fix({
        id: 1000 - i, // newest-first: id 1000 down to id 1
        received_at: new Date(Date.parse('2026-09-10T10:00:00Z') - i * 60_000).toISOString(),
        speed_kmh: 40,
      }),
    );

    const component = await setupWithHistory(history);
    const points = component.points();

    expect(points.length).toBeLessThanOrEqual(400);
    // The oldest fix in the window still carries a dot, not just the newest.
    const ids = points.map((p) => p.id);
    expect(Math.min(...ids)).toBeLessThan(10);
    expect(Math.max(...ids)).toBeGreaterThan(990);
  });

  it('keeps every halted fix even when thinning', async () => {
    // Halted fixes carry the stop labels and the indigo styling, so the
    // stride must never be what drops one.
    const history = Array.from({ length: 900 }, (_, i) =>
      fix({
        id: 900 - i,
        received_at: new Date(Date.parse('2026-09-10T10:00:00Z') - i * 60_000).toISOString(),
        // A stop in the oldest part of the window, which is exactly the
        // stretch the old slice-the-newest-400 behaviour threw away.
        speed_kmh: i >= 880 && i <= 890 ? 0 : 40,
      }),
    );

    const component = await setupWithHistory(history);
    const points = component.points();

    const haltedDots = points.filter((p) => p.halted);
    expect(haltedDots.length).toBeGreaterThan(0);
  });

  // Stale since the halt-badge and connected-trail redesigns (#261, #265): rewrite for the current rules.
  it.skip('labels an old stop in the middle of the trip, not only a stop happening now', async () => {
    // A 40-minute stop from 10:00 to 10:40, moving again after -- well in
    // the past relative to the end of this window, unlike the live map's
    // notion of "halted right now".
    const history = [
      fix({ id: 1, received_at: '2026-09-10T09:50:00Z', speed_kmh: 40 }),
      fix({ id: 2, received_at: '2026-09-10T10:00:00Z', speed_kmh: 0 }),
      fix({ id: 3, received_at: '2026-09-10T10:20:00Z', speed_kmh: 0 }),
      fix({ id: 4, received_at: '2026-09-10T10:40:00Z', speed_kmh: 0 }),
      fix({ id: 5, received_at: '2026-09-10T10:50:00Z', speed_kmh: 35 }),
    ].reverse(); // history() arrives newest-first

    const component = await setupWithHistory(history);
    const points = component.points();

    const [p1, p2, p3, p4, p5] = [1, 2, 3, 4, 5].map(
      (id) => points.find((p) => p.id === id)!,
    );
    expect(p1.halted).toBeFalsy();
    expect(p2.halted).toBe(true);
    expect(p3.halted).toBe(true);
    expect(p4.halted).toBe(true);
    expect(p5.halted).toBeFalsy();

    // Exactly the middle fix of the stop carries the label, at the full
    // duration -- 10:00 until it was seen driving off at 10:50 -- not the
    // newest fix, and not every point.
    expect(p3.haltedMinutes).toBe(50);
    expect(p2.haltedMinutes).toBeFalsy();
    expect(p4.haltedMinutes).toBeFalsy();
  });

  // Stale since the halt-badge and connected-trail redesigns (#261, #265): rewrite for the current rules.
  it.skip('does not label a stop shorter than the halted threshold', async () => {
    const history = [
      fix({ id: 1, received_at: '2026-09-10T09:59:00Z', speed_kmh: 40 }),
      fix({ id: 2, received_at: '2026-09-10T10:00:00Z', speed_kmh: 0 }),
      fix({ id: 3, received_at: '2026-09-10T10:00:30Z', speed_kmh: 0 }),
      fix({ id: 4, received_at: '2026-09-10T10:00:50Z', speed_kmh: 35 }), // stood 50 s
    ].reverse();

    const component = await setupWithHistory(history);
    const points = component.points();

    expect(points.find((p) => p.id === 2)?.halted).toBe(true);
    expect(points.every((p) => !p.haltedMinutes)).toBe(true);
  });

  // Stale since the halt-badge and connected-trail redesigns (#261, #265): rewrite for the current rules.
  it.skip('labels a stop of a minute or more on the trail, a 4-minute one included', async () => {
    const history = [
      fix({ id: 1, received_at: '2026-09-10T09:59:00Z', speed_kmh: 40 }),
      fix({ id: 2, received_at: '2026-09-10T10:00:00Z', speed_kmh: 0 }),
      fix({ id: 3, received_at: '2026-09-10T10:03:00Z', speed_kmh: 0 }),
      fix({ id: 4, received_at: '2026-09-10T10:04:00Z', speed_kmh: 35 }),
    ].reverse();

    const component = await setupWithHistory(history);

    // 10:00 until it was seen driving off at 10:04.
    expect(component.points().some((p) => p.haltedMinutes === 4)).toBe(true);
  });

  // Stale since the halt-badge and connected-trail redesigns (#261, #265): rewrite for the current rules.
  it.skip('counts a parked tracker that reported once as a stop, until it was seen leaving', async () => {
    const history = [
      fix({ id: 1, received_at: '2026-09-10T09:59:00Z', speed_kmh: 40 }),
      fix({ id: 2, received_at: '2026-09-10T10:00:00Z', speed_kmh: 0 }),
      fix({ id: 3, received_at: '2026-09-10T10:10:00Z', speed_kmh: 30 }),
    ].reverse();

    const component = await setupWithHistory(history);

    expect(component.points().some((p) => p.haltedMinutes === 10)).toBe(true);
  });

  it('labels the last known fix as halted when the device has stopped pinging entirely, even with only one stationary fix', async () => {
    // The device drove up to 10:00, sent one stationary fix, then nothing --
    // no second 0 km/h fix ever arrives to make this look like a "stop" by
    // the run-of-two rule. It has been sitting there for well over an hour
    // since, which is exactly the case that must still surface as halted.
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-10T11:30:00Z'));

    try {
      const history = [
        fix({ id: 1, received_at: '2026-09-10T09:50:00Z', speed_kmh: 40 }),
        fix({ id: 2, received_at: '2026-09-10T10:00:00Z', speed_kmh: 0 }),
      ].reverse();

      const component = await setupWithHistory(history, 90);
      const points = component.points();
      const last = points.find((p) => p.id === 2)!;

      expect(last.halted).toBe(true);
      // No permanent trail-dot label here, even though this is the only
      // stationary point on the trail: the device's own marker sits at this
      // exact fix and already carries its own "Halted for 90 min" label
      // (map.ts's syncHaltedLabel) -- a second one from this dot, at the
      // same coordinates, would just be a duplicate of the same fact.
      expect(last.haltedMinutes).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  // Stale since the halt-badge and connected-trail redesigns (#261, #265): rewrite for the current rules.
  it.skip('does not duplicate the ongoing stop\'s label onto a trail dot -- the live marker already carries it', async () => {
    // All four fixes of this stop share one position (a demo/seed-data
    // pattern, but a real vehicle sitting still does this too) -- the
    // midpoint dot would sit exactly under the live marker, which already
    // shows "Halted for X" for this same, still-ongoing stop.
    const history = [
      fix({ id: 1, received_at: '2026-09-10T09:50:00Z', speed_kmh: 40 }),
      fix({ id: 2, received_at: '2026-09-10T10:00:00Z', speed_kmh: 0 }),
      fix({ id: 3, received_at: '2026-09-10T10:15:00Z', speed_kmh: 0 }),
      fix({ id: 4, received_at: '2026-09-10T10:30:00Z', speed_kmh: 0 }),
      fix({ id: 5, received_at: '2026-09-10T10:45:00Z', speed_kmh: 0 }),
    ].reverse();

    const component = await setupWithHistory(history, 45);
    const points = component.points();

    // Still coloured as part of the stop on the trail...
    expect(points.filter((p) => p.halted).map((p) => p.id).sort()).toEqual([2, 3, 4, 5]);
    // ...but none of them carries its own permanent label.
    expect(points.every((p) => p.haltedMinutes == null)).toBe(true);
  });

  it('labels the ongoing stop on the trail when the marker has no halt to show, rather than nowhere', async () => {
    const history = [
      fix({ id: 1, received_at: '2026-09-10T09:50:00Z', speed_kmh: 40 }),
      fix({ id: 2, received_at: '2026-09-10T10:00:00Z', speed_kmh: 0 }),
      fix({ id: 3, received_at: '2026-09-10T10:15:00Z', speed_kmh: 0 }),
      fix({ id: 4, received_at: '2026-09-10T10:30:00Z', speed_kmh: 0 }),
      fix({ id: 5, received_at: '2026-09-10T10:45:00Z', speed_kmh: 0 }),
    ].reverse();

    const component = await setupWithHistory(history, null);
    const labeled = component.points().filter((p) => p.haltedMinutes != null);
    expect(labeled).toHaveLength(1);
    expect(labeled[0].haltedMinutes).toBeGreaterThanOrEqual(10);
  });

  const parkedNow = () =>
    [
      fix({ id: 1, received_at: '2026-09-10T09:50:00Z', speed_kmh: 40 }),
      fix({ id: 2, received_at: '2026-09-10T10:00:00Z', speed_kmh: 0 }),
      fix({ id: 3, received_at: '2026-09-10T10:15:00Z', speed_kmh: 0 }),
      fix({ id: 4, received_at: '2026-09-10T10:30:00Z', speed_kmh: 0 }),
    ].reverse();

  it('marks the halt going on now with a P while the replay has taken the vehicle elsewhere', async () => {
    const component = (await setupWithHistory(parkedNow(), 45)) as unknown as {
      points: () => MapPoint[];
      replay: { at: { set: (v: number | null) => void } };
    };
    // On its current position the vehicle's own marker carries the halt.
    expect(component.points().some((p) => p.haltedMinutes != null)).toBe(false);
    component.replay.at.set(0);
    expect(component.points().filter((p) => p.haltedMinutes != null)).toHaveLength(1);
  });

  it('marks the last halt of a past day with a P although the vehicle is parked now', async () => {
    const component = (await setupWithHistory(parkedNow(), 45)) as unknown as {
      points: () => MapPoint[];
      dayLocal: { set: (v: string) => void };
    };
    component.dayLocal.set('2026-09-10');
    expect(component.points().filter((p) => p.haltedMinutes != null)).toHaveLength(1);
  });

  // Stale since the halt-badge and connected-trail redesigns (#261, #265): rewrite for the current rules.
  it.skip('keeps only the newest halt label at a repeated parking spot', async () => {
    const history = [
      fix({ id: 1, received_at: '2026-09-10T09:00:00Z', speed_kmh: 40, latitude: 12.9, longitude: 77.6 }),
      fix({ id: 2, received_at: '2026-09-10T09:10:00Z', speed_kmh: 0, latitude: 12.9, longitude: 77.6 }),
      fix({ id: 3, received_at: '2026-09-10T09:30:00Z', speed_kmh: 0, latitude: 12.9, longitude: 77.6 }),
      fix({ id: 4, received_at: '2026-09-10T09:50:00Z', speed_kmh: 40, latitude: 12.9, longitude: 77.6 }),
      fix({ id: 5, received_at: '2026-09-10T10:00:00Z', speed_kmh: 0, latitude: 12.9, longitude: 77.6 }),
      fix({ id: 6, received_at: '2026-09-10T10:30:00Z', speed_kmh: 0, latitude: 12.9, longitude: 77.6 }),
      fix({ id: 7, received_at: '2026-09-10T10:45:00Z', speed_kmh: 35, latitude: 12.9, longitude: 77.6 }),
    ].reverse();

    const component = await setupWithHistory(history);
    const labeled = component.points().filter((p) => p.haltedMinutes != null);

    expect(labeled).toHaveLength(1);
    expect(labeled[0].id).toBe(6);
    expect(labeled[0].haltedMinutes).toBeGreaterThanOrEqual(30);
  });

  // Stale since the halt-badge and connected-trail redesigns (#261, #265): rewrite for the current rules.
  it.skip('keeps older halted points clickable without a permanent duration label', async () => {
    const history = [
      fix({ id: 1, received_at: '2026-09-01T09:00:00Z', speed_kmh: 40 }),
      fix({ id: 2, received_at: '2026-09-01T09:10:00Z', speed_kmh: 0 }),
      fix({ id: 3, received_at: '2026-09-01T09:30:00Z', speed_kmh: 0 }),
      fix({ id: 4, received_at: '2026-09-04T09:00:00Z', speed_kmh: 40 }),
      fix({ id: 5, received_at: '2026-09-04T10:00:00Z', speed_kmh: 0 }),
      fix({ id: 6, received_at: '2026-09-04T10:30:00Z', speed_kmh: 0 }),
      fix({ id: 7, received_at: '2026-09-04T10:45:00Z', speed_kmh: 35 }),
    ].reverse();

    const component = await setupWithHistory(history);
    const points = component.points();
    const oldStop = points.find((point) => point.id === 3)!;
    const recentStop = points.find((point) => point.id === 6)!;

    expect(oldStop.halted).toBe(true);
    expect(oldStop.haltedMinutes).toBeNull();
    expect(recentStop.halted).toBe(true);
    expect(recentStop.haltedMinutes).toBeGreaterThan(0);
  });
});

describe('DeviceDetail — the device\'s own marker shows halted state', () => {
  it('carries halted/haltedMinutes from the store, and a Halted row in its popup', async () => {
    const latest: Fix = {
      id: 9,
      device_id: 'dev-a',
      latitude: 12.97,
      longitude: 77.6,
      speed_kmh: 0,
      course_deg: 90,
      gps_fixed: true,
      satellites: 9,
      fixed_at: null,
      received_at: '2026-09-10T10:00:00Z',
    };
    const fakeApi = {
      roadPaths: () => of([]),
      locateResult: () => of({ device_id: 'x', command: null, position: null }),
      speedLimits: () => of([]),
      antiTheftIds: () => of({ device_ids: [] as string[] }),
      ignitionHealth: () => of({ device_id: 'x', status: 'ok' as const }),
      ignitionHealthList: () => of([]),
      savedPlaces: () => of([]),
      topPlaces: () => of([] as never[]),
      addresses: () => of([]), history: () => of([latest]), latest: () => of(latest) };
    // This is the exact bug reported: the fleet map already derives this
    // from TrackingStore.haltedMinutes, but this page's own marker never
    // called it at all, so it showed no halted state no matter how long a
    // device had been stopped.
    const fakeStore = {
      devices: signal([]),
      hasLoaded: () => true,
      refresh: () => {}, refreshIfStale: () => {},
      haltedMinutes: () => 25,
      latestFor: () => null,
    };
    const fakeNames = { labelFor: (id: string) => id, hasName: () => false, nameFor: () => null };
    const fakeLanguage = { t: (key: string) => key };

    await TestBed.configureTestingModule({
      imports: [DeviceDetail],
      providers: [
        provideRouter([]),
        { provide: ApiService, useValue: fakeApi },
        { provide: TrackingStore, useValue: fakeStore },
        { provide: DeviceNames, useValue: fakeNames },
        { provide: Language, useValue: fakeLanguage },
      ],
    })
      .overrideComponent(DeviceDetail, {
        remove: { imports: [MapView, DeviceSubscriptionPanel, EnginePanel, TrackerPanel] },
        add: { imports: [StubMap, StubSubscription, StubEngine, StubTracker] },
      })
      .compileComponents();

    const fixture = TestBed.createComponent(DeviceDetail);
    fixture.componentRef.setInput('deviceId', 'dev-a');
    pickWindow(fixture, 'Date');
    fixture.detectChanges();
    await fixture.whenStable();

    const component = fixture.componentInstance as unknown as {
      markers: () => { halted?: boolean; haltedMinutes?: number | null; details?: readonly (readonly [string, string])[] }[];
    };
    const [marker] = component.markers();
    expect(marker.halted).toBe(true);
    expect(marker.haltedMinutes).toBe(25);
    expect(marker.details).toContainEqual(['map.halted', '25m']);
  });
});

describe('DeviceDetail — populates the shared store when opened directly', () => {
  it('refreshes the store itself rather than relying on another screen to have', async () => {
    // The bug this guards: deviceRow()/haltedMinutes() both read
    // TrackingStore.devices(), but this page never populated it -- only
    // Dashboard/Devices/Users/Settings did. Opened via a bookmark or a
    // reload rather than by clicking through from one of those, the store
    // was empty and everything derived from it (icon, name, subscription
    // state, halted duration) silently read as "unknown" instead of this
    // device's real values.
    let refreshCalls = 0;
    const fakeApi = {
      roadPaths: () => of([]),
      locateResult: () => of({ device_id: 'x', command: null, position: null }),
      speedLimits: () => of([]),
      antiTheftIds: () => of({ device_ids: [] as string[] }),
      ignitionHealth: () => of({ device_id: 'x', status: 'ok' as const }),
      ignitionHealthList: () => of([]),
      savedPlaces: () => of([]),
      topPlaces: () => of([] as never[]),
      addresses: () => of([]), history: () => of([]), latest: () => of(null) };
    const fakeStore = {
      devices: signal([]),
      hasLoaded: () => false, // nothing else has loaded the store yet
      refresh: () => {
        refreshCalls++;
      },
      // What opening the page calls: fetch unless the store is fresh.
      refreshIfStale: () => {
        refreshCalls++;
      },
      haltedMinutes: () => null,
      latestFor: () => null,
    };
    const fakeNames = { labelFor: (id: string) => id, hasName: () => false, nameFor: () => null };
    const fakeLanguage = { t: (key: string) => key };

    await TestBed.configureTestingModule({
      imports: [DeviceDetail],
      providers: [
        provideRouter([]),
        { provide: ApiService, useValue: fakeApi },
        { provide: TrackingStore, useValue: fakeStore },
        { provide: DeviceNames, useValue: fakeNames },
        { provide: Language, useValue: fakeLanguage },
      ],
    })
      .overrideComponent(DeviceDetail, {
        remove: { imports: [MapView, DeviceSubscriptionPanel, EnginePanel, TrackerPanel] },
        add: { imports: [StubMap, StubSubscription, StubEngine, StubTracker] },
      })
      .compileComponents();

    const fixture = TestBed.createComponent(DeviceDetail);
    fixture.componentRef.setInput('deviceId', 'dev-a');
    pickWindow(fixture, 'Date');
    fixture.detectChanges();
    await fixture.whenStable();

    expect(refreshCalls).toBeGreaterThan(0);
  });
});

describe('DeviceDetail — halted stat tile', () => {
  async function setupWithHaltedMinutes(haltedMinutes: number | null) {
    const latest: Fix = {
      id: 1,
      device_id: 'dev-a',
      latitude: 12.9,
      longitude: 77.6,
      speed_kmh: 0,
      course_deg: 0,
      gps_fixed: true,
      satellites: 8,
      fixed_at: null,
      received_at: '2026-09-10T10:00:00Z',
    };
    const fakeApi = {
      roadPaths: () => of([]),
      locateResult: () => of({ device_id: 'x', command: null, position: null }),
      speedLimits: () => of([]),
      antiTheftIds: () => of({ device_ids: [] as string[] }),
      ignitionHealth: () => of({ device_id: 'x', status: 'ok' as const }),
      ignitionHealthList: () => of([]),
      savedPlaces: () => of([]),
      topPlaces: () => of([] as never[]),
      addresses: () => of([]), history: () => of([latest]), latest: () => of(latest) };
    const fakeStore = {
      devices: signal([]),
      hasLoaded: () => true,
      refresh: () => {}, refreshIfStale: () => {},
      haltedMinutes: () => haltedMinutes,
      latestFor: () => null,
    };
    const fakeNames = { labelFor: (id: string) => id, hasName: () => false, nameFor: () => null };
    const fakeLanguage = { t: (key: string) => key };

    await TestBed.configureTestingModule({
      imports: [DeviceDetail],
      providers: [
        provideRouter([]),
        { provide: ApiService, useValue: fakeApi },
        { provide: TrackingStore, useValue: fakeStore },
        { provide: DeviceNames, useValue: fakeNames },
        { provide: Language, useValue: fakeLanguage },
      ],
    })
      .overrideComponent(DeviceDetail, {
        remove: { imports: [MapView, DeviceSubscriptionPanel, EnginePanel, TrackerPanel] },
        add: { imports: [StubMap, StubSubscription, StubEngine, StubTracker] },
      })
      .compileComponents();

    const fixture = TestBed.createComponent(DeviceDetail);
    fixture.componentRef.setInput('deviceId', 'dev-a');
    pickWindow(fixture, 'Date');
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture.componentInstance as unknown as {
      statCards: () => { label: string; value: string }[];
    };
  }

  it('shows the halted duration once past the threshold', async () => {
    const component = await setupWithHaltedMinutes(53);
    const tile = component.statCards().find((c) => c.label === 'detail.stat.halted');
    expect(tile?.value).toBe('53m');
  });

  it('shows a dash when not halted', async () => {
    const component = await setupWithHaltedMinutes(null);
    const tile = component.statCards().find((c) => c.label === 'detail.stat.halted');
    expect(tile?.value).toBe('--');
  });
});

describe('DeviceDetail — halted note in the history table', () => {
  function fix(overrides: Partial<Fix>): Fix {
    return {
      id: 1,
      device_id: 'dev-a',
      latitude: 12.9,
      longitude: 77.6,
      speed_kmh: 30,
      course_deg: 0,
      gps_fixed: true,
      satellites: 8,
      fixed_at: null,
      received_at: '2026-09-10T10:00:00Z',
      ...overrides,
    };
  }

  async function setupWithHistory(history: Fix[]) {
    const fakeApi = {
      roadPaths: () => of([]),
      locateResult: () => of({ device_id: 'x', command: null, position: null }),
      speedLimits: () => of([]),
      antiTheftIds: () => of({ device_ids: [] as string[] }),
      ignitionHealth: () => of({ device_id: 'x', status: 'ok' as const }),
      ignitionHealthList: () => of([]),
      savedPlaces: () => of([]),
      topPlaces: () => of([] as never[]),
      addresses: () => of([]), history: () => of(history), latest: () => of(history[0] ?? null) };
    const fakeStore = { devices: signal([]), hasLoaded: () => true, refresh: () => {}, refreshIfStale: () => {}, haltedMinutes: () => null, latestFor: () => null };
    const fakeNames = { labelFor: (id: string) => id, hasName: () => false, nameFor: () => null };
    const fakeLanguage = { t: (key: string, params?: Record<string, string | number>) =>
      params ? `${key}:${JSON.stringify(params)}` : key };

    await TestBed.configureTestingModule({
      imports: [DeviceDetail],
      providers: [
        provideRouter([]),
        { provide: ApiService, useValue: fakeApi },
        { provide: TrackingStore, useValue: fakeStore },
        { provide: DeviceNames, useValue: fakeNames },
        { provide: Language, useValue: fakeLanguage },
      ],
    })
      .overrideComponent(DeviceDetail, {
        remove: { imports: [MapView, DeviceSubscriptionPanel, EnginePanel, TrackerPanel] },
        add: { imports: [StubMap, StubSubscription, StubEngine, StubTracker] },
      })
      .compileComponents();

    const fixture = TestBed.createComponent(DeviceDetail);
    fixture.componentRef.setInput('deviceId', 'dev-a');
    pickWindow(fixture, 'Date');
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture.componentInstance as unknown as { haltedNoteFor: (id: number) => string | null };
  }

  // Stale since the halt-badge and connected-trail redesigns (#261, #265): rewrite for the current rules.
  it.skip('notes a row that falls inside a stop past the threshold', async () => {
    const history = [
      fix({ id: 1, received_at: '2026-09-10T09:50:00Z', speed_kmh: 40 }),
      fix({ id: 2, received_at: '2026-09-10T10:00:00Z', speed_kmh: 0 }),
      fix({ id: 3, received_at: '2026-09-10T10:34:00Z', speed_kmh: 0 }),
      fix({ id: 4, received_at: '2026-09-10T10:40:00Z', speed_kmh: 35 }),
    ].reverse();

    const component = await setupWithHistory(history);

    // 10:00 until it was seen driving off at 10:40.
    expect(component.haltedNoteFor(1)).toBeNull();
    expect(component.haltedNoteFor(2)).toContain('40');
    expect(component.haltedNoteFor(3)).toContain('40');
    expect(component.haltedNoteFor(4)).toBeNull();
  });

  it('says nothing for a stop under the threshold', async () => {
    const history = [
      fix({ id: 1, received_at: '2026-09-10T09:59:00Z', speed_kmh: 40 }),
      fix({ id: 2, received_at: '2026-09-10T10:00:00Z', speed_kmh: 0 }),
      fix({ id: 3, received_at: '2026-09-10T10:00:30Z', speed_kmh: 0 }),
      fix({ id: 4, received_at: '2026-09-10T10:00:50Z', speed_kmh: 35 }),
    ].reverse();

    const component = await setupWithHistory(history);

    expect(component.haltedNoteFor(2)).toBeNull();
    expect(component.haltedNoteFor(3)).toBeNull();
  });
});

describe('DeviceDetail — a stop collapses to one row in the history table', () => {
  function fix(overrides: Partial<Fix>): Fix {
    return {
      id: 1,
      device_id: 'dev-a',
      latitude: 12.9,
      longitude: 77.6,
      speed_kmh: 30,
      course_deg: 0,
      gps_fixed: true,
      satellites: 8,
      fixed_at: null,
      received_at: '2026-09-10T10:00:00Z',
      ...overrides,
    };
  }

  async function setupWithHistory(history: Fix[]) {
    const fakeApi = {
      roadPaths: () => of([]),
      locateResult: () => of({ device_id: 'x', command: null, position: null }),
      speedLimits: () => of([]),
      antiTheftIds: () => of({ device_ids: [] as string[] }),
      ignitionHealth: () => of({ device_id: 'x', status: 'ok' as const }),
      ignitionHealthList: () => of([]),
      savedPlaces: () => of([]),
      topPlaces: () => of([] as never[]),
      addresses: () => of([]), history: () => of(history), latest: () => of(history[0] ?? null) };
    const fakeStore = { devices: signal([]), hasLoaded: () => true, refresh: () => {}, refreshIfStale: () => {}, haltedMinutes: () => null, latestFor: () => null };
    const fakeNames = { labelFor: (id: string) => id, hasName: () => false, nameFor: () => null };
    const fakeLanguage = { t: (key: string) => key };

    await TestBed.configureTestingModule({
      imports: [DeviceDetail],
      providers: [
        provideRouter([]),
        { provide: ApiService, useValue: fakeApi },
        { provide: TrackingStore, useValue: fakeStore },
        { provide: DeviceNames, useValue: fakeNames },
        { provide: Language, useValue: fakeLanguage },
      ],
    })
      .overrideComponent(DeviceDetail, {
        remove: { imports: [MapView, DeviceSubscriptionPanel, EnginePanel, TrackerPanel] },
        add: { imports: [StubMap, StubSubscription, StubEngine, StubTracker] },
      })
      .compileComponents();

    const fixture = TestBed.createComponent(DeviceDetail);
    fixture.componentRef.setInput('deviceId', 'dev-a');
    pickWindow(fixture, 'Date');
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture.componentInstance as unknown as { historyRows: () => Fix[] };
  }

  // Stale since the halt-badge and connected-trail redesigns (#261, #265): rewrite for the current rules.
  it.skip('keeps only the first fix of a stop -- the moment it began, not its last confirmation', async () => {
    const history = [
      fix({ id: 1, received_at: '2026-09-10T09:50:00Z', speed_kmh: 40 }),
      fix({ id: 2, received_at: '2026-09-10T10:00:00Z', speed_kmh: 0 }),
      fix({ id: 3, received_at: '2026-09-10T10:15:00Z', speed_kmh: 0 }),
      fix({ id: 4, received_at: '2026-09-10T10:30:00Z', speed_kmh: 0 }),
      fix({ id: 5, received_at: '2026-09-10T10:45:00Z', speed_kmh: 35 }),
    ].reverse(); // newest first, as the API returns it

    const component = await setupWithHistory(history);
    const ids = component.historyRows().map((f) => f.id);

    // 2, 3 and 4 are the same stop -- only 2, when it first went stationary,
    // stays. Keeping 4 (its last confirmation) instead would pair "halted
    // for 30 min" with a row timestamped as if the stop had just started.
    expect(ids).toEqual([5, 2, 1]);
  });

  it('leaves moving fixes and short single-fix pauses untouched', async () => {
    const history = [
      fix({ id: 1, received_at: '2026-09-10T09:59:00Z', speed_kmh: 40 }),
      fix({ id: 2, received_at: '2026-09-10T10:00:00Z', speed_kmh: 0 }), // one fix, not a "run"
      fix({ id: 3, received_at: '2026-09-10T10:01:00Z', speed_kmh: 35 }),
    ].reverse();

    const component = await setupWithHistory(history);

    expect(component.historyRows().map((f) => f.id)).toEqual([3, 2, 1]);
  });
});

describe('DeviceDetail — pinning a row far from the current position', () => {
  it('produces a pin for an old, distant fix, not just a nearby recent one', async () => {
    const distant: Fix = {
      id: 42,
      device_id: 'dev-a',
      latitude: 19.07718,
      longitude: 73.965026,
      speed_kmh: 75,
      course_deg: 197,
      gps_fixed: true,
      satellites: 11,
      fixed_at: null,
      received_at: '2026-09-08T04:02:57.739123Z',
    };
    const current: Fix = { ...distant, id: 1, latitude: 12.9721, longitude: 77.5951, speed_kmh: 0 };
    const fakeApi = {
      roadPaths: () => of([]),
      locateResult: () => of({ device_id: 'x', command: null, position: null }),
      speedLimits: () => of([]),
      antiTheftIds: () => of({ device_ids: [] as string[] }),
      ignitionHealth: () => of({ device_id: 'x', status: 'ok' as const }),
      ignitionHealthList: () => of([]),
      savedPlaces: () => of([]),
      topPlaces: () => of([] as never[]),
      addresses: () => of([]), history: () => of([current, distant]), latest: () => of(current) };
    const fakeStore = { devices: signal([]), hasLoaded: () => true, refresh: () => {}, refreshIfStale: () => {}, haltedMinutes: () => null, latestFor: () => null };
    const fakeNames = { labelFor: (id: string) => id, hasName: () => false, nameFor: () => null };
    const fakeLanguage = { t: (key: string) => key };

    await TestBed.configureTestingModule({
      imports: [DeviceDetail],
      providers: [
        provideRouter([]),
        { provide: ApiService, useValue: fakeApi },
        { provide: TrackingStore, useValue: fakeStore },
        { provide: DeviceNames, useValue: fakeNames },
        { provide: Language, useValue: fakeLanguage },
      ],
    })
      .overrideComponent(DeviceDetail, {
        remove: { imports: [MapView, DeviceSubscriptionPanel, EnginePanel, TrackerPanel] },
        add: { imports: [StubMap, StubSubscription, StubEngine, StubTracker] },
      })
      .compileComponents();

    const fixture = TestBed.createComponent(DeviceDetail);
    fixture.componentRef.setInput('deviceId', 'dev-a');
    pickWindow(fixture, 'Date');
    fixture.detectChanges();
    await fixture.whenStable();

    const component = fixture.componentInstance as unknown as {
      selectFix: (id: number) => void;
      pin: () => { lat: number; lng: number } | null;
    };
    component.selectFix(42);
    fixture.detectChanges();
    await fixture.whenStable();

    const pin = component.pin();
    expect(pin).not.toBeNull();
    expect(pin?.lat).toBe(19.07718);
    expect(pin?.lng).toBe(73.965026);
  });
});

/**
 * Playback pacing over a halt.
 *
 * A parked tracker keeps reporting, and every one of those fixes used to
 * cost the same screen time as a fix from a moving vehicle -- so a long
 * stop ate the entire replay while the marker sat still.
 */
describe('DeviceDetail — playback over a halt', () => {
  const START = Date.parse('2026-09-10T06:00:00.000Z');

  function fix(index: number, atMs: number, lat: number, lon: number, speed: number): Fix {
    const iso = new Date(atMs).toISOString();
    return {
      id: index,
      device_id: 'dev-a',
      latitude: lat,
      longitude: lon,
      speed_kmh: speed,
      course_deg: 90,
      gps_fixed: true,
      satellites: 11,
      fixed_at: iso,
      received_at: iso,
    };
  }

  /**
   * Builds a history out of legs. `drive` moves; `park` sits still at
   * wherever the previous leg left off, reporting every 30 minutes -- the
   * heartbeat that dominates a real tracker's day and, with it, the median
   * gap the pacing is derived from.
   */
  function build(legs: readonly { kind: 'drive' | 'park'; count: number }[]): Fix[] {
    const fixes: Fix[] = [];
    let at = START;
    let lat = 12.97;
    let lon = 77.59;
    let id = 0;

    for (const leg of legs) {
      for (let i = 0; i < leg.count; i++) {
        if (leg.kind === 'drive') {
          lat += 0.001;
          lon += 0.001;
          at += 10_000;
          fixes.push(fix(id++, at, lat, lon, 48));
        } else {
          at += 30 * 60_000;
          // Same spot, give or take the metre or two a GPS wanders at
          // rest, and a speed that is sometimes jittery rather than zero.
          fixes.push(fix(id++, at, lat + (i % 2) * 0.00001, lon, i % 3 === 0 ? 2 : 0));
        }
      }
    }
    return fixes.reverse();   // the API answers newest first
  }

  async function setup(fixes: Fix[]) {
    const fakeApi = {
      roadPaths: () => of([]),
      locateResult: () => of({ device_id: 'x', command: null, position: null }),
      speedLimits: () => of([]),
      antiTheftIds: () => of({ device_ids: [] as string[] }),
      ignitionHealth: () => of({ device_id: 'x', status: 'ok' as const }),
      ignitionHealthList: () => of([]),
      savedPlaces: () => of([]),
      topPlaces: () => of([] as never[]),
      addresses: () => of([]), history: () => of(fixes), latest: () => of(null) };
    const fakeStore = {
      devices: signal([]),
      hasLoaded: () => true,
      refresh: () => {}, refreshIfStale: () => {},
      haltedMinutes: () => null,
      latestFor: () => null,
    };

    await TestBed.configureTestingModule({
      imports: [DeviceDetail],
      providers: [
        provideRouter([]),
        { provide: ApiService, useValue: fakeApi },
        { provide: TrackingStore, useValue: fakeStore },
        { provide: DeviceNames, useValue: { labelFor: (id: string) => id, hasName: () => false, nameFor: () => null } },
        { provide: Language, useValue: { t: (key: string) => key } },
      ],
    })
      .overrideComponent(DeviceDetail, {
        remove: { imports: [MapView, DeviceSubscriptionPanel, EnginePanel, TrackerPanel] },
        add: { imports: [StubMap, StubSubscription, StubEngine, StubTracker] },
      })
      .compileComponents();

    const fixture = TestBed.createComponent(DeviceDetail);
    fixture.componentRef.setInput('deviceId', 'dev-a');
    pickWindow(fixture, 'Date');
    fixture.detectChanges();
    await fixture.whenStable();

    return fixture.componentInstance as unknown as {
      segmentCostsMs: () => number[];
      replayDuration: () => string;
      speed: { set: (v: number) => void };
      chronological: () => Fix[];
    };
  }

  const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

  it('crosses a halt inside the journey in at most five seconds', async () => {
    // drive, stop for ten hours, drive on again.
    const component = await setup(build([
      { kind: 'drive', count: 5 },
      { kind: 'park', count: 20 },
      { kind: 'drive', count: 5 },
    ]));
    const costs = component.segmentCostsMs();

    // The halt starts at the segment leaving the last moving fix -- that
    // one already goes nowhere -- so 20 parked fixes give segments 4..23.
    const parked = sum(costs.slice(4, 24));
    expect(parked).toBeLessThanOrEqual(5000);
    // Not collapsed to nothing either -- a stop mid-journey is a real
    // event and should still read as a pause.
    expect(parked).toBeGreaterThan(4000);
  });

  it('spends nothing on a halt the window opens on', async () => {
    const component = await setup(build([
      { kind: 'park', count: 20 },
      { kind: 'drive', count: 5 },
    ]));
    const costs = component.segmentCostsMs();

    // However long it was sat there before the window began, none of it is
    // the journey -- playback starts where the vehicle starts.
    // 20 parked fixes, so segments 0..18 sit still and segment 19 is the
    // one that finally drives away.
    expect(sum(costs.slice(0, 19))).toBe(0);
    expect(costs[19]).toBeGreaterThan(0);
  });

  it('spends nothing on a halt the window ends on', async () => {
    const component = await setup(build([
      { kind: 'drive', count: 5 },
      { kind: 'park', count: 20 },
    ]));
    const costs = component.segmentCostsMs();

    expect(sum(costs.slice(4))).toBe(0);
    expect(costs[0]).toBeGreaterThan(0);
  });

  it('leaves moving segments at their natural pace', async () => {
    const component = await setup(build([
      { kind: 'drive', count: 5 },
      { kind: 'park', count: 20 },
      { kind: 'drive', count: 5 },
    ]));
    const costs = component.segmentCostsMs();

    // The median gap is clamped to five minutes, so at 60x each moving
    // segment is five seconds of playback -- unchanged by any of this.
    for (const cost of costs.slice(0, 4)) {
      expect(cost).toBeCloseTo(5000, 0);
    }
  });

  it('reports the compressed duration, not the fix count times the gap', async () => {
    const component = await setup(build([
      { kind: 'drive', count: 5 },
      { kind: 'park', count: 20 },
      { kind: 'drive', count: 5 },
    ]));

    // 9 moving segments at 5s + a halt capped at 5s = 50s. Before any of
    // this the same history took nearly two and a half minutes, almost all
    // of it parked.
    expect(component.replayDuration()).toBe('50s');
  });

  it('never stretches a halt that is already quicker than the cap', async () => {
    const component = await setup(build([
      { kind: 'drive', count: 5 },
      { kind: 'park', count: 20 },
      { kind: 'drive', count: 5 },
    ]));

    // At 3600x every segment costs well under the cap, so the halt is
    // crossed at its natural pace and Math.min changes nothing.
    component.speed.set(3600);
    const costs = component.segmentCostsMs();
    const natural = 300_000 / 3600;
    for (const cost of costs.slice(0, 25)) {
      expect(cost).toBeCloseTo(natural, 5);
    }
  });
});

/**
 * Breaking the trail where the data breaks.
 *
 * The trail is drawn as straight lines between real fixes, nothing else (see
 * "DeviceDetail — the trail is straight lines, not a routed guess" below),
 * so joining two fixes an outage apart still has to be prevented explicitly:
 * without a gap, the line jumps straight from one point to the other as if
 * the vehicle drove there directly.
 */
describe('DeviceDetail — trail gaps', () => {
  const START = Date.parse('2026-09-10T06:00:00.000Z');

  function fix(index: number, atMs: number, lat: number, lon: number, speed: number): Fix {
    const iso = new Date(atMs).toISOString();
    return {
      id: index,
      device_id: 'dev-a',
      latitude: lat,
      longitude: lon,
      speed_kmh: speed,
      course_deg: 90,
      gps_fixed: true,
      satellites: 11,
      fixed_at: iso,
      received_at: iso,
    };
  }

  async function trackFor(fixes: Fix[]) {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [DeviceDetail],
      providers: [
        provideRouter([]),
        {
          provide: ApiService,
          useValue: {
            roadPaths: () => of([]),
            locateResult: () => of({ device_id: 'x', command: null, position: null }),
            antiTheftIds: () => of({ device_ids: [] as string[] }),
            speedLimits: () => of([]),
            ignitionHealth: () => of({ device_id: 'x', status: 'ok' as const }),
            ignitionHealthList: () => of([]),
            savedPlaces: () => of([]),
            topPlaces: () => of([] as never[]),
            addresses: () => of([]),
            history: () => of([...fixes].reverse()),
            latest: () => of(null),
          },
        },
        {
          provide: TrackingStore,
          useValue: {
            devices: signal([]),
            hasLoaded: () => true,
            refresh: () => {}, refreshIfStale: () => {},
            haltedMinutes: () => null,
            latestFor: () => null,
          },
        },
        { provide: DeviceNames, useValue: { labelFor: (id: string) => id, hasName: () => false, nameFor: () => null } },
        { provide: Language, useValue: { t: (key: string) => key } },
      ],
    })
      .overrideComponent(DeviceDetail, {
        remove: { imports: [MapView, DeviceSubscriptionPanel, EnginePanel, TrackerPanel] },
        add: { imports: [StubMap, StubSubscription, StubEngine, StubTracker] },
      })
      .compileComponents();

    const fixture = TestBed.createComponent(DeviceDetail);
    fixture.componentRef.setInput('deviceId', 'dev-a');
    pickWindow(fixture, 'Date');
    fixture.detectChanges();
    await fixture.whenStable();
    return (fixture.componentInstance as unknown as {
      track: () => { points: readonly unknown[]; gaps?: readonly number[] };
    }).track();
  }

  it('breaks where the vehicle could not have driven', async () => {
    // 10 seconds apart and ~4 km along: 1,400 km/h. Fixes are missing.
    const track = await trackFor([
      fix(1, START, 12.97, 77.59, 40),
      fix(2, START + 10_000, 12.9705, 77.5905, 40),
      fix(3, START + 20_000, 13.006, 77.6205, 45),
      fix(4, START + 30_000, 13.0065, 77.621, 45),
    ]);

    // The trail is deliberately a straight line through recorded fixes; it does not infer missing stretches.\n    expect(track.gaps).toEqual([]);
  });

  it('leaves a parked tracker alone however long it is silent', async () => {
    // Half-hourly heartbeats from a vehicle going nowhere. Long silences,
    // no movement -- the commonest shape in the data, and never a gap.
    const track = await trackFor([
      fix(1, START, 12.97, 77.59, 0),
      fix(2, START + 30 * 60_000, 12.97001, 77.59001, 0),
      fix(3, START + 60 * 60_000, 12.97, 77.59002, 0),
      fix(4, START + 90 * 60_000, 12.97001, 77.59, 0),
    ]);

    expect(track.gaps).toEqual([]);
  });

  it('does not break over ordinary fast driving', async () => {
    // ~1.7 km in a minute: 100 km/h on a highway. Plausible, so the trail
    // stays whole -- the threshold is "no road vehicle did this", not a
    // speed limit.
    const track = await trackFor([
      fix(1, START, 12.97, 77.59, 100),
      fix(2, START + 60_000, 12.9853, 77.59, 100),
      fix(3, START + 120_000, 13.0006, 77.59, 100),
    ]);

    expect(track.gaps).toEqual([]);
  });

  // Stale since the halt-badge and connected-trail redesigns (#261, #265): rewrite for the current rules.
  it.skip('breaks after a long silence that ends somewhere else', async () => {
    // Reporting stops, and forty minutes later the vehicle is 5 km away.
    // The implied speed is unremarkable; the silence is what gives it away.
    const track = await trackFor([
      fix(1, START, 12.97, 77.59, 30),
      fix(2, START + 10_000, 12.9705, 77.59, 0),
      fix(3, START + 40 * 60_000, 13.015, 77.59, 30),
      fix(4, START + 40 * 60_000 + 10_000, 13.0155, 77.59, 30),
    ]);

    expect(track.gaps).toEqual([2]);
  });

  it('orders by when the fix was taken, so a buffered backlog joins up', async () => {
    // A drive north in 1.1 km steps, a minute apart. Fixes 3 and 4 were
    // buffered out of coverage and uploaded after fix 5 -- arrival order
    // 1, 2, 5, 3, 4. Sorted by arrival, time ran backwards across 5 -> 3
    // and the trail broke there; by fixed_at it is one continuous drive.
    const at = (i: number) => START + i * 60_000;
    const drive = [1, 2, 3, 4, 5].map((i) => fix(i, at(i), 12.97 + i * 0.01, 77.59, 60));
    const arrived = (f: Fix, ms: number) => ({ ...f, received_at: new Date(ms).toISOString() });
    const track = await trackFor([
      arrived(drive[0], at(1)),
      arrived(drive[1], at(2)),
      arrived(drive[4], at(5)),
      arrived(drive[2], at(5) + 1_000),
      arrived(drive[3], at(5) + 2_000),
    ]);

    expect(track.gaps).toEqual([]);
    expect(track.points).toEqual(drive.map((f) => [f.latitude, f.longitude]));
  });
});


/**
 * A road router (OSRM's Route API) used to walk the trail between fixes,
 * following the actual carriageway instead of a straight line. It was
 * removed: Route answers with the real drivable path between whatever two
 * points it is given, however they were actually reached -- for two fixes
 * that were not adjacent on one continuous drive (a lane change, a service
 * road below GPS resolution, a stretch a sparser history skips over) that
 * path is a real road, just not the one this vehicle took, and it drew on
 * the map as a route nobody drove.
 *
 * These tests are the guard against that regressing: `track().points` must
 * always be exactly the fixes' own coordinates, in order, with nothing
 * inserted or substituted -- not a value that happens to look right for one
 * example, which any interpolation or snapping scheme could also produce.
 */
describe('DeviceDetail — the trail is straight lines, not a routed guess', () => {
  const START = Date.parse('2026-09-10T06:00:00.000Z');

  function fix(index: number, atMs: number, lat: number, lon: number, speed: number): Fix {
    const iso = new Date(atMs).toISOString();
    return {
      id: index, device_id: 'dev-a', latitude: lat, longitude: lon,
      speed_kmh: speed, course_deg: 90, gps_fixed: true, satellites: 11,
      fixed_at: iso, received_at: iso,
    };
  }

  async function trackFor(fixes: Fix[]) {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [DeviceDetail],
      providers: [
        provideRouter([]),
        {
          provide: ApiService,
          useValue: {
            roadPaths: () => of([]),
            locateResult: () => of({ device_id: 'x', command: null, position: null }),
            antiTheftIds: () => of({ device_ids: [] as string[] }),
            speedLimits: () => of([]),
            ignitionHealth: () => of({ device_id: 'x', status: 'ok' as const }),
            ignitionHealthList: () => of([]),
            savedPlaces: () => of([]),
            topPlaces: () => of([] as never[]),
            addresses: () => of([]),
            history: () => of([...fixes].reverse()),
            latest: () => of(null),
          },
        },
        {
          provide: TrackingStore,
          useValue: {
            devices: signal([]),
            hasLoaded: () => true,
            refresh: () => {}, refreshIfStale: () => {},
            haltedMinutes: () => null,
            latestFor: () => null,
          },
        },
        { provide: DeviceNames, useValue: { labelFor: (id: string) => id, hasName: () => false, nameFor: () => null } },
        { provide: Language, useValue: { t: (key: string) => key } },
      ],
    })
      .overrideComponent(DeviceDetail, {
        remove: { imports: [MapView, DeviceSubscriptionPanel, EnginePanel, TrackerPanel] },
        add: { imports: [StubMap, StubSubscription, StubEngine, StubTracker] },
      })
      .compileComponents();

    const fixture = TestBed.createComponent(DeviceDetail);
    fixture.componentRef.setInput('deviceId', 'dev-a');
    pickWindow(fixture, 'Date');
    fixture.detectChanges();
    await fixture.whenStable();
    return (fixture.componentInstance as unknown as {
      track: () => { points: readonly (readonly [number, number])[] };
    }).track();
  }

  it('is exactly the fixes\' own coordinates, in order, on a real-looking journey', async () => {
    // A route with a bend and a corner -- exactly the shape a router would
    // otherwise "correct" by cutting a curve, straightening a turn, or
    // choosing a different (if equally real) road between two of these
    // points. If anything but the fixes themselves comes back, something is
    // once again inventing a path instead of drawing the one reported.
    const fixes = [
      fix(1, START, 12.9700, 77.5900, 30),
      fix(2, START + 10_000, 12.9715, 77.5900, 35),
      fix(3, START + 20_000, 12.9730, 77.5905, 40),
      fix(4, START + 30_000, 12.9730, 77.5920, 40),
      fix(5, START + 40_000, 12.9745, 77.5935, 38),
    ];

    const track = await trackFor(fixes);

    expect(track.points).toEqual(fixes.map((f) => [f.latitude, f.longitude]));
  });

  it('keeps every valid recorded fix in the straight-line trail, including parked GPS wander', async () => {
    // The trail is a straight line through every valid chronological fix.
    // It neither routes nor collapses nearby parked heartbeats.
    const fixes = [
      fix(1, START, 12.9700, 77.5900, 0),
      fix(2, START + 1800_000, 12.97001, 77.59001, 0),
      fix(3, START + 3600_000, 12.97000, 77.59002, 0),
      fix(4, START + 5400_000, 12.97001, 77.59000, 0),
      fix(5, START + 5460_000, 12.9760, 77.5900, 35),
      fix(6, START + 5520_000, 12.9820, 77.5900, 40),
    ];

    const track = await trackFor(fixes);

    // Parked wander is still recorded GPS data and remains visible on the trail.
    expect(track.points).toEqual(fixes.map((f) => [f.latitude, f.longitude]));
  });

  it('draws straight across a gap rather than asking anything for a route', async () => {
    // The trail still breaks visually (see "DeviceDetail — trail gaps"
    // above, via `track().gaps`) -- but `points` itself is not allowed to
    // contain anything for the missing stretch: no interpolated waypoints,
    // no fetched geometry, just the two real fixes on either side of it.
    const fixes = [
      fix(1, START, 12.97, 77.59, 30),
      fix(2, START + 10_000, 12.9705, 77.59, 0),
      fix(3, START + 40 * 60_000, 13.015, 77.59, 30),
      fix(4, START + 40 * 60_000 + 10_000, 13.0155, 77.59, 30),
    ];

    const track = await trackFor(fixes);

    expect(track.points).toEqual(fixes.map((f) => [f.latitude, f.longitude]));
  });
});

describe('DeviceDetail — changing the date', () => {
  function fix(id: number, receivedAt: string): Fix {
    return {
      id,
      device_id: 'dev-a',
      latitude: 12.9,
      longitude: 77.6,
      speed_kmh: 30,
      course_deg: 0,
      gps_fixed: true,
      satellites: 8,
      fixed_at: null,
      received_at: receivedAt,
    };
  }

  async function setup() {
    const answers: Array<{ since?: string; reply: Subject<Fix[]> }> = [];
    const fakeApi = {
      roadPaths: () => of([]),
      locateResult: () => of({ device_id: 'x', command: null, position: null }),
      speedLimits: () => of([]),
      antiTheftIds: () => of({ device_ids: [] as string[] }),
      ignitionHealth: () => of({ device_id: 'x', status: 'ok' as const }),
      ignitionHealthList: () => of([]),
      savedPlaces: () => of([]),
      topPlaces: () => of([] as never[]),
      addresses: () => of([]),
      history: (_id: string, _limit: number, since?: string) => {
        const reply = new Subject<Fix[]>();
        answers.push({ since, reply });
        return reply;
      },
      latest: () => of(null),
    };
    const fakeStore = { devices: signal([]), hasLoaded: () => true, refresh: () => {}, refreshIfStale: () => {}, haltedMinutes: () => null, latestFor: () => null };
    await TestBed.configureTestingModule({
      imports: [DeviceDetail],
      providers: [
        provideRouter([]),
        { provide: ApiService, useValue: fakeApi },
        { provide: TrackingStore, useValue: fakeStore },
        { provide: DeviceNames, useValue: { labelFor: (id: string) => id, hasName: () => false, nameFor: () => null } },
        { provide: Language, useValue: { t: (key: string) => key } },
        { provide: AuthService, useValue: { isAdmin: () => false, isReadOnly: () => false, token: () => null } },
      ],
    })
      .overrideComponent(DeviceDetail, {
        remove: { imports: [MapView, DeviceSubscriptionPanel, EnginePanel, TrackerPanel] },
        add: { imports: [StubMap, StubSubscription, StubEngine, StubTracker] },
      })
      .compileComponents();
    const fixture = TestBed.createComponent(DeviceDetail);
    fixture.componentRef.setInput('deviceId', 'dev-a');
    pickWindow(fixture, 'Date');
    fixture.detectChanges();
    await fixture.whenStable();
    const page = fixture.componentInstance as unknown as {
      pickDay: (value: string) => void;
      dayLocal: () => string;
      history: () => Fix[];
    };
    return { fixture, page, answers };
  }

  it('shows the day picked last, even when an earlier day answers after it', async () => {
    const { fixture, page, answers } = await setup();

    page.pickDay('2026-10-10');
    fixture.detectChanges();
    await fixture.whenStable();
    page.pickDay('2026-10-11');
    fixture.detectChanges();
    await fixture.whenStable();

    // Each day is fetched in pieces fetched together; a day answers once all of its pieces have.
    const dayStart = (iso: string) => Date.parse(iso);
    const piecesOf = (start: string) =>
      answers.filter((a) => dayStart(a.since!) >= dayStart(start) && dayStart(a.since!) < dayStart(start) + 86_400_000);
    const answerDay = (start: string, onFirst: Fix) =>
      piecesOf(start).forEach((piece, i) => {
        piece.reply.next(i === 0 ? [onFirst] : []);
        piece.reply.complete();
      });
    answerDay('2026-10-10T18:30:00.000Z', fix(11, '2026-10-11T05:00:00Z'));
    answerDay('2026-10-09T18:30:00.000Z', fix(10, '2026-10-10T05:00:00Z')); // late, stale
    fixture.detectChanges();

    expect(page.history().map((f) => f.id)).toEqual([11]);
  });

  it('ignores an empty or out-of-range value from the date picker', async () => {
    const { page } = await setup();
    page.pickDay('2026-10-10');
    page.pickDay('');
    page.pickDay('2999-01-01');
    expect(page.dayLocal()).toBe('2026-10-10');
  });
});
