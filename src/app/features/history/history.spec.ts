import { Component, input, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { History, haltPoints, timelineRow } from './history';
import { MapView } from '../../shared/map/map';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { TrackingStore } from '../../core/tracking-store';
import { DeviceNames } from '../../core/device-names.service';
import { DeviceIcons } from '../../core/device-icons.service';
import { Language } from '../../core/language.service';
import { DayTimeline, Fix } from '../../core/models';

@Component({ selector: 'app-map', template: '', standalone: true })
class StubMap {
  readonly markers = input<unknown>([]);
  readonly loading = input(false);
  readonly track = input<unknown>(null);
  readonly points = input<unknown>([]);
  readonly tripEnds = input(false);
  readonly autoFit = input(true);
}

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

function entry(id: string, lastSeenMin: number) {
  const seen = minutesAgo(lastSeenMin);
  const latest = { id: 1, device_id: id, latitude: 16.2, longitude: 77.35, received_at: seen } as unknown as Fix;
  return { device: { device_id: id, last_seen: seen }, latest };
}

const timeline = (id: string): DayTimeline => ({
  device_id: id,
  distance_km: 42.5,
  running_minutes: 95,
  halt_count: 1,
  max_speed_kmh: 61,
  entries: [
    { kind: 'trip', start: '2026-12-11T03:30:00Z', end: '2026-12-11T04:10:00Z', distance_km: 42.5, max_speed_kmh: 61 },
    { kind: 'halt', start: '2026-12-11T04:10:00Z', end: '2026-12-11T06:00:00Z', ongoing: true },
  ],
});

async function setup() {
  localStorage.removeItem('history.vehicle');
  const fleet = signal([entry('car-old', 300), entry('car-new', 1)]);
  const timelineCalls: string[] = [];
  await TestBed.configureTestingModule({
    imports: [History],
    providers: [
      provideRouter([]),
      {
        provide: TrackingStore,
        useValue: { fleet, hasLoaded: () => true, refreshIfStale: () => {}, latestFor: () => null },
      },
      { provide: AuthService, useValue: { userId: () => 7 } },
      { provide: DeviceNames, useValue: { labelFor: (id: string) => id } },
      { provide: DeviceIcons, useValue: { iconFor: () => 'car' } },
      {
        provide: Language,
        useValue: {
          t: (k: string, p?: Record<string, string | number>) => (p ? `${k}:${Object.values(p).join(',')}` : k),
        },
      },
      {
        provide: ApiService,
        useValue: {
          tripReport: () =>
            of({ devices: [{ device_id: 'car-new', distance_km: 30 }, { device_id: 'car-old', distance_km: 0 }] }),
          dayTimeline: (id: string) => {
            timelineCalls.push(id);
            return of(timeline(id));
          },
          history: () => of([]),
          speedLimits: () => of([]),
        },
      },
    ],
  })
    .overrideComponent(History, { remove: { imports: [MapView] }, add: { imports: [StubMap] } })
    .compileComponents();
  const fixture = TestBed.createComponent(History);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return { fixture, page: fixture.nativeElement as HTMLElement, timelineCalls };
}

describe('History', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('opens on the most recently seen vehicle with its week, figures and timeline', async () => {
    const { page } = await setup();
    const chips = page.querySelectorAll('.chip');
    expect(chips).toHaveLength(2);
    expect(chips[0].textContent).toContain('car-new');
    expect(chips[0].classList).toContain('on');

    const cells = page.querySelectorAll('.cell');
    expect(cells).toHaveLength(7);
    expect(cells[6].classList).toContain('on');
    expect(cells[6].querySelector('.cell-km')?.textContent?.trim()).toBe('30');

    const figures = [...page.querySelectorAll('.fig dd')].map((d) => d.textContent?.trim());
    expect(figures).toEqual(['42.5 km', expect.any(String), '1', '61 km/h']);

    const rows = page.querySelectorAll('.rows li');
    expect(rows).toHaveLength(2);
    expect(rows[0].classList).toContain('trip');
    expect(rows[1].textContent).toContain('native.history.ongoing');

    const replay = page.querySelector<HTMLAnchorElement>('a.replay');
    expect(replay?.getAttribute('href')).toMatch(/^\/devices\/car-new\?day=\d{4}-\d{2}-\d{2}$/);
  });

  it('switches vehicle and day', async () => {
    const { fixture, page, timelineCalls } = await setup();
    page.querySelectorAll<HTMLButtonElement>('.chip')[1].click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(timelineCalls.at(-1)).toBe('car-old');
    expect(localStorage.getItem('history.vehicle')).toBe('car-old');
    expect(page.querySelectorAll('.cell')[6].querySelector('.cell-km')?.textContent?.trim()).toBe('–');

    const cells = page.querySelectorAll<HTMLButtonElement>('.cell');
    cells[2].click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(page.querySelectorAll('.cell')[2].classList).toContain('on');
    const replay = page.querySelector<HTMLAnchorElement>('a.replay')?.getAttribute('href') ?? '';
    expect(replay).toContain('/devices/car-old');
  });

  it('reads a halt to the end of the day as ending a minute before midnight', () => {
    const dayEnd = Date.parse('2026-12-10T18:30:00Z');
    const row = timelineRow(
      { kind: 'halt', start: '2026-12-10T18:00:00Z', end: '2026-12-10T18:30:00Z' },
      dayEnd,
      (k, p) => (p ? `${k}:${Object.values(p).join(',')}` : k),
    );
    expect(row.trip).toBe(false);
    expect(row.title).toBe('native.history.halt:29m');
  });

  describe('haltPoints', () => {
    const at = (iso: string, lat: number, speed: number, id: number) =>
      ({ id, device_id: 'car', latitude: lat, longitude: 77.35, speed_kmh: speed, received_at: iso }) as unknown as Fix;
    const since = Date.parse('2026-12-10T18:30:00Z');
    const end = Date.parse('2026-12-11T18:30:00Z');

    it('puts a P on every stop of a minute or more, each in its own place', () => {
      const fixes = [
        at('2026-12-11T03:00:00Z', 16.2, 40, 1),
        at('2026-12-11T03:10:00Z', 16.21, 0, 2), // parked 2 minutes
        at('2026-12-11T03:12:00Z', 16.21, 30, 3),
        at('2026-12-11T04:00:00Z', 16.25, 0, 4), // parked 45 minutes
        at('2026-12-11T04:45:00Z', 16.25, 35, 5),
        at('2026-12-11T05:00:00Z', 16.3, 0, 6), // stood 30 seconds: no P
        at('2026-12-11T05:00:30Z', 16.3, 30, 7),
        at('2026-12-11T06:00:00Z', 16.4, 40, 8),
      ];
      const points = haltPoints(fixes, since, end);
      expect(points.map((p) => p.haltedMinutes)).toEqual([2, 45]);
      expect(points.every((p) => p.halted && p.haltedCount == null)).toBe(true);
    });

    it('draws stops at the same spot as one P with their count and total', () => {
      const fixes = [
        at('2026-12-11T03:00:00Z', 16.2, 0, 1),
        at('2026-12-11T03:05:00Z', 16.2, 0, 2),
        at('2026-12-11T03:06:00Z', 16.2, 20, 3),
        at('2026-12-11T04:00:00Z', 16.2, 0, 4),
        at('2026-12-11T04:10:00Z', 16.2, 0, 5),
        at('2026-12-11T04:11:00Z', 16.2, 20, 6),
        at('2026-12-11T05:00:00Z', 16.5, 40, 7),
      ];
      const points = haltPoints(fixes, since, end);
      expect(points).toHaveLength(1);
      expect(points[0].haltedCount).toBe(2);
    });
  });
});
