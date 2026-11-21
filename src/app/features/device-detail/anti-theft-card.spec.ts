import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { AntiTheftStore } from '../../core/anti-theft-store';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { IgnitionHealthStatus } from '../../core/models';
import { AntiTheftCard } from './anti-theft-card';

function setup(status: IgnitionHealthStatus, armed: string[] = []) {
  const setAntiTheft = vi.fn((id: string, enabled: boolean) => of({ device_id: id, enabled }));
  TestBed.configureTestingModule({
    providers: [
      {
        provide: ApiService,
        useValue: {
          antiTheftIds: () => of({ device_ids: armed }),
          setAntiTheft,
          ignitionHealth: () => of({ device_id: 'd1', status }),
        },
      },
      { provide: AuthService, useValue: { isReadOnly: () => false } },
    ],
  });
  const fixture = TestBed.createComponent(AntiTheftCard);
  fixture.componentRef.setInput('deviceId', 'd1');
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const toggle = () => el.querySelector('input[role="switch"]') as HTMLInputElement;
  const flip = (on: boolean) => {
    toggle().checked = on;
    toggle().dispatchEvent(new Event('change'));
    fixture.detectChanges();
  };
  const click = (index: number) => {
    (el.querySelectorAll('[data-testid="antitheft-confirm"] button')[index] as HTMLButtonElement).click();
    fixture.detectChanges();
  };
  return { fixture, el, flip, click, setAntiTheft, store: TestBed.inject(AntiTheftStore) };
}

describe('AntiTheftCard warnings', () => {
  it('turns on at once when the ignition looks connected', () => {
    const t = setup('ok');
    t.flip(true);
    expect(t.el.querySelector('[data-testid="antitheft-confirm"]')).toBeNull();
    expect(t.setAntiTheft).toHaveBeenCalledWith('d1', true);
    expect(t.el.querySelector('[data-testid="ignition-note"]')).toBeNull();
  });

  it('asks first when the ignition wire looks unconnected, and Cancel leaves it off', () => {
    const t = setup('stuck_off');
    expect(t.el.querySelector('[data-testid="ignition-note"]')).not.toBeNull();
    t.flip(true);
    expect(t.el.querySelector('[data-testid="antitheft-confirm"]')).not.toBeNull();
    expect(t.setAntiTheft).not.toHaveBeenCalled();
    expect(t.el.querySelector('input[role="switch"]')).not.toBeNull();
    expect((t.el.querySelector('input[role="switch"]') as HTMLInputElement).checked).toBe(false);
    t.click(1); // Cancel
    expect(t.el.querySelector('[data-testid="antitheft-confirm"]')).toBeNull();
    expect(t.setAntiTheft).not.toHaveBeenCalled();
  });

  it('turns on after "Enable anyway"', () => {
    const t = setup('unknown');
    t.flip(true);
    t.click(0);
    expect(t.setAntiTheft).toHaveBeenCalledWith('d1', true);
  });

  it('always asks before turning off', () => {
    const t = setup('ok', ['d1']);
    t.flip(false);
    expect(t.el.querySelector('[data-testid="antitheft-confirm"]')).not.toBeNull();
    expect(t.setAntiTheft).not.toHaveBeenCalled();
    t.click(0); // Turn off
    expect(t.setAntiTheft).toHaveBeenCalledWith('d1', false);
  });
});
