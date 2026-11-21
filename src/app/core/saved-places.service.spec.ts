import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { ApiService } from './api.service';
import { SavedPlace } from './models';
import { SavedPlacesService, distanceMetres, nearestSavedPlace } from './saved-places.service';

function place(id: number, name: string, latitude: number, longitude: number, radius_m = 150): SavedPlace {
  return { id, name, latitude, longitude, radius_m, shared: false, owner_id: 1 };
}

describe('saved places matcher', () => {
  it('measures about 111 m for 0.001 degrees of latitude', () => {
    expect(Math.round(distanceMetres(12.9, 77.6, 12.901, 77.6))).toBe(111);
  });

  it('picks the place whose radius holds the position', () => {
    const home = place(1, 'Home', 12.97, 77.59);
    expect(nearestSavedPlace([home], 12.9705, 77.59)?.name).toBe('Home'); // ~55 m
    expect(nearestSavedPlace([home], 12.972, 77.59)).toBeNull(); // ~220 m, outside 150 m
  });

  it('uses each place\'s own radius and prefers the nearest of two that both hold it', () => {
    const wide = place(1, 'Yard', 12.97, 77.59, 500);
    const gate = place(2, 'Gate', 12.9702, 77.59, 50);
    expect(nearestSavedPlace([wide, gate], 12.9702, 77.59)?.name).toBe('Gate');
    expect(nearestSavedPlace([wide, gate], 12.973, 77.59)?.name).toBe('Yard');
  });

  it('finds nothing in an empty list', () => {
    expect(nearestSavedPlace([], 12.9, 77.6)).toBeNull();
  });
});

describe('SavedPlacesService loading', () => {
  it('does not write its signal while the caller (a template) is still running', async () => {
    const home = place(1, 'Home', 12.97, 77.59);
    // A response that arrives at once, as a cached or test response does.
    TestBed.configureTestingModule({ providers: [{ provide: ApiService, useValue: { savedPlaces: () => of([home]) } }] });
    const service = TestBed.inject(SavedPlacesService);

    service.ensureLoaded();
    expect(service.places()).toEqual([]); // not synchronously: that is what NG0600 forbids during rendering

    await Promise.resolve();
    expect(service.places()).toEqual([home]);
    expect(service.nameFor(12.9702, 77.59)).toBe('Home');
  });
});
