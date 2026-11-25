import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { DeviceNames } from '../../core/device-names.service';
import { Language } from '../../core/language.service';
import { User } from '../../core/models';
import { TrackingStore } from '../../core/tracking-store';
import { Users } from './users';

const USERS = [
  {
    id: 1,
    username: 'admin',
    full_name: 'Site Admin',
    email: null,
    mobile: null,
    role: 'admin',
    is_active: true,
    devices: [],
    created_at: '2026-01-01T00:00:00Z',
    last_login_at: null,
    last_active_at: null,
    app_versions: [
      { platform: 'android', version: '1.2.150' },
      { platform: 'web', version: '1.2.149' },
    ],
  },
  {
    id: 2,
    username: 'driver',
    full_name: null,
    email: 'driver@example.com',
    mobile: null,
    role: 'user',
    is_active: false,
    devices: ['d1'],
    created_at: '2026-01-02T00:00:00Z',
    last_login_at: null,
    last_active_at: null,
  },
] as unknown as User[];

describe('Users', () => {
  afterEach(() => TestBed.inject(MatDialog).closeAll());

  async function setup() {
    await TestBed.configureTestingModule({
      imports: [Users],
      providers: [
        provideRouter([]),
        { provide: ApiService, useValue: { users: () => of(USERS) } },
        { provide: AuthService, useValue: { current: () => ({ userId: 1 }), isAdmin: () => true } },
        {
          provide: TrackingStore,
          useValue: { hasLoaded: () => true, refresh: () => undefined, devices: () => [] },
        },
        { provide: DeviceNames, useValue: { labelFor: (id: string) => id } },
        { provide: Language, useValue: { t: (key: string) => key, lang: () => 'en' } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(Users);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  const settle = async (fixture: { detectChanges(): void }) => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();
  };
  const button = (root: ParentNode, text: string) =>
    [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === text) as
      HTMLButtonElement | undefined;

  it('lists the accounts in a Material table with a sticky header', async () => {
    const f = await setup();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('table.mat-mdc-table')).not.toBeNull();
    expect(el.querySelector('thead th')?.classList.contains('mat-mdc-table-sticky')).toBe(true);
    expect(
      [...el.querySelectorAll('tbody tr')].map((r) =>
        r.querySelector('.username')?.textContent?.trim(),
      ),
    ).toEqual(['admin users.you', 'driver']);
    // An inactive account's row is marked, as the plain table's row was.
    expect(el.querySelectorAll('tbody tr')[1].classList.contains('inactive')).toBe(true);
  });

  it('shows the app versions each account last reported, and a dash for none', async () => {
    const f = await setup();
    const rows = [...(f.nativeElement as HTMLElement).querySelectorAll('tbody tr')];
    expect(rows[0].textContent).toContain('Android 1.2.150 · Web 1.2.149');
    expect(rows[1].textContent).not.toContain('Android');
  });

  it('opens the new-account form as a dialog and Cancel closes it', async () => {
    const f = await setup();
    button(f.nativeElement, 'users.new')?.click();
    f.detectChanges();
    await settle(f);
    const dialog = document.querySelector('mat-dialog-container');
    expect(dialog).not.toBeNull();
    expect(dialog?.querySelector('#drawer-title')?.textContent).toContain('users.new');
    expect(dialog?.querySelector('input[name="username"]')).not.toBeNull();

    button(dialog as HTMLElement, 'users.cancel')?.click();
    await vi.waitFor(() => expect(document.querySelector('mat-dialog-container')).toBeNull(), {
      timeout: 2000,
    });
  });

  it('closing the dialog any other way (Escape, a click outside) also ends the edit', async () => {
    const f = await setup();
    button(f.nativeElement, 'users.new')?.click();
    f.detectChanges();
    await settle(f);
    TestBed.inject(MatDialog).closeAll();
    await vi.waitFor(() => expect(document.querySelector('mat-dialog-container')).toBeNull(), {
      timeout: 2000,
    });
    await settle(f);
    // Opening it again works: the edit state was reset.
    button(f.nativeElement, 'users.new')?.click();
    f.detectChanges();
    await settle(f);
    expect(document.querySelector('mat-dialog-container')).not.toBeNull();
  });
});
