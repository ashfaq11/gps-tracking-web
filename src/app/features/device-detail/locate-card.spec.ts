import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';

import { ApiFailure } from '../../core/api-error.interceptor';
import { ApiService } from '../../core/api.service';
import { Language } from '../../core/language.service';
import { DeviceCommand, LocateResult } from '../../core/models';
import { LocateCard, isWaiting } from './locate-card';

function command(overrides: Partial<DeviceCommand> = {}): DeviceCommand {
  return {
    id: 7,
    device_id: 'dev-a',
    action: 'locate',
    command: 'WHERE#',
    status: 'queued',
    requested_by: 'admin',
    requested_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 300_000).toISOString(),
    sent_at: null,
    completed_at: null,
    reply: null,
    error: null,
    ...overrides,
  };
}

describe('LocateCard', () => {
  let result: LocateResult;
  let sent: string[];
  let failWith: unknown;

  async function setup() {
    sent = [];
    const fakeApi = {
      locateResult: () => (failWith ? throwError(() => failWith) : of(result)),
      locateDevice: (id: string) => {
        sent.push(id);
        return of(command());
      },
    };
    await TestBed.configureTestingModule({
      imports: [LocateCard],
      providers: [
        { provide: ApiService, useValue: fakeApi },
        { provide: Language, useValue: { t: (key: string) => key, lang: () => 'en' } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(LocateCard);
    fixture.componentRef.setInput('deviceId', 'dev-a');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  beforeEach(() => {
    failWith = undefined;
    result = { device_id: 'dev-a', command: null, position: null };
  });

  const el = (f: { nativeElement: HTMLElement }) => f.nativeElement;

  it('sends WHERE# and shows it waiting', async () => {
    const f = await setup();
    (el(f).querySelector('[data-testid="locate-send"]') as HTMLButtonElement).click();
    f.detectChanges();
    expect(sent).toEqual(['dev-a']);
    expect(el(f).textContent).toContain('engine.status.queued');
    expect((el(f).querySelector('[data-testid="locate-send"]') as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows the position the tracker answered with', async () => {
    result = {
      device_id: 'dev-a',
      command: command({ status: 'confirmed', completed_at: new Date().toISOString(), reply: 'Lat:N16.3,Lon:E80.4' }),
      position: { latitude: 16.3, longitude: 80.4, speed_kmh: 0, course_deg: 0, fixed_at: null, gps_fixed: false },
    };
    const f = await setup();
    const found = el(f).querySelector('[data-testid="locate-found"]');
    expect(found?.querySelector('a')?.getAttribute('href')).toContain('query=16.300000,80.400000');
    expect(found?.textContent).toContain('locate.noFix');
  });

  it('offers Show on map once there is an answer, and nothing opens by itself on load', async () => {
    result = {
      device_id: 'dev-a',
      command: command({ status: 'confirmed', completed_at: new Date().toISOString(), reply: 'Lat:N16.3,Lon:E80.4' }),
      position: { latitude: 16.3, longitude: 80.4, speed_kmh: 0, course_deg: 0, fixed_at: null, gps_fixed: true },
    };
    const f = await setup();
    expect(el(f).querySelector('[data-testid="locate-show"]')).not.toBeNull();
    expect(el(f).querySelector('[data-testid="locate-map-dialog"]')).toBeNull();
  });

  it('shows the server\'s reason when asking is refused', async () => {
    const f = await setup();
    const api = TestBed.inject(ApiService) as unknown as { locateDevice: () => unknown };
    api.locateDevice = () => throwError(() => new ApiFailure('You asked this vehicle several times just now.', 429));
    (el(f).querySelector('[data-testid="locate-send"]') as HTMLButtonElement).click();
    f.detectChanges();
    expect(el(f).querySelector('[role="alert"]')?.textContent).toContain('several times');
  });

  it('says so when the answer holds no position', async () => {
    result = {
      device_id: 'dev-a',
      command: command({ status: 'failed', error: 'no_position', reply: 'Searching GPS' }),
      position: null,
    };
    const f = await setup();
    expect(el(f).textContent).toContain('locate.noPosition');
    expect(el(f).querySelector('.reply')?.textContent).toContain('Searching GPS');
  });

  it('hides itself on a server without WHERE#', async () => {
    failWith = new ApiFailure('Not Found', 404);
    const f = await setup();
    expect(el(f).querySelector('[data-testid="locate-card"]')).toBeNull();
  });

  it('isWaiting covers queued and sent only', () => {
    expect(isWaiting(null)).toBe(false);
    expect(isWaiting({ device_id: 'x', command: command({ status: 'sent' }), position: null })).toBe(true);
    expect(isWaiting({ device_id: 'x', command: command({ status: 'expired' }), position: null })).toBe(false);
  });
});
