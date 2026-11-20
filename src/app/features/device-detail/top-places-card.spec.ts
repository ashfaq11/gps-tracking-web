import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';

import { AddressService } from '../../core/address.service';
import { ApiService } from '../../core/api.service';
import { TopPlace } from '../../core/models';
import { TopPlaces } from './top-places-card';

const PLACE: TopPlace = {
  latitude: 12.97,
  longitude: 77.59,
  visits: 3,
  total_minutes: 380,
  longest_minutes: 125,
  last_visit: '2026-11-20T10:00:00Z',
};

describe('TopPlaces', () => {
  let calls: number[];
  let answer: () => ReturnType<ApiService['topPlaces']>;

  function create() {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: ApiService,
          useValue: {
            topPlaces: (_id: string, days: number) => {
              calls.push(days);
              return answer();
            },
          },
        },
        { provide: AddressService, useValue: { addressFor: () => 'Whitefield Main Rd, Bengaluru' } },
      ],
    });
    const fixture = TestBed.createComponent(TopPlaces);
    fixture.componentRef.setInput('deviceId', 'dev-a');
    fixture.detectChanges();
    return fixture;
  }

  beforeEach(() => {
    calls = [];
    answer = () => of([PLACE]);
  });

  it('lists the places with the address, the visit summary and a map link', () => {
    const fixture = create();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(calls).toEqual([14]);
    expect(text).toContain('1. Whitefield Main Rd, Bengaluru');
    expect(text).toContain('3 visits');
    expect(text).toContain('6h 20m');
    expect(text).toContain('2h 5m');
    const link = (fixture.nativeElement as HTMLElement).querySelector('a') as HTMLAnchorElement;
    expect(link.href).toContain('12.97,77.59');
  });

  it('asks again for another period', () => {
    const fixture = create();
    const chips = (fixture.nativeElement as HTMLElement).querySelectorAll('button.chip');
    (chips[2] as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(calls).toEqual([14, 30]);
  });

  it('says so when there are no halts', () => {
    answer = () => of([]);
    const fixture = create();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('No halts of 10+ minutes');
  });

  it('is not shown on an older backend (404)', () => {
    answer = () => throwError(() => new HttpErrorResponse({ status: 404 }));
    const fixture = create();
    expect((fixture.nativeElement as HTMLElement).querySelector('section')).toBeNull();
  });
});
