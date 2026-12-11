import { Component, input, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { Dashboard } from './dashboard';
import { DrivingSummary } from './driving-summary';
import { MapView } from '../../shared/map/map';
import { FixesChart } from '../../shared/ui/fixes-chart';
import { DeviceName } from '../../shared/ui/device-name';
import { ApiService } from '../../core/api.service';
import { ApiCache } from '../../core/api-cache';
import { AuthService } from '../../core/auth.service';
import { TrackingStore } from '../../core/tracking-store';
import { DeviceNames } from '../../core/device-names.service';
import { DeviceIcons } from '../../core/device-icons.service';
import { Language } from '../../core/language.service';
import { TodayStatsStore } from '../../core/today-stats';
import { AiStore } from '../../core/ai-store';
import { Fix } from '../../core/models';

@Component({ selector: 'app-map', template: '', standalone: true })
class StubMap {
  readonly markers = input<unknown>([]);
  readonly loading = input(false);
  readonly selectedId = input<string | null>(null);
  readonly autoFit = input(true);
  readonly animateMoves = input(false);
  readonly markerScale = input(1);
}
@Component({ selector: 'app-driving-summary', template: '', standalone: true })
class StubSummary {
  readonly refreshKey = input(0);
}
@Component({ selector: 'app-fixes-chart', template: '', standalone: true })
class StubChart {
  readonly buckets = input<unknown>([]);
  readonly hours = input(24);
  readonly bucketMinutes = input(60);
}
@Component({ selector: 'app-device-name', template: '{{ deviceId() }}', standalone: true })
class StubName {
  readonly deviceId = input('');
}

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
function entry(id: string, lastSeenMin: number, speed: number) {
  const seen = minutesAgo(lastSeenMin);
  const latest = { id: 1, device_id: id, latitude: 16, longitude: 77, speed_kmh: speed, received_at: seen } as unknown as Fix;
  return { device: { device_id: id, last_seen: seen }, latest };
}

async function setup(km: number[]) {
  const fleet = signal([entry('car-a', 1, 42), entry('car-b', 30, 0), entry('car-c', 60 * 24 * 3, 0)]);
  let call = 0;
  await TestBed.configureTestingModule({
    imports: [Dashboard],
    providers: [
      provideRouter([]),
      {
        provide: TrackingStore,
        useValue: {
          fleet,
          positioned: fleet,
          devices: () => fleet().map((e) => e.device),
          statusCounts: () => ({ live: 1, idle: 1, stale: 0, offline: 1 }),
          summary: () => null,
          hasLoaded: () => true,
          loading: () => false,
          error: () => null,
          lastLoadedAt: () => null,
          refresh: () => {},
          refreshIfStale: () => {},
          haltedMinutes: (id: string) => (id === 'car-b' ? 80 : null),
        },
      },
      {
        provide: AuthService,
        useValue: { isAdmin: () => false, hasFeature: () => true, displayName: () => 'Ashfaq', userId: () => 42 },
      },
      { provide: ApiService, useValue: { tripReport: () => of({ totals: { distance_km: km[call++ % km.length] } }) } },
      { provide: ApiCache, useValue: { get: () => of([]), invalidate: () => {} } },
      { provide: DeviceNames, useValue: { labelFor: (id: string) => id } },
      { provide: DeviceIcons, useValue: { iconFor: () => 'car' } },
      { provide: TodayStatsStore, useValue: { get: () => null, load: () => {} } },
      { provide: AiStore, useValue: { enabled: () => true } },
      {
        provide: Language,
        useValue: { t: (k: string, p?: Record<string, string | number>) => (p ? `${k}:${Object.values(p).join(',')}` : k) },
      },
    ],
  })
    .overrideComponent(Dashboard, {
      remove: { imports: [MapView, DrivingSummary, FixesChart, DeviceName] },
      add: { imports: [StubMap, StubSummary, StubChart, StubName] },
    })
    .compileComponents();
  const fixture = TestBed.createComponent(Dashboard);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('Dashboard on phones and tablets', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('shows the fleet now ring, 7 days of distance, recently seen and GPS AI', async () => {
    const page = await setup([10, 20, 30, 40, 50, 60, 70]);

    expect(page.querySelector('.m-head h1')?.textContent).toContain('Welcome, Ashfaq');
    expect(page.querySelector('.ring-total b')?.textContent).toBe('3');
    expect(page.querySelectorAll('.ring .arc')).toHaveLength(3);
    const legend = [...page.querySelectorAll('.ring-legend li b')].map((b) => b.textContent);
    expect(legend).toEqual(['1', '1', '0', '1']);

    const bars = page.querySelectorAll('.m-week .bar-col');
    expect(bars).toHaveLength(7);
    expect(bars[6].classList).toContain('today');
    expect(bars[6].querySelector('.bar-km')?.textContent).toBe('70');
    expect((bars[6].querySelector('.bar') as HTMLElement).style.height).toBe('90px');

    const rows = [...page.querySelectorAll('.m-recent li')].map((li) => li.textContent ?? '');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toContain('car-a');
    expect(rows[0]).toContain('dash.strip.moving · 42 km/h');
    expect(rows[1]).toContain('native.halted.for:1h 20m');
    expect(rows[2]).toContain('status.offline');

    expect(page.querySelector('a.m-ai')?.getAttribute('href')).toBe('/map?ai=1');
  });
});
