import { formatInterval } from './format';

describe('formatInterval', () => {
  it('says seconds, minutes and hours the way people do', () => {
    expect(formatInterval(10)).toBe('10 s');
    expect(formatInterval(90)).toBe('1 min 30 s');
    expect(formatInterval(300)).toBe('5 min');
    expect(formatInterval(3600)).toBe('1 h');
    expect(formatInterval(5400)).toBe('1 h 30 min');
    expect(formatInterval(0)).toBe('0 s');
  });
});
