import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { ApiService } from '../../core/api.service';
import { Language } from '../../core/language.service';
import { SecretCodeLocation } from '../../core/models';
import { MapView } from '../../shared/map/map';
import { Track } from './track';

@Component({ selector: 'app-map', template: '', standalone: true })
class FakeMap {
  readonly markers = input<unknown>();
  readonly selectedId = input<unknown>();
  readonly follow = input<unknown>();
  readonly rotateToHeading = input<unknown>();
  readonly animateMoves = input<unknown>();
  readonly autoFit = input<unknown>();
  readonly zoom = input<unknown>();
  readonly lastSeen = input<unknown>();
}

const LOCATION: SecretCodeLocation = {
  device_id: '868120303372449',
  name: 'KA01 AB 1234',
  icon: 'van',
  latitude: 13.03,
  longitude: 77.523,
  speed_kmh: 32,
  course_deg: 80,
  gps_fixed: true,
  satellites: 11,
  received_at: new Date().toISOString(),
};

describe('Track (shared link)', () => {
  it('shows the vehicle as soon as the link opens, not after the first refresh', async () => {
    vi.useFakeTimers();
    const calls: string[] = [];
    await TestBed.configureTestingModule({
      imports: [Track],
      providers: [
        provideRouter([]),
        {
          provide: ApiService,
          useValue: {
            publicLocationBySecretCode: (code: string) => {
              calls.push(code);
              return of(LOCATION);
            },
          },
        },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: convertToParamMap({ code: 'ACE-1234' }) } },
        },
        { provide: Language, useValue: { t: (key: string) => key, lang: () => 'en' } },
      ],
    })
      .overrideComponent(Track, { remove: { imports: [MapView] }, add: { imports: [FakeMap] } })
      .compileComponents();

    const fixture = TestBed.createComponent(Track);
    fixture.detectChanges();

    expect(calls).toEqual(['ACE-1234']);
    expect(fixture.nativeElement.textContent).toContain('KA01 AB 1234');
    expect(fixture.nativeElement.textContent).not.toContain('track.loading');
    vi.useRealTimers();
  });
});
