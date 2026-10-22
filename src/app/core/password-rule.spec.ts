import { isStrongPassword } from './password-rule';

describe('isStrongPassword', () => {
  it('wants eight characters mixing upper and lower case, a digit and a symbol', () => {
    expect(isStrongPassword('Strong-pass1')).toBe(true);
    expect(isStrongPassword('Sh-or1')).toBe(false); // too short
    expect(isStrongPassword('all-lower-case-1')).toBe(false);
    expect(isStrongPassword('ALL-UPPER-CASE-1')).toBe(false);
    expect(isStrongPassword('No-digits-here')).toBe(false);
    expect(isStrongPassword('NoSymbols123')).toBe(false);
  });
});
