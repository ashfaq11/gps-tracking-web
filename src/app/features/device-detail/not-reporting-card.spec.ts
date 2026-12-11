import { TestBed } from '@angular/core/testing';

import { Device, Fix } from '../../core/models';
import { NotReportingCard, notReportingReasons } from './not-reporting-card';

const NOW = Date.parse('2026-11-23T12:00:00Z');
const ago = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString();
const device = (extra: Partial<Device> = {}): Device => ({ device_id: 'd1', last_seen: ago(48), fix_count: 5, ...extra });
const fix = (extra: Partial<Fix> = {}): Fix => ({ latitude: 12.9, longitude: 77.6, gps_fixed: true, satellites: 8, ...extra }) as Fix;

describe('notReportingReasons', () => {
  it('says nothing while the vehicle is reporting', () => {
    expect(notReportingReasons(device({ last_seen: ago(0.01) }), fix(), NOW)).toEqual([]);
    expect(notReportingReasons(device({ last_seen: ago(0.5) }), fix(), NOW)).toEqual([]);
  });

  it('a tracker that never reported gets the first-install advice and no power line', () => {
    expect(notReportingReasons(device({ last_seen: null }), null, NOW)).toEqual(['notreporting.never']);
  });

  it('an offline tracker: check the wire and SIM', () => {
    expect(notReportingReasons(device(), fix(), NOW)).toEqual(['notreporting.power']);
  });

  it('a tracker silent for hours (not days) may only be parked', () => {
    expect(notReportingReasons(device({ last_seen: ago(5) }), fix(), NOW)).toEqual(['notreporting.parked', 'notreporting.power']);
  });

  it('collects every cause it can see', () => {
    const reasons = notReportingReasons(
      device({
        sim_expiry_date: '2026-11-01',
        subscription_status: 'expired',
        battery_level: 1,
        gsm_level: 0,
      }),
      fix({ gps_fixed: false, satellites: 2 }),
      NOW,
    );
    expect(reasons).toEqual([
      'notreporting.sim',
      'notreporting.subscription',
      'notreporting.noLock',
      'notreporting.battery',
      'notreporting.signal',
      'notreporting.power',
    ]);
  });

  it('a position with the lock flag cleared but 13 satellites in use is not a no-lock reason', () => {
    expect(notReportingReasons(device({}), fix({ gps_fixed: false, satellites: 13 }), NOW)).not.toContain('notreporting.noLock');
  });

  it('a SIM ending in the future is not a reason', () => {
    expect(notReportingReasons(device({ sim_expiry_date: '2027-01-01' }), fix(), NOW)).toEqual(['notreporting.power']);
  });
});

describe('NotReportingCard', () => {
  function render(d: Device | null) {
    TestBed.configureTestingModule({});
    const fixture = TestBed.createComponent(NotReportingCard);
    fixture.componentRef.setInput('device', d);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows nothing without a vehicle', () => {
    expect(render(null).querySelector('[data-testid="not-reporting"]')).toBeNull();
  });

  it('lists the reasons for a silent vehicle', () => {
    const el = render(device({ last_seen: new Date(Date.now() - 48 * 3_600_000).toISOString() }));
    expect(el.querySelector('[data-testid="not-reporting"]')).not.toBeNull();
    expect(el.querySelectorAll('li').length).toBe(1);
  });

  it('is collapsed by default and expands when its summary is activated', () => {
    const el = render(device());
    const disclosure = el.querySelector('details');
    expect(disclosure?.open).toBe(false);
    el.querySelector('summary')?.click();
    expect(disclosure?.open).toBe(true);
  });

  it('shows nothing for a vehicle that is reporting', () => {
    expect(render(device({ last_seen: new Date().toISOString() })).querySelector('[data-testid="not-reporting"]')).toBeNull();
  });
});
