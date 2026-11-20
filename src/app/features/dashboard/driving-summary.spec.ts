import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { ApiService } from '../../core/api.service';
import { Language } from '../../core/language.service';
import { TripReport } from '../../core/models';
import { DrivingSummary } from './driving-summary';

describe('DrivingSummary', () => {
  it('shows today since midnight IST as five headline figures', async () => {
    // Only the clock is frozen: 10:00 UTC is 15:30 in India, so today began at 18:30 UTC the day before.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-20T10:00:00Z'));
    const calls: Array<{ since: string; until: string }> = [];
    const report = {
      since: '',
      until: '',
      halt_threshold_minutes: 10,
      totals: {
        devices: 3,
        distance_km: 42.5,
        max_speed_kmh: 71,
        running_minutes: 95,
        halt_count: 2,
        halt_minutes: 38,
      },
      devices: [],
    } as unknown as TripReport;
    const fakeApi = {
      tripReport: (since: string, until: string) => {
        calls.push({ since, until });
        return of(report);
      },
    };
    await TestBed.configureTestingModule({
      imports: [DrivingSummary],
      providers: [
        provideRouter([]),
        { provide: ApiService, useValue: fakeApi },
        { provide: Language, useValue: { t: (key: string) => key, lang: () => 'en' } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(DrivingSummary);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(calls.length).toBe(1);
    expect(calls[0].since).toBe('2026-11-19T18:30:00.000Z');
    expect(calls[0].until).toBe('2026-11-20T10:00:00.000Z');

    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelectorAll('.kpi').length).toBe(5);
    expect(page.textContent).toContain('dash.drive.parked');
    expect(page.textContent).toContain('71');
    // Links to the full reports, which now live on their own page.
    expect(page.querySelector('a.all')?.getAttribute('href')).toBe('/reports');
  });

  afterEach(() => vi.useRealTimers());
});
