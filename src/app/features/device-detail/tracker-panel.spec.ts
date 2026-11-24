import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { of, throwError } from 'rxjs';

import { ApiFailure } from '../../core/api-error.interceptor';
import { ApiService } from '../../core/api.service';
import { Language } from '../../core/language.service';
import { DeviceCommand, TrackerState } from '../../core/models';
import { TrackerPanel, maskCenter } from './tracker-panel';

function command(overrides: Partial<DeviceCommand> = {}): DeviceCommand {
  return {
    id: 1,
    device_id: 'dev-a',
    action: 'center',
    command: 'CENTER,A,919876543210#',
    status: 'queued',
    requested_by: 'admin',
    requested_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 300_000).toISOString(),
    sent_at: null,
    completed_at: null,
    reply: null,
    error: null,
    ...overrides,
  } as DeviceCommand;
}

describe('TrackerPanel security', () => {
  afterEach(() => TestBed.inject(MatDialog).closeAll());
  let state: TrackerState;
  let sent: (string | null)[];

  async function setup() {
    sent = [];
    const fakeApi = {
      trackerState: () => of(state),
      // An API server without packet capture: that block stays hidden.
      trackerPackets: () => throwError(() => new ApiFailure('Not Found', 404)),
      setTrackerCenter: (_id: string, number: string | null) => {
        sent.push(number);
        return of(command());
      },
    };
    await TestBed.configureTestingModule({
      imports: [TrackerPanel],
      providers: [
        { provide: ApiService, useValue: fakeApi },
        { provide: Language, useValue: { t: (key: string) => key, lang: () => 'en' } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(TrackerPanel);
    fixture.componentRef.setInput('deviceId', 'dev-a');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  const el = (f: { nativeElement: HTMLElement }) => f.nativeElement;

  // The confirm question is a Material dialog in the overlay, a tick after the click.
  const settle = async (f: Awaited<ReturnType<typeof setup>>) => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    f.detectChanges();
  };
  const question = () => document.querySelector('[role="alertdialog"]');
  const answerWith = async (f: Awaited<ReturnType<typeof setup>>, text: string) => {
    const choice = [...document.querySelectorAll('[role="alertdialog"] button')].find(
      (b) => b.textContent?.trim() === text,
    ) as HTMLButtonElement;
    choice.click();
    // The answer arrives once the dialog has closed (after its exit animation).
    await vi.waitFor(() => expect(question()).toBeNull(), { timeout: 2000 });
    await settle(f);
  };

  function type(fixture: Awaited<ReturnType<typeof setup>>, value: string): void {
    const input = el(fixture).querySelector('input[name="centerNumber"]') as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  const button = (fixture: Awaited<ReturnType<typeof setup>>, text: string) =>
    Array.from(el(fixture).querySelectorAll('.security button')).find((b) =>
      b.textContent?.includes(text),
    ) as HTMLButtonElement | undefined;

  it('asks to read settings when the state is unknown', async () => {
    state = { device_id: 'dev-a', commands: [], center_known: false, center_number: null };
    const f = await setup();
    expect(el(f).querySelector('.security')?.textContent).toContain('tracker.security.unknown');
  });

  it('warns when no number is authorised and hides Remove', async () => {
    state = { device_id: 'dev-a', commands: [], center_known: true, center_number: null };
    const f = await setup();
    expect(el(f).querySelector('.security .warn')?.textContent).toContain('tracker.security.none');
    expect(button(f, 'tracker.security.removeBtn')).toBeUndefined();
  });

  it('shows only the masked number and offers Remove', async () => {
    state = { device_id: 'dev-a', commands: [], center_known: true, center_number: '••••3210' };
    const f = await setup();
    expect(el(f).querySelector('.security')?.textContent).toContain('tracker.security.set');
    expect(button(f, 'tracker.security.removeBtn')).toBeDefined();
  });

  it('keeps Set disabled until the number is valid, confirms, sends and clears the field', async () => {
    state = { device_id: 'dev-a', commands: [], center_known: true, center_number: null };
    const f = await setup();
    type(f, '12ab');
    expect(button(f, 'tracker.security.setBtn')?.disabled).toBe(true);
    type(f, '+919876543210');
    expect(button(f, 'tracker.security.setBtn')?.disabled).toBe(false);

    button(f, 'tracker.security.setBtn')?.click();
    await settle(f);
    expect(sent).toEqual([]);
    expect(question()?.textContent).toContain('tracker.security.confirmSet');

    await answerWith(f, 'tracker.security.confirm');
    expect(sent).toEqual(['+919876543210']);
    expect((el(f).querySelector('input[name="centerNumber"]') as HTMLInputElement).value).toBe('');
  });

  it('removes the number after a confirm, sending null', async () => {
    state = { device_id: 'dev-a', commands: [], center_known: true, center_number: '••••3210' };
    const f = await setup();
    button(f, 'tracker.security.removeBtn')?.click();
    await settle(f);
    await answerWith(f, 'tracker.security.confirm');
    expect(sent).toEqual([null]);
  });

  it('hides the block on an API without the authorised number', async () => {
    state = { device_id: 'dev-a', commands: [] };
    const f = await setup();
    expect(el(f).querySelector('.security')).toBeNull();
  });

  it('never shows the full number in commands or replies', async () => {
    expect(maskCenter('CENTER,A,919876543210#')).toBe('CENTER,A,\u2022\u2022\u2022\u20223210#');
    expect(maskCenter('TIMER:10,3600;CENTER:+919876543210;SOS:,,;')).toBe(
      'TIMER:10,3600;CENTER:\u2022\u2022\u2022\u20223210;SOS:,,;',
    );
    expect(maskCenter('CENTER:;')).toBe('CENTER:;');
    expect(maskCenter(null)).toBe('');
  });
});
