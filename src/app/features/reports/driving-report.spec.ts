import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';

import { ApiFailure } from '../../core/api-error.interceptor';

import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { DeviceIcons } from '../../core/device-icons.service';
import { DeviceNames } from '../../core/device-names.service';
import { DrivingReport } from '../../core/models';
import { DrivingReportCard } from './driving-report';
import { ReportVehicle } from './report-vehicle';

const REPORT: DrivingReport = {
  since: '2026-10-03T18:30:00Z',
  until: '2026-10-04T06:00:00Z',
  speed_limit_kmh: 80,
  devices: [
    {
      device_id: 'dev-a',
      score: 62,
      distance_km: 25.4,
      driving_minutes: 25,
      max_speed_kmh: 112,
      overspeed_minutes: 4,
      night_minutes: 0,
      sudden_stops: 3,
      sudden_starts: 0,
      idle_minutes: 0.4,
      events: [{ kind: 'overspeed', at: '2026-10-04T05:00:00Z', minutes: 4, max_speed_kmh: 112 }],
    },
    {
      device_id: 'dev-b',
      score: null,
      distance_km: 0.2,
      driving_minutes: 1,
      max_speed_kmh: 20,
      overspeed_minutes: 0,
      night_minutes: 0,
      sudden_stops: 0,
      sudden_starts: 0,
      idle_minutes: null,
      events: [],
    },
  ],
};

describe('DrivingReportCard', () => {
  let drivingReport: ReturnType<typeof vi.fn>;
  const vehicleFilter = { picked: signal<string | null>(null) };
  beforeEach(() => vehicleFilter.picked.set(null));

  async function render() {
    drivingReport = vi.fn().mockReturnValue(of(REPORT));
    await TestBed.configureTestingModule({
      imports: [DrivingReportCard],
      providers: [
        provideRouter([]),
        { provide: ApiService, useValue: { drivingReport } },
        { provide: DeviceNames, useValue: { labelFor: (id: string) => `Truck ${id}` } },
        { provide: DeviceIcons, useValue: { iconFor: () => 'car' } },
        // Not the real service: it restores whatever session an earlier spec left in localStorage,
        // and an admin session there decides whether a missing report is hidden.
        { provide: AuthService, useValue: { isAdmin: () => false } },
        // The page's vehicle filter, with no vehicle picked unless a test sets one.
        { provide: ReportVehicle, useValue: vehicleFilter },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(DrivingReportCard);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  it('shows each vehicle with its score and what cost it points', async () => {
    const fixture = await render();
    const [scored, unscored] = fixture.nativeElement.querySelectorAll('.vehicles > li');

    expect(scored.querySelector('.score').textContent.trim()).toBe('62');
    expect(scored.querySelector('.score').classList).toContain('fair');
    expect(scored.querySelector('.factors').textContent).toContain('Overspeed');
    expect(scored.querySelector('.factors').textContent).toContain('Sudden stops');
    expect(scored.querySelector('.events').textContent).toContain('112 km/h');
    // Every figure is listed, zero or not; only the costly ones are marked.
    const figures = [...scored.querySelectorAll('.factors li')].map((li: Element) => ({
      text: li.textContent?.replace(/\s+/g, ' ').trim(),
      hit: li.classList.contains('hit'),
    }));
    expect(figures.length).toBe(7);
    expect(figures).toContainEqual({ text: 'Night driving0m', hit: false });
    expect(figures).toContainEqual({ text: 'Sudden stops3', hit: true });
    expect(figures).toContainEqual({ text: 'Idling<1m', hit: false });

    expect(unscored.querySelector('.score').textContent.trim()).toBe('--');
    expect(unscored.textContent).toContain('Not enough driving');
    // No ignition history is unknown, not zero.
    expect(unscored.querySelector('.factors').textContent).toContain('--');
  });

  it('is not shown to a customer when the server has no driving report yet', async () => {
    drivingReport = vi
      .fn()
      .mockReturnValue(throwError(() => new ApiFailure('Not Found', 404)));
    await TestBed.configureTestingModule({
      imports: [DrivingReportCard],
      providers: [
        provideRouter([]),
        { provide: ApiService, useValue: { drivingReport } },
        { provide: DeviceNames, useValue: { labelFor: (id: string) => id } },
        { provide: DeviceIcons, useValue: { iconFor: () => 'car' } },
        // Not the real service: it restores whatever session an earlier spec left in localStorage,
        // and an admin session there decides whether a missing report is hidden.
        { provide: AuthService, useValue: { isAdmin: () => false } },
        { provide: ReportVehicle, useValue: vehicleFilter },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(DrivingReportCard);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.classList).toContain('absent');
  });

  it('asks again with the new speed limit when it is changed', async () => {
    const fixture = await render();
    expect(drivingReport.mock.calls[0][2]).toBe(80);

    const select: HTMLSelectElement = fixture.nativeElement.querySelector('select');
    select.value = '100';
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();

    expect(drivingReport.mock.calls.at(-1)?.[2]).toBe(100);
  });
  it('shows only the vehicle picked on the Reports page', async () => {
    vehicleFilter.picked.set('dev-b');
    const fixture = await render();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Truck dev-b');
    expect(text).not.toContain('Truck dev-a');
  });
});
