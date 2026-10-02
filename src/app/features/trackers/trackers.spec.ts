import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';

import { ApiFailure } from '../../core/api-error.interceptor';
import { ApiService } from '../../core/api.service';
import { DeviceNames } from '../../core/device-names.service';
import { Language } from '../../core/language.service';
import { AllowedTracker, LoginAttempt } from '../../core/models';
import { Trackers } from './trackers';

const NOW = new Date().toISOString();

function allowed(device_id: string, source: AllowedTracker['source'] = 'existing'): AllowedTracker {
  return { device_id, added_at: NOW, added_by: null, source };
}

function attempt(device_id: string): LoginAttempt {
  return { device_id, first_seen: NOW, last_seen: NOW, attempts: 3, last_peer: '10.0.0.1:4000' };
}

describe('Trackers page', () => {
  let calls: string[];

  async function setup(api: Partial<Record<string, unknown>> = {}) {
    calls = [];
    const fakeApi = {
      allowedTrackers: () => of([allowed('111111111111111'), allowed('222222222222222', 'owner')]),
      trackerAttempts: () => of([attempt('999999999999999')]),
      allowTracker: (id: string) => {
        calls.push(`allow ${id}`);
        return of(allowed(id, 'admin'));
      },
      removeTracker: (id: string) => {
        calls.push(`remove ${id}`);
        return of(undefined);
      },
      dismissTrackerAttempt: (id: string) => {
        calls.push(`dismiss ${id}`);
        return of(undefined);
      },
      trackerSettings: () => of({ auto_approve: false, changed_at: null, changed_by: null }),
      setTrackerAutoApprove: (on: boolean) => {
        calls.push(`auto ${on}`);
        return of({ auto_approve: on, changed_at: '2026-10-02T05:00:00Z', changed_by: 'admin' });
      },
      ...api,
    };
    await TestBed.configureTestingModule({
      imports: [Trackers],
      providers: [
        { provide: ApiService, useValue: fakeApi },
        { provide: Language, useValue: { t: (key: string) => key, lang: () => 'en' } },
        {
          provide: DeviceNames,
          useValue: { hasName: () => false, labelFor: (id: string) => id, matches: () => false },
        },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(Trackers);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  function click(
    fixture: { nativeElement: HTMLElement; detectChanges(): void },
    text: string,
    index = 0,
  ) {
    const buttons = [...fixture.nativeElement.querySelectorAll('button')].filter(
      (b) => b.textContent?.trim() === text,
    ) as HTMLButtonElement[];
    buttons[index].click();
    fixture.detectChanges();
  }

  it('lists trackers waiting for approval and approved ones', async () => {
    const fixture = await setup();
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('999999999999999');
    expect(text).toContain('10.0.0.1:4000');
    expect(text).toContain('trackers.source.owner');
    expect(fixture.nativeElement.querySelectorAll('tbody tr').length).toBe(3);
  });

  it('approving moves a tracker from waiting to approved', async () => {
    const fixture = await setup();
    click(fixture, 'trackers.approve');
    expect(calls).toEqual(['allow 999999999999999']);
    expect(fixture.nativeElement.textContent).toContain('trackers.waitingNone');
    expect(fixture.nativeElement.textContent).toContain('trackers.source.admin');
  });

  it('dismissing removes it from the waiting list only', async () => {
    const fixture = await setup();
    click(fixture, 'trackers.dismiss');
    expect(calls).toEqual(['dismiss 999999999999999']);
    expect(fixture.nativeElement.textContent).not.toContain('999999999999999');
  });

  it('removing asks once, then removes on the second click', async () => {
    const fixture = await setup();
    click(fixture, 'trackers.remove');
    expect(calls).toEqual([]);
    click(fixture, 'trackers.removeConfirm');
    expect(calls).toEqual(['remove 111111111111111']);
    expect(fixture.nativeElement.textContent).not.toContain('111111111111111');
  });

  it('adds a tracker by IMEI, digits only', async () => {
    const fixture = await setup();
    const input = fixture.nativeElement.querySelector('input[name="newImei"]') as HTMLInputElement;
    const add = () =>
      [...fixture.nativeElement.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === 'trackers.add',
      ) as HTMLButtonElement;
    input.value = 'abc';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(add().disabled).toBe(true);
    input.value = '868120303372449';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    add().click();
    fixture.detectChanges();
    expect(calls).toEqual(['allow 868120303372449']);
  });

  it('holds new trackers by default, and switches to auto-approve on one click', async () => {
    const fixture = await setup();
    const radio = (text: string) =>
      [...fixture.nativeElement.querySelectorAll('[role="radio"]')].find(
        (b) => b.textContent?.trim() === text,
      ) as HTMLButtonElement;
    expect(radio('trackers.mode.hold').getAttribute('aria-checked')).toBe('true');
    expect(fixture.nativeElement.textContent).toContain('trackers.mode.holdHint');

    radio('trackers.mode.auto').click();
    fixture.detectChanges();
    expect(calls).toEqual(['auto true']);
    expect(radio('trackers.mode.auto').getAttribute('aria-checked')).toBe('true');
    expect(fixture.nativeElement.textContent).toContain('trackers.mode.autoHint');

    // Clicking the mode already on sends nothing.
    radio('trackers.mode.auto').click();
    expect(calls).toEqual(['auto true']);
  });

  it('still shows both lists on an API without the setting', async () => {
    const fixture = await setup({
      trackerSettings: () => throwError(() => new ApiFailure('Not Found', 404)),
    });
    expect(fixture.nativeElement.querySelector('[role="radio"]')).toBeNull();
    expect(fixture.nativeElement.querySelectorAll('tbody tr').length).toBe(3);
  });

  it('says the API needs updating on a server without the allowlist', async () => {
    const fixture = await setup({
      allowedTrackers: () => throwError(() => new ApiFailure('Not Found', 404)),
    });
    expect(fixture.nativeElement.textContent).toContain('trackers.unavailable');
    expect(fixture.nativeElement.querySelector('table')).toBeNull();
  });
});
