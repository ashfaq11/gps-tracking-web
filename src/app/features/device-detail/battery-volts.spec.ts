import { describe, expect, it } from 'vitest';
import { batteryVoltsState } from './device-detail';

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
});
