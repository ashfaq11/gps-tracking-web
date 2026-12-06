import { TestBed } from '@angular/core/testing';

import { Theme } from './theme.service';

describe('Theme', () => {
  beforeEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-theme-preset');
    document.documentElement.removeAttribute('data-accent');
  });

  it('defaults to following the system', () => {
    expect(TestBed.inject(Theme).preference()).toBe('system');
  });

  it('cycles light -> dark -> system', () => {
    const theme = TestBed.inject(Theme);
    theme.preference.set('light');

    theme.next();
    expect(theme.preference()).toBe('dark');
    theme.next();
    expect(theme.preference()).toBe('system');
    theme.next();
    expect(theme.preference()).toBe('light');
  });

  it('resolves an explicit choice regardless of the system setting', () => {
    const theme = TestBed.inject(Theme);
    theme.preference.set('dark');
    expect(theme.resolved()).toBe('dark');
    theme.preference.set('light');
    expect(theme.resolved()).toBe('light');
  });

  it('writes the choice to the root element, and removes it for system', () => {
    const theme = TestBed.inject(Theme);
    theme.preference.set('dark');
    TestBed.tick();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');

    // 'system' must clear the attribute so the stylesheet's
    // prefers-color-scheme rules take over again.
    theme.preference.set('system');
    TestBed.tick();
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });

  it('offers ten named theme presets', () => {
    const theme = TestBed.inject(Theme);
    expect(theme.presets.length).toBe(10);
    expect(theme.presets.map((preset) => preset.value)).toContain('catppuccin-mocha');
  });

  it('applies and persists a selected preset and its preferred color scheme', () => {
    const theme = TestBed.inject(Theme);
    theme.setPreset('dracula');
    TestBed.tick();

    expect(theme.preset()).toBe('dracula');
    expect(theme.preference()).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme-preset')).toBe('dracula');
    expect(localStorage.getItem('gps.theme.preset')).toBe('dracula');
  });

  it('ignores unknown preset ids', () => {
    const theme = TestBed.inject(Theme);
    const before = theme.preset();
    theme.setPreset('not-a-theme');
    expect(theme.preset()).toBe(before);
  });
});
