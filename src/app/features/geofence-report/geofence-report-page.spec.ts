import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { ApiService } from '../../core/api.service';
import { DeviceIcons } from '../../core/device-icons.service';
import { DeviceNames } from '../../core/device-names.service';
import { Language } from '../../core/language.service';
import { GeofenceReport } from '../../core/models';
import { TrackingStore } from '../../core/tracking-store';
import { GeofenceReportPage } from './geofence-report-page';

function report(entries: number): GeofenceReport {
  return {
    since: '2026-10-01T18:30:00Z',
    until: '2026-10-02T18:29:59Z',
    totals: { geofences: 1, entries, exits: 0, alerts: 0, vehicles: 1 },
    geofences: [],
    truncated: false,
  };
}

describe('Geofence report page filters', () => {
  let reportCalls: { geofenceId?: number; deviceId?: string }[];

  async function setup() {
    reportCalls = [];
    const fakeApi = {
      geofences: () => of([]),
      geofenceReport: (_since: string, _until: string, filter = {}) => {
        reportCalls.push(filter);
        return of(report(reportCalls.length));
      },
      geofenceEvents: () => of([]),
    };
    await TestBed.configureTestingModule({
      imports: [GeofenceReportPage],
      providers: [
        provideRouter([]),
        { provide: ApiService, useValue: fakeApi },
        {
          provide: TrackingStore,
          useValue: {
            devices: signal([{ device_id: 'dev-a' }, { device_id: 'dev-b' }]),
            refreshIfStale: () => {},
          },
        },
        { provide: DeviceNames, useValue: { labelFor: (id: string) => id } },
        { provide: DeviceIcons, useValue: { iconFor: () => 'car' } },
        { provide: Language, useValue: { t: (key: string) => key, lang: () => 'en' } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(GeofenceReportPage);
    // Crossings is the tab with the summary; Manage is the default.
    (fixture.componentInstance as unknown as { tab: { set(v: string): void } }).tab.set(
      'crossings',
    );
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture;
  }

  it('asks for the summary with the chosen vehicle and geofence, not just the timeline', async () => {
    const fixture = await setup();
    const page = fixture.componentInstance as unknown as {
      deviceId: { set(v: string | null): void };
      geofenceId: { set(v: number | null): void };
      report: () => GeofenceReport | null;
    };
    expect(reportCalls.at(-1)).toEqual({ geofenceId: undefined, deviceId: undefined });

    page.deviceId.set('dev-b');
    fixture.detectChanges();
    await fixture.whenStable();
    expect(reportCalls.at(-1)).toEqual({ geofenceId: undefined, deviceId: 'dev-b' });

    page.geofenceId.set(7);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(reportCalls.at(-1)).toEqual({ geofenceId: 7, deviceId: 'dev-b' });

    // Back to everything: the unfiltered summary again (from the cache --
    // the first answer), not the filtered one left showing.
    page.deviceId.set(null);
    page.geofenceId.set(null);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(page.report()?.totals.entries).toBe(1);
  });
});
