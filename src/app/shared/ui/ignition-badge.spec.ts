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

  it('shows on in the live colour, with how long it has been on', () => {
    const ninetyMinAgo = new Date(Date.now() - 90 * 60_000).toISOString();
    const badge = render(true, ninetyMinAgo).querySelector('.badge');

    expect(badge?.textContent?.trim()).toBe('Ignition on · 1h 30m');
    expect(badge?.classList).toContain('status-live');
    expect(badge?.getAttribute('title')).toMatch(/^Since /);
  });

  it('shows off in the offline colour', () => {
    const badge = render(false).querySelector('.badge');

    expect(badge?.textContent?.trim()).toBe('Ignition off');
    expect(badge?.classList).toContain('status-offline');
    expect(badge?.hasAttribute('title')).toBe(false);
  });

  it('renders nothing when ignition was never reported, rather than implying off', () => {
    expect(render(null).querySelector('.badge')).toBeNull();
    expect(render(undefined).querySelector('.badge')).toBeNull();
  });
});
