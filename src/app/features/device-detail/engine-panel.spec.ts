import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Observable, of, throwError } from 'rxjs';

import { ApiFailure } from '../../core/api-error.interceptor';
import { ApiService } from '../../core/api.service';
import { Language } from '../../core/language.service';
import { DeviceCommand, RelayAction, RelayState } from '../../core/models';
import { EnginePanel } from './engine-panel';

function command(overrides: Partial<DeviceCommand> = {}): DeviceCommand {
  return {
    id: 1,
    device_id: 'dev-a',
    action: 'cut',
    command: 'RELAY,1#',
    status: 'confirmed',
    requested_by: 'admin',
    requested_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 300_000).toISOString(),
    sent_at: null,
    completed_at: null,
    reply: 'Cut off the fuel supply: Success!',
    error: null,
    ...overrides,
  };
}

/** The cut prompt asks for the admin's password first. */
function typePassword(fixture: ComponentFixture<EnginePanel>, value = 'secret'): void {
  const input = fixture.nativeElement.querySelector('input.password') as HTMLInputElement;
  input.value = value;
  input.dispatchEvent(new Event('input'));
  fixture.detectChanges();
}

describe('EnginePanel', () => {
  let sent: RelayAction[];
  let history: DeviceCommand[];
  let sendResult: () => Observable<DeviceCommand>;
  let loadResult: (() => Observable<RelayState>) | null;
  let enabled: boolean;
  let switched: boolean[];

  const state = (): RelayState => ({
    device_id: 'dev-a',
    enabled,
    changed_at: enabled ? new Date().toISOString() : null,
    changed_by: enabled ? 'admin' : null,
    commands: history,
  });

  async function setup(ignition: boolean | null) {
    sent = [];
    switched = [];
    const fakeApi = {
      relayState: () => (loadResult ? loadResult() : of(state())),
      setRelayEnabled: (_id: string, value: boolean) => {
        switched.push(value);
        enabled = value;
        return of(state());
      },
      sendRelayCommand: (_id: string, action: RelayAction) => {
        sent.push(action);
        return sendResult();
      },
    };
    await TestBed.configureTestingModule({
      imports: [EnginePanel],
      providers: [
        { provide: ApiService, useValue: fakeApi },
        { provide: Language, useValue: { t: (key: string) => key, lang: () => 'en' } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(EnginePanel);
    fixture.componentRef.setInput('deviceId', 'dev-a');
    fixture.componentRef.setInput('ignition', ignition);
    fixture.componentRef.setInput('label', 'Van 1');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  function button(fixture: { nativeElement: HTMLElement }, text: string): HTMLButtonElement {
    return [...fixture.nativeElement.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === text,
    ) as HTMLButtonElement;
  }

  beforeEach(() => {
    loadResult = null;
    enabled = true;
    history = [];
    sendResult = () => of(command({ id: 9, status: 'queued', reply: null }));
  });

  it('offers a cut only while the ignition is off', async () => {
    const on = await setup(true);
    expect(button(on, 'engine.cut').disabled).toBe(true);
    expect(button(on, 'engine.restore').disabled).toBe(false);
    expect(on.nativeElement.textContent).toContain('engine.cutHint');

    TestBed.resetTestingModule();
    const unknown = await setup(null);
    expect(button(unknown, 'engine.cut').disabled).toBe(true);

    TestBed.resetTestingModule();
    const off = await setup(false);
    expect(button(off, 'engine.cut').disabled).toBe(false);
    expect(off.nativeElement.textContent).not.toContain('engine.cutHint');
  });

  it('asks for confirmation before sending, and sends the cut', async () => {
    const fixture = await setup(false);
    button(fixture, 'engine.cut').click();
    fixture.detectChanges();
    expect(sent).toEqual([]);
    expect(fixture.nativeElement.textContent).toContain('engine.confirmCut');
    expect(fixture.nativeElement.textContent).toContain('Van 1');

    typePassword(fixture);
    button(fixture, 'engine.confirm.cut').click();
    fixture.detectChanges();
    expect(sent).toEqual(['cut']);
    // Now pending: progress shown, both buttons held until it settles.
    expect(fixture.nativeElement.textContent).toContain('engine.status.queued');
    expect(button(fixture, 'engine.cut').disabled).toBe(true);
    expect(button(fixture, 'engine.restore').disabled).toBe(true);
  });

  it('cancel sends nothing', async () => {
    const fixture = await setup(false);
    button(fixture, 'engine.restore').click();
    fixture.detectChanges();
    button(fixture, 'engine.cancel').click();
    fixture.detectChanges();
    expect(sent).toEqual([]);
    expect(button(fixture, 'engine.restore')).toBeTruthy();
  });

  it('shows the server refusing a cut', async () => {
    sendResult = () =>
      throwError(
        () => new ApiFailure('The engine can only be cut while the ignition is off.', 409),
      );
    const fixture = await setup(false);
    button(fixture, 'engine.cut').click();
    fixture.detectChanges();
    typePassword(fixture);
    button(fixture, 'engine.confirm.cut').click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.alert')?.textContent).toContain('ignition is off');
  });

  it('shows the relay state and the history with the tracker answer', async () => {
    history = [
      command({ id: 2, action: 'cut', status: 'confirmed' }),
      command({ id: 1, action: 'restore', status: 'failed', reply: null, error: 'no_reply' }),
    ];
    const fixture = await setup(false);
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('engine.state.cut');
    expect(text).toContain('Cut off the fuel supply: Success!');
    expect(text).toContain('engine.error.no_reply');
    expect(fixture.nativeElement.querySelectorAll('.history li').length).toBe(2);
  });

  it('says the API needs updating on a server without engine cut-off', async () => {
    loadResult = () => throwError(() => new ApiFailure('Not Found', 404));
    const fixture = await setup(false);
    expect(fixture.nativeElement.textContent).toContain('engine.unavailable');
    // Only the title, which opens and closes the section.
    expect(fixture.nativeElement.querySelectorAll('button:not(.fold)').length).toBe(0);
  });

  it('starts closed, opens from its title, and keeps recent commands closed', async () => {
    const fixture = await setup(false);
    const el = fixture.nativeElement as HTMLElement;
    const title = el.querySelector<HTMLButtonElement>('h2 button.fold')!;
    const body = el.querySelector<HTMLElement>('.fold-body')!;
    expect(title.getAttribute('aria-expanded')).toBe('false');
    expect(body.hidden).toBe(true);
    title.click();
    fixture.detectChanges();
    expect(title.getAttribute('aria-expanded')).toBe('true');
    expect(body.hidden).toBe(false);
    expect(el.querySelector<HTMLElement>('.history .sub-body')!.hidden).toBe(true);
  });

  it('with cut-off switched off, offers restore but not a cut', async () => {
    enabled = false;
    const fixture = await setup(false);
    expect(button(fixture, 'engine.cut').disabled).toBe(true);
    expect(button(fixture, 'engine.restore').disabled).toBe(false);
    expect(fixture.nativeElement.textContent).toContain('engine.disabledHint');
    expect(fixture.nativeElement.textContent).toContain('engine.switch.off');
  });

  it('the switch turns cut-off on, which enables the cut', async () => {
    enabled = false;
    const fixture = await setup(false);
    const toggle = fixture.nativeElement.querySelector('input[role="switch"]') as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    toggle.click();
    fixture.detectChanges();
    expect(switched).toEqual([true]);
    expect(fixture.nativeElement.textContent).toContain('engine.switch.on');
    expect(button(fixture, 'engine.cut').disabled).toBe(false);
  });
});
