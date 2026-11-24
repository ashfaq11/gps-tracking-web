import { describe, expect, it } from 'vitest';
import { batteryBars, batteryVoltsState } from '../../core/format';

describe('batteryVoltsState', () => {
  it('reads a 12 V battery: charging, good, low, weak', () => {
    expect(batteryVoltsState(13.8)).toBe('charging');
    expect(batteryVoltsState(12.8)).toBe('good');
    expect(batteryVoltsState(12.0)).toBe('low');
    expect(batteryVoltsState(11.2)).toBe('weak');
  });

  it('judges a 24 V truck battery at half', () => {
    expect(batteryVoltsState(27.6)).toBe('charging');
    expect(batteryVoltsState(25.2)).toBe('good');
  });

  it('gives icons the voltage when there is one, else the level', () => {
    expect(batteryBars({ power_volts: 12.9, battery_level: null })).toBe(5);
    expect(batteryBars({ power_volts: 11.0, battery_level: 6 })).toBe(1);
    expect(batteryBars({ battery_level: 4 })).toBe(4);
    expect(batteryBars({})).toBeNull();
  });
});
