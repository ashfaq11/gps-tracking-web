import { Component, input, output, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject, of } from 'rxjs';

import { LiveMap } from './live-map';
import { MapView } from '../../shared/map/map';
import { AskAi } from '../../shared/ui/ask-ai';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { TrackingStore } from '../../core/tracking-store';
import { DeviceNames } from '../../core/device-names.service';
import { DeviceIcons } from '../../core/device-icons.service';
import { Language } from '../../core/language.service';
import { LiveSocket } from '../../core/live-socket.service';
import { AiStore } from '../../core/ai-store';
import { AddressService } from '../../core/address.service';
import { TodayStatsStore } from '../../core/today-stats';
import { Fix } from '../../core/models';

@Component({ selector: 'app-map', template: '', standalone: true })
class StubMap {
  readonly markers = input<unknown>([]);
  readonly loading = input(false);
  readonly track = input<unknown>(null);
  readonly trails = input<unknown>([]);
  readonly selectedId = input<string | null>(null);
  readonly follow = input(false);
  readonly rotateToHeading = input(false);
  readonly autoFit = input(false);
  readonly animateMoves = input(false);
  readonly geofences = input<unknown>([]);
  readonly markerClick = output<string>();
}

@Component({ selector: 'app-ask-ai', template: '', standalone: true })
class StubAskAi {}

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

function entry(id: string, lastSeenMin: number) {
  const seen = minutesAgo(lastSeenMin);
  const latest = {
    id: 1,
    device_id: id,
    latitude: 16.2,
    longitude: 77.35,
    speed_kmh: 42,
    gps_fixed: true,
    recorded_at: seen,
    received_at: seen,
  } as unknown as Fix;
  return { device: { device_id: id, last_seen: seen, ignition: true, ignition_changed_at: null }, latest };
}

async function setup(admin = true) {
  const positioned = signal([entry('car-a', 1), entry('car-b', 2), entry('car-c', 60 * 24 * 3)]);
  await TestBed.configureTestingModule({
    imports: [LiveMap],
    providers: [
      provideRouter([]),
      {
        provide: TrackingStore,
        useValue: {
          positioned,
          fleet: positioned,
          statusCounts: () => ({ live: 2, idle: 0, stale: 0, offline: 1 }),
          hasLoaded: () => true,
          loading: () => false,
          error: () => null,
          lastLoadedAt: () => null,
          refresh: () => {},
          refreshIfStale: () => {},
          haltedMinutes: () => null,
          isLivePosition: () => true,
        },
      },
      { provide: AuthService, useValue: { isAdmin: () => admin, isReadOnly: () => false, canUseGeofences: () => false } },
      {
        provide: DeviceNames,
        useValue: { labelFor: (id: string) => id, hasName: () => false, nameFor: () => null, matches: (id: string, q: string) => id.includes(q) },
      },
      { provide: DeviceIcons, useValue: { iconFor: () => 'car' } },
      { provide: Language, useValue: { t: (key: string) => key, lang: () => 'en' } },
      { provide: LiveSocket, useValue: { setFocus: () => {}, fixes$: new Subject<Fix>() } },
      { provide: AiStore, useValue: { enabled: () => false } },
      { provide: AddressService, useValue: { addressFor: () => 'Station Road, Raichur' } },
      { provide: TodayStatsStore, useValue: { get: () => ({ distance: '86 km', topSpeed: '74 km/h', gpsSignal: '100%' }), load: () => {} } },
      { provide: ApiService, useValue: { geofences: () => of([]) } },
    ],
  })
    .overrideComponent(LiveMap, {
      remove: { imports: [MapView, AskAi] },
      add: { imports: [StubMap, StubAskAi] },
    })
    .compileComponents();
  const fixture = TestBed.createComponent(LiveMap);
  fixture.detectChanges();
  await fixture.whenStable();
  return { fixture, page: fixture.nativeElement as HTMLElement };
}

describe('LiveMap on phones and tablets', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('shows a card per vehicle and narrows them with the status chips', async () => {
    const { fixture, page } = await setup();
    const cards = () => page.querySelectorAll('.m-cards .m-card');
    expect(cards()).toHaveLength(3);

    const chips = [...page.querySelectorAll<HTMLButtonElement>('.m-chip')];
    expect(chips.map((c) => c.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      'map.filter.all 3',
      'status.live 2',
      'status.idle 0',
      'status.stale 0',
      'status.offline 1',
    ]);

    chips[4].click();
    fixture.detectChanges();
    expect(chips[4].getAttribute('aria-pressed')).toBe('true');
    expect(cards()).toHaveLength(1);
  });

  it('gives a non-admin no status chips', async () => {
    const { page } = await setup(false);
    expect(page.querySelector('.m-chips')).toBeNull();
    expect(page.querySelectorAll('.m-cards .m-card')).toHaveLength(3);
  });

  it('swaps the cards for a sheet with the address, today and Open, History, Directions', async () => {
    const { fixture, page } = await setup();
    page.querySelector<HTMLButtonElement>('.m-cards .m-card')!.click();
    fixture.detectChanges();

    expect(page.querySelector('.m-cards')).toBeNull();
    const sheet = page.querySelector('.vehicle-card')!;
    expect(sheet.querySelector('.vc-address')?.textContent).toContain('Station Road, Raichur');
    expect(sheet.querySelector('.vc-figs')?.textContent).toContain('86 km');
    const links = [...sheet.querySelectorAll<HTMLAnchorElement>('.vc-actions a')];
    expect(links.map((a) => a.textContent?.trim())).toEqual(['map.open', 'nav.history', 'devices.directions']);
    expect(links[1].getAttribute('href')).toMatch(/^\/devices\/car-a\?day=\d{4}-\d{2}-\d{2}$/);
    expect(links[2].getAttribute('href')).toContain('google.com/maps/dir/?api=1&destination=16.200000,77.350000');
  });
});
