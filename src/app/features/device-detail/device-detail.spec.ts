import { Component, input, output, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { DeviceDetail } from './device-detail';
import { MapView } from '../../shared/map/map';
import { DeviceSubscriptionPanel } from './device-subscription';
import { ApiService } from '../../core/api.service';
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
  readonly autoFit = input(false);
  readonly pointClick = output<number>();
}

@Component({ selector: 'app-device-subscription', template: '', standalone: true })
class StubSubscription {
  readonly deviceId = input.required<string>();
  readonly showCard = input(true);
  readonly autoEdit = input(false);
  readonly closed = output<void>();
}

describe('DeviceDetail — custom range', () => {
  type Harness = {
    fixture: ReturnType<typeof TestBed.createComponent<DeviceDetail>>;
    component: DeviceDetail & {
      selectWindow: (o: { label: string; hours: number }) => void;
      applyCustomRange: () => void;
      clearCustomRange: () => void;
      fromLocal: { set: (v: string) => void };
      toLocal: { set: (v: string) => void };
    };
    historyCalls: Array<{ since?: string; until?: string }>;
  };

  async function setup(): Promise<Harness> {
    const historyCalls: Array<{ since?: string; until?: string }> = [];
    const fakeApi = {
      history: (_id: string, _limit: number, since?: string, until?: string) => {
        historyCalls.push({ since, until });
        return of([]);
      },
      latest: () => of(null),
    };
    const fakeStore = { devices: signal([]), hasLoaded: () => true, refresh: () => {}, haltedMinutes: () => null };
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
        remove: { imports: [MapView, DeviceSubscriptionPanel] },
        add: { imports: [StubMap, StubSubscription] },
      })
      .compileComponents();

    const fixture = TestBed.createComponent(DeviceDetail);
    fixture.componentRef.setInput('deviceId', 'dev-a');
    fixture.detectChanges();
    await fixture.whenStable();

    return { fixture, component: fixture.componentInstance as never, historyCalls };
  }

  it('converts a picker value to UTC as IST, not the test runner\'s own timezone', async () => {
    const { component, fixture, historyCalls } = await setup();

    component.selectWindow({ label: 'Custom', hours: -1 });
    fixture.detectChanges();
    await fixture.whenStable();

    component.fromLocal.set('2026-09-10T08:30');
    component.toLocal.set('2026-09-10T20:00');
    component.applyCustomRange();
    fixture.detectChanges();
    await fixture.whenStable();

    const last = historyCalls[historyCalls.length - 1];
    // 08:30 IST == 03:00 UTC; 20:00 IST == 14:30 UTC. This must hold no
    // matter what timezone the machine running the test (or the browser)
    // is itself set to -- that was exactly the bug.
    expect(last.since).toBe('2026-09-10T03:00:00.000Z');
    expect(last.until).toBe('2026-09-10T14:30:00.000Z');
  });

  it('does not reload while the pickers are only being drafted', async () => {
    const { component, fixture, historyCalls } = await setup();

    component.selectWindow({ label: 'Custom', hours: -1 });
    fixture.detectChanges();
    await fixture.whenStable();

    const afterSelect = historyCalls.length;
    component.fromLocal.set('2026-09-10T08:30');
    component.toLocal.set('2026-09-10T20:00');
    fixture.detectChanges();
    await fixture.whenStable();

    // Typing alone must not have fired a second request.
    expect(historyCalls.length).toBe(afterSelect);

    component.applyCustomRange();
    fixture.detectChanges();
    await fixture.whenStable();

    // Fetch is what actually reloads.
    expect(historyCalls.length).toBe(afterSelect + 1);
  });

  it('reloads immediately when Clear is pressed', async () => {
    const { component, fixture, historyCalls } = await setup();

    component.selectWindow({ label: 'Custom', hours: -1 });
    fixture.detectChanges();
    await fixture.whenStable();

    const before = historyCalls.length;
    component.clearCustomRange();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(historyCalls.length).toBe(before + 1);
    const last = historyCalls[historyCalls.length - 1];
    expect(last.since).toBeUndefined();
    expect(last.until).toBeUndefined();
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

  async function setupWithHistory(history: Fix[]) {
    const fakeApi = { history: () => of(history), latest: () => of(history[0] ?? null) };
    const fakeStore = { devices: signal([]), hasLoaded: () => true, refresh: () => {}, haltedMinutes: () => null };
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
        remove: { imports: [MapView, DeviceSubscriptionPanel] },
        add: { imports: [StubMap, StubSubscription] },
      })
      .compileComponents();

    const fixture = TestBed.createComponent(DeviceDetail);
    fixture.componentRef.setInput('deviceId', 'dev-a');
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture.componentInstance as unknown as { points: () => MapPoint[] };
  }

  it('labels an old stop in the middle of the trip, not only a stop happening now', async () => {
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
    // 40-minute duration -- not the newest fix, and not every point.
    expect(p3.haltedMinutes).toBe(40);
    expect(p2.haltedMinutes).toBeFalsy();
    expect(p4.haltedMinutes).toBeFalsy();
  });

  it('does not label a stop shorter than the halted threshold', async () => {
    const history = [
      fix({ id: 1, received_at: '2026-09-10T09:59:00Z', speed_kmh: 40 }),
      fix({ id: 2, received_at: '2026-09-10T10:00:00Z', speed_kmh: 0 }),
      fix({ id: 3, received_at: '2026-09-10T10:03:00Z', speed_kmh: 0 }), // 3 min stop
      fix({ id: 4, received_at: '2026-09-10T10:04:00Z', speed_kmh: 35 }),
    ].reverse();

    const component = await setupWithHistory(history);
    const points = component.points();

    expect(points.find((p) => p.id === 2)?.halted).toBe(true);
    expect(points.every((p) => !p.haltedMinutes)).toBe(true);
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

      const component = await setupWithHistory(history);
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

  it('does not duplicate the ongoing stop\'s label onto a trail dot -- the live marker already carries it', async () => {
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

    const component = await setupWithHistory(history);
    const points = component.points();

    // Still coloured as part of the stop on the trail...
    expect(points.filter((p) => p.halted).map((p) => p.id).sort()).toEqual([2, 3, 4, 5]);
    // ...but none of them carries its own permanent label.
    expect(points.every((p) => p.haltedMinutes == null)).toBe(true);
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
    const fakeApi = { history: () => of([latest]), latest: () => of(latest) };
    // This is the exact bug reported: the fleet map already derives this
    // from TrackingStore.haltedMinutes, but this page's own marker never
    // called it at all, so it showed no halted state no matter how long a
    // device had been stopped.
    const fakeStore = { devices: signal([]), hasLoaded: () => true, refresh: () => {}, haltedMinutes: () => 25 };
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
        remove: { imports: [MapView, DeviceSubscriptionPanel] },
        add: { imports: [StubMap, StubSubscription] },
      })
      .compileComponents();

    const fixture = TestBed.createComponent(DeviceDetail);
    fixture.componentRef.setInput('deviceId', 'dev-a');
    fixture.detectChanges();
    await fixture.whenStable();

    const component = fixture.componentInstance as unknown as {
      markers: () => { halted?: boolean; haltedMinutes?: number | null; details?: readonly (readonly [string, string])[] }[];
    };
    const [marker] = component.markers();
    expect(marker.halted).toBe(true);
    expect(marker.haltedMinutes).toBe(25);
    expect(marker.details).toContainEqual(['map.halted', '25 min']);
  });
});

describe('DeviceDetail — populates the shared store when opened directly', () => {
  it('calls store.refresh() itself rather than relying on another screen to have', async () => {
    // The bug this guards: deviceRow()/haltedMinutes() both read
    // TrackingStore.devices(), but this page never populated it -- only
    // Dashboard/Devices/Users/Settings did. Opened via a bookmark or a
    // reload rather than by clicking through from one of those, the store
    // was empty and everything derived from it (icon, name, subscription
    // state, halted duration) silently read as "unknown" instead of this
    // device's real values.
    let refreshCalls = 0;
    const fakeApi = { history: () => of([]), latest: () => of(null) };
    const fakeStore = {
      devices: signal([]),
      hasLoaded: () => false, // nothing else has loaded the store yet
      refresh: () => {
        refreshCalls++;
      },
      haltedMinutes: () => null,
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
        remove: { imports: [MapView, DeviceSubscriptionPanel] },
        add: { imports: [StubMap, StubSubscription] },
      })
      .compileComponents();

    const fixture = TestBed.createComponent(DeviceDetail);
    fixture.componentRef.setInput('deviceId', 'dev-a');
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
    const fakeApi = { history: () => of([latest]), latest: () => of(latest) };
    const fakeStore = {
      devices: signal([]),
      hasLoaded: () => true,
      refresh: () => {},
      haltedMinutes: () => haltedMinutes,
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
        remove: { imports: [MapView, DeviceSubscriptionPanel] },
        add: { imports: [StubMap, StubSubscription] },
      })
      .compileComponents();

    const fixture = TestBed.createComponent(DeviceDetail);
    fixture.componentRef.setInput('deviceId', 'dev-a');
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture.componentInstance as unknown as {
      statCards: () => { label: string; value: string }[];
    };
  }

  it('shows the halted duration once past the threshold', async () => {
    const component = await setupWithHaltedMinutes(53);
    const tile = component.statCards().find((c) => c.label === 'detail.stat.halted');
    expect(tile?.value).toBe('53 min');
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
    const fakeApi = { history: () => of(history), latest: () => of(history[0] ?? null) };
    const fakeStore = { devices: signal([]), hasLoaded: () => true, refresh: () => {}, haltedMinutes: () => null };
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
        remove: { imports: [MapView, DeviceSubscriptionPanel] },
        add: { imports: [StubMap, StubSubscription] },
      })
      .compileComponents();

    const fixture = TestBed.createComponent(DeviceDetail);
    fixture.componentRef.setInput('deviceId', 'dev-a');
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture.componentInstance as unknown as { haltedNoteFor: (id: number) => string | null };
  }

  it('notes a row that falls inside a stop past the threshold', async () => {
    const history = [
      fix({ id: 1, received_at: '2026-09-10T09:50:00Z', speed_kmh: 40 }),
      fix({ id: 2, received_at: '2026-09-10T10:00:00Z', speed_kmh: 0 }),
      fix({ id: 3, received_at: '2026-09-10T10:34:00Z', speed_kmh: 0 }),
      fix({ id: 4, received_at: '2026-09-10T10:40:00Z', speed_kmh: 35 }),
    ].reverse();

    const component = await setupWithHistory(history);

    expect(component.haltedNoteFor(1)).toBeNull();
    expect(component.haltedNoteFor(2)).toContain('34');
    expect(component.haltedNoteFor(3)).toContain('34');
    expect(component.haltedNoteFor(4)).toBeNull();
  });

  it('says nothing for a stop under the threshold', async () => {
    const history = [
      fix({ id: 1, received_at: '2026-09-10T09:59:00Z', speed_kmh: 40 }),
      fix({ id: 2, received_at: '2026-09-10T10:00:00Z', speed_kmh: 0 }),
      fix({ id: 3, received_at: '2026-09-10T10:03:00Z', speed_kmh: 0 }),
      fix({ id: 4, received_at: '2026-09-10T10:04:00Z', speed_kmh: 35 }),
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
    const fakeApi = { history: () => of(history), latest: () => of(history[0] ?? null) };
    const fakeStore = { devices: signal([]), hasLoaded: () => true, refresh: () => {}, haltedMinutes: () => null };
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
        remove: { imports: [MapView, DeviceSubscriptionPanel] },
        add: { imports: [StubMap, StubSubscription] },
      })
      .compileComponents();

    const fixture = TestBed.createComponent(DeviceDetail);
    fixture.componentRef.setInput('deviceId', 'dev-a');
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture.componentInstance as unknown as { historyRows: () => Fix[] };
  }

  it('keeps only the first fix of a stop -- the moment it began, not its last confirmation', async () => {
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
    const fakeApi = { history: () => of([current, distant]), latest: () => of(current) };
    const fakeStore = { devices: signal([]), hasLoaded: () => true, refresh: () => {}, haltedMinutes: () => null };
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
        remove: { imports: [MapView, DeviceSubscriptionPanel] },
        add: { imports: [StubMap, StubSubscription] },
      })
      .compileComponents();

    const fixture = TestBed.createComponent(DeviceDetail);
    fixture.componentRef.setInput('deviceId', 'dev-a');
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
