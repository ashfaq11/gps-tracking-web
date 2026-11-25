import { TestBed } from '@angular/core/testing';

import { TrackingStore } from '../../core/tracking-store';
import { ReportVehicle } from './report-vehicle';

describe('ReportVehicle', () => {
  function setup(ids: string[]) {
    TestBed.configureTestingModule({
      providers: [
        { provide: TrackingStore, useValue: { fleet: () => ids.map((id) => ({ device: { device_id: id } })) } },
      ],
    });
    return TestBed.inject(ReportVehicle);
  }

  it('is the whole fleet until a vehicle is chosen', () => {
    expect(setup(['a', 'b']).picked()).toBeNull();
  });

  it('reads the chosen vehicle while it is in the fleet', () => {
    const rv = setup(['a', 'b']);
    rv.chosen.set('b');
    expect(rv.picked()).toBe('b');
  });

  it('falls back to the whole fleet when the vehicle is gone', () => {
    const rv = setup(['a']);
    rv.chosen.set('zzz');
    expect(rv.picked()).toBeNull();
  });
});
