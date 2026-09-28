import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { ApiService } from '../../core/api.service';
import { Language } from '../../core/language.service';
import { TripReport } from '../../core/models';
import { DrivingSummary } from './driving-summary';

describe('DrivingSummary', () => {
  it('shows the last 24 hours as five headline figures', async () => {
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
    const span = Date.parse(calls[0].until) - Date.parse(calls[0].since);
    expect(span).toBe(24 * 3_600_000);

    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelectorAll('.kpi').length).toBe(5);
    expect(page.textContent).toContain('dash.drive.parked');
    expect(page.textContent).toContain('71');
    // Links to the full reports, which now live on their own page.
    expect(page.querySelector('a.all')?.getAttribute('href')).toBe('/reports');
  });
});
