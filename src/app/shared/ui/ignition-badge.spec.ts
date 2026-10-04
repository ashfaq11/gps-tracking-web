import { TestBed } from '@angular/core/testing';

import { IgnitionBadge } from './ignition-badge';

describe('IgnitionBadge', () => {
  function render(ignition: boolean | null | undefined, changedAt: string | null = null) {
    TestBed.resetTestingModule();
    const fixture = TestBed.createComponent(IgnitionBadge);
    fixture.componentRef.setInput('ignition', ignition);
    fixture.componentRef.setInput('changedAt', changedAt);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows a symbol and On in the live colour, with how long in the tooltip', () => {
    const ninetyMinAgo = new Date(Date.now() - 90 * 60_000).toISOString();
    const badge = render(true, ninetyMinAgo).querySelector('.badge');

    expect(badge?.textContent?.trim()).toBe('On');
    expect(badge?.querySelector('svg')).not.toBeNull();
    expect(badge?.classList).toContain('status-live');
    expect(badge?.getAttribute('aria-label')).toBe('Ignition on');
    expect(badge?.getAttribute('title')).toMatch(/^Ignition on · 1h 30m · Since /);
  });

  it('shows off in the offline colour', () => {
    const badge = render(false).querySelector('.badge');

    expect(badge?.textContent?.trim()).toBe('Off');
    expect(badge?.classList).toContain('status-offline');
    expect(badge?.getAttribute('title')).toBe('Ignition off');
  });

  it('renders nothing when ignition was never reported, rather than implying off', () => {
    expect(render(null).querySelector('.badge')).toBeNull();
    expect(render(undefined).querySelector('.badge')).toBeNull();
  });
});
