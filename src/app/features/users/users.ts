import { Component, computed, inject, signal, TemplateRef, effect, untracked, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';

import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { DeviceNames } from '../../core/device-names.service';
import { Language } from '../../core/language.service';
import { isStrongPassword } from '../../core/password-rule';
import { Device, FEATURES, Feature, Role, User, UserCreate, UserUpdate } from '../../core/models';
import { TrackingStore, messageFor } from '../../core/tracking-store';
import { RelativeTimePipe } from '../../shared/pipes/relative-time.pipe';
import { Segmented, SegmentedOption } from '../../shared/ui/segmented';
import { MAT_TABLE } from '../../shared/ui/mat-table';
import { MatDialog, MatDialogActions, MatDialogContent, MatDialogRef, MatDialogTitle } from '@angular/material/dialog';
import { MatError, MatFormField, MatHint, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatSlideToggle } from '@angular/material/slide-toggle';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { Skeleton } from '../../shared/ui/skeleton';
import { Pagination } from '../../shared/ui/pagination';
import { ErrorAlert } from '../../shared/ui/error-alert';
import { FormFocus } from '../../shared/ui/form-focus';

type Filter = 'all' | 'active' | 'inactive';

/** Translation keys, not literals -- the template pipes these through
 * `| translate`, so a language switch repaints them without a reload. */
const FILTER_LABEL_KEYS: Record<Filter, string> = {
  all: 'users.filter.all',
  active: 'users.filter.active',
  inactive: 'users.filter.inactive',
};

/** The form behind both create and edit, so one shape serves both. */
interface Draft {
  username: string;
  password: string;
  fullName: string;
  email: string;
  mobile: string;
  role: Role;
  /** Geofences and their report for this account (an admin always has them). */
  geofences: boolean;
  /** The driving report and the engine-hours report for this account (admins always have them). */
  driving: boolean;
  engineHours: boolean;
  /** The halts report for this account (admins always have it). */
  halts: boolean;
  /** Everyday features switched OFF for this account (all on by default). */
  disabledFeatures: Feature[];
  devices: string[];
}

const EMPTY: Draft = {
  username: '',
  password: '',
  fullName: '',
  email: '',
  mobile: '',
  role: 'user',
  geofences: false,
  driving: false,
  engineHours: false,
  halts: false,
  disabledFeatures: [],
  devices: [],
};

/** Platform names as people say them. */
const APP_NAMES: Record<string, string> = { android: 'Android', ios: 'iOS', web: 'Web' };

@Component({
  selector: 'app-users',
  imports: [FormFocus, ErrorAlert, ...MAT_TABLE, MatDialogTitle, MatDialogContent, MatDialogActions, MatError, MatFormField, MatLabel, MatHint, MatInput, MatSlideToggle, Skeleton, Segmented, FormsModule, Pagination, RelativeTimePipe, TranslatePipe],
  templateUrl: './users.html',
  styleUrl: './users.css',
})
export class Users {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  protected readonly store = inject(TrackingStore);
  protected readonly names = inject(DeviceNames);
  private readonly language = inject(Language);
  private readonly router = inject(Router);
  protected readonly viewingId = signal<number | null>(null);

  protected readonly users = signal<User[]>([]);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly notice = signal<string | null>(null);
  protected readonly query = signal('');
  protected readonly filter = signal<Filter>('all');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);
  protected readonly filters: readonly Filter[] = ['all', 'active', 'inactive'];
  protected readonly columns = ['user', 'role', 'status', 'devices', 'lastSignIn', 'lastActive', 'app', 'actions'];
  /** "Android 1.2.150 · Web 1.2.149": the app versions an account last reported. */
  protected appLine(user: User): string {
    return (user.app_versions ?? []).map((a) => `${APP_NAMES[a.platform] ?? a.platform} ${a.version}`).join(' · ');
  }

  protected filterLabel = (option: Filter): string => FILTER_LABEL_KEYS[option];
  protected readonly filterOptions = computed<SegmentedOption[]>(() =>
    this.filters.map((value) => ({ value, label: this.language.t(FILTER_LABEL_KEYS[value]) })),
  );
  /** The account's role. Viewer says what it means on hover (read-only access). */
  protected readonly roleOptions = computed<SegmentedOption[]>(() => [
    { value: 'user', label: this.language.t('users.role.user') },
    { value: 'viewer', label: this.language.t('users.role.viewer'), title: this.language.t('users.role.viewer.hint') },
    { value: 'admin', label: this.language.t('users.role.admin') },
  ]);

  /** null = closed, 'new' = create, a User = edit that account. */
  protected readonly editing = signal<User | 'new' | null>(null);
  private readonly dialog = inject(MatDialog);
  private readonly userTemplate = viewChild.required<TemplateRef<unknown>>('userDialog');
  private dialogRef: MatDialogRef<unknown> | null = null;
  protected readonly draft = signal<Draft>({ ...EMPTY });
  protected readonly saving = signal(false);
  protected readonly formError = signal<string | null>(null);

  /** Which account is signing this session, so the UI can protect it. */
  protected readonly myId = computed(() => this.auth.current()?.userId ?? null);

  protected readonly activeAdmins = computed(
    () => this.users().filter((user) => user.role === 'admin' && user.is_active).length,
  );

  protected readonly rows = computed(() => {
    const needle = this.query().trim().toLowerCase();
    const filter = this.filter();
    return this.users().filter((user) => {
      const matchesFilter =
        filter === 'all' || (filter === 'active' ? user.is_active : !user.is_active);
      const matchesQuery =
        !needle ||
        user.username.toLowerCase().includes(needle) ||
        (user.full_name ?? '').toLowerCase().includes(needle) ||
        (user.email ?? '').toLowerCase().includes(needle) ||
        (user.mobile ?? '').toLowerCase().includes(needle);
      return matchesFilter && matchesQuery;
    });
  });
  protected readonly pageRows = computed(() => {
    const start = (this.page() - 1) * this.pageSize();
    return this.rows().slice(start, start + this.pageSize());
  });

  protected setQuery(value: string): void {
    this.query.set(value);
    this.page.set(1);
  }

  protected setFilter(value: Filter): void {
    this.filter.set(value);
    this.page.set(1);
  }

  protected setPageSize(size: number): void {
    this.pageSize.set(size);
    this.page.set(1);
  }

  protected goToPage(page: number): void {
    const pages = Math.max(1, Math.ceil(this.rows().length / this.pageSize()));
    this.page.set(Math.min(Math.max(1, page), pages));
  }

  /** Every device the admin could assign, newest activity first. */
  protected readonly assignable = computed(() => this.store.devices());

  /**
   * assignable() only lists devices that have reported -- correct for "pick
   * from the fleet", wrong for "onboard a tracker before it has been fitted
   * yet". A device typed in manually and not yet reporting has no row
   * there, so it is added to what the checklist renders (not to the fleet
   * itself) purely so this admin can see and untick their own pending entry.
   */
  protected readonly pickerRows = computed(() => {
    const known = new Set(this.assignable().map((d) => d.device_id));
    const manual: Pick<Device, 'device_id' | 'owner_username'>[] = this.draft()
      .devices.filter((id) => !known.has(id))
      .map((device_id) => ({ device_id, owner_username: null }));
    return [...manual, ...this.assignable()];
  });

  constructor() {
    this.load();
    // The device picker needs the fleet; the store may not have loaded yet
    // if this page was opened directly.
    if (!this.store.hasLoaded()) {
      this.store.refresh();
    }
    // The add/edit form is a dialog open exactly while `editing` holds an account (or 'new').
    effect(() => {
      const open = this.editing() !== null;
      untracked(() => (open ? this.openDialog() : this.dialogRef?.close()));
    });
  }

  private openDialog(): void {
    if (this.dialogRef) {
      return;
    }
    this.dialogRef = this.dialog.open(this.userTemplate(), {
      width: '520px',
      maxWidth: '94vw',
      ariaLabelledBy: 'drawer-title',
      autoFocus: 'first-tabbable',
    });
    this.dialogRef.afterClosed().subscribe(() => {
      this.dialogRef = null;
      // Esc or a click outside closes it without going through cancel().
      if (this.editing() !== null) {
        this.editing.set(null);
      }
    });
  }

  protected load(): void {
    this.page.set(1);
    this.loading.set(true);
    this.api.users().subscribe({
      next: (users) => {
        this.users.set(users);
        this.error.set(null);
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.error.set(messageFor(error));
        this.loading.set(false);
      },
    });
  }

  // --- the form ---

  protected startCreate(): void {
    this.draft.set({ ...EMPTY });
    this.manualDeviceId.set('');
    this.formError.set(null);
    this.editing.set('new');
  }

  /** Support: look at the app as this account sees it, read-only, for 30 minutes. */
  protected viewAs(user: User): void {
    if (this.viewingId() !== null) {
      return;
    }
    this.viewingId.set(user.id);
    this.api.viewAs(user.id).subscribe({
      next: (response) => {
        this.viewingId.set(null);
        this.auth.startView(response);
        void this.router.navigate(['/dashboard']);
      },
      error: (error: unknown) => {
        this.viewingId.set(null);
        this.error.set(messageFor(error));
      },
    });
  }

  protected startEdit(user: User): void {
    this.draft.set({
      username: user.username,
      // Blank means "leave the password alone" -- an edit form that
      // pre-fills a password box is either lying or leaking one.
      password: '',
      fullName: user.full_name ?? '',
      email: user.email ?? '',
      mobile: user.mobile ?? '',
      role: user.role,
      geofences: user.geofence_enabled === true,
      driving: user.driving_enabled === true,
      engineHours: user.engine_hours_enabled === true,
      halts: user.halts_enabled === true,
      disabledFeatures: [...(user.disabled_features ?? [])],
      devices: [...user.devices],
    });
    this.manualDeviceId.set('');
    this.formError.set(null);
    this.editing.set(user);
  }

  protected cancel(): void {
    this.editing.set(null);
    this.formError.set(null);
  }

  protected toggleDevice(deviceId: string): void {
    this.draft.update((draft) => ({
      ...draft,
      devices: draft.devices.includes(deviceId)
        ? draft.devices.filter((id) => id !== deviceId)
        : [...draft.devices, deviceId],
    }));
  }

  // --- onboard a device that has never reported yet ---
  //
  // Pre-provisioning: registering an IMEI to a customer before the tracker
  // is even installed, the same "device_id need not exist yet" reasoning
  // subscriptions already rely on. Saving the form is what actually assigns
  // and claims it (see UserRepository._replace_devices); this only adds the
  // id to the checklist above.
  protected readonly manualDeviceId = signal('');

  protected addManualDevice(): void {
    const deviceId = this.manualDeviceId().trim();
    if (!deviceId) {
      return;
    }
    this.draft.update((draft) =>
      draft.devices.includes(deviceId) ? draft : { ...draft, devices: [...draft.devices, deviceId] },
    );
    this.manualDeviceId.set('');
  }

  /** The everyday features an admin can switch off, in the order the editor lists them. */
  protected readonly features = FEATURES;

  /** The off-by-default extras an admin switched on, as label keys for the list's badges. */
  protected extrasOn(user: User): string[] {
    return [
      user.geofence_enabled ? 'users.field.geofences' : null,
      user.driving_enabled ? 'users.field.driving' : null,
      user.engine_hours_enabled ? 'users.field.engineHours' : null,
      user.halts_enabled ? 'users.field.halts' : null,
    ].filter((key): key is string => key !== null);
  }

  protected featureOn(draft: Draft, name: Feature): boolean {
    return !draft.disabledFeatures.includes(name);
  }

  protected toggleFeature(name: Feature): void {
    const off = this.draft().disabledFeatures;
    this.patchDraft('disabledFeatures', off.includes(name) ? off.filter((f) => f !== name) : [...off, name]);
  }

  protected patchDraft<K extends keyof Draft>(key: K, value: Draft[K]): void {
    this.draft.update((draft) => ({ ...draft, [key]: value }));
  }

  protected save(): void {
    const target = this.editing();
    if (!target || this.saving()) {
      return;
    }
    const draft = this.draft();
    // A new account needs a password; an edit only if one was typed. Either
    // way it must pass the API's rule, said here before sending.
    if ((target === 'new' || draft.password) && !isStrongPassword(draft.password)) {
      this.formError.set(this.language.t('signup.password.hint'));
      return;
    }
    this.saving.set(true);
    this.formError.set(null);

    const done = (message: string) => (user: User) => {
      this.saving.set(false);
      this.editing.set(null);
      this.notice.set(message);
      this.auth.applyUser(user);
      this.load();
    };
    const failed = (error: unknown) => {
      this.saving.set(false);
      this.formError.set(messageFor(error));
    };

    if (target === 'new') {
      const body: UserCreate = {
        username: draft.username.trim(),
        password: draft.password,
        full_name: draft.fullName.trim() || null,
        email: draft.email.trim() || null,
        mobile: draft.mobile.trim() || null,
        role: draft.role,
        geofence_enabled: draft.geofences,
        driving_enabled: draft.driving,
        engine_hours_enabled: draft.engineHours,
        halts_enabled: draft.halts,
        disabled_features: draft.disabledFeatures,
        devices: draft.devices,
      };
      this.api.createUser(body).subscribe({
        next: done(this.language.t('users.notice.created', { username: body.username })),
        error: failed,
      });
      return;
    }

    const body: UserUpdate = {
      full_name: draft.fullName.trim() || null,
      email: draft.email.trim() || null,
      mobile: draft.mobile.trim() || null,
      role: draft.role,
      geofence_enabled: draft.geofences,
      driving_enabled: draft.driving,
      engine_hours_enabled: draft.engineHours,
      halts_enabled: draft.halts,
      disabled_features: draft.disabledFeatures,
      devices: draft.devices,
    };
    // Only send a password when one was typed, so saving an edit does not
    // reset it -- and does not sign the account out for no reason.
    if (draft.password) {
      body.password = draft.password;
    }
    this.api.updateUser(target.id, body).subscribe({
      next: done(this.language.t('users.notice.saved', { username: target.username })),
      error: failed,
    });
  }

  // --- deactivate / reactivate ---

  /** Translation key for why this account cannot be switched off, or null
   * when it can. A key rather than a sentence so the tooltip follows the
   * language. */
  protected blockedReason(user: User): string | null {
    if (!user.is_active) {
      return null;
    }
    if (user.id === this.myId()) {
      return 'users.blocked.self';
    }
    if (user.role === 'admin' && this.activeAdmins() <= 1) {
      return 'users.blocked.lastAdmin';
    }
    return null;
  }

  protected setActive(user: User, isActive: boolean): void {
    this.error.set(null);
    this.api.updateUser(user.id, { is_active: isActive }).subscribe({
      next: () => {
        this.notice.set(
          this.language.t(
            isActive ? 'users.notice.reactivated' : 'users.notice.deactivated',
            { username: user.username },
          ),
        );
        this.load();
      },
      error: (error: unknown) => this.error.set(messageFor(error)),
    });
  }

  protected deviceLabel(deviceId: string): string {
    return this.names.labelFor(deviceId);
  }

  // --- release a device (resale path) ---
  //
  // Ownership (device_claims), not the visibility this drawer edits
  // (user_devices) -- releasing is what lets a different account claim the
  // device next, e.g. the tracker was sold with the vehicle. Removing it
  // from the checklist above only stops *this* account seeing it; it would
  // still belong to them and block a new owner's signup.
  protected readonly releasing = signal<string | null>(null);

  protected releaseDevice(deviceId: string): void {
    if (this.releasing()) {
      return;
    }
    this.releasing.set(deviceId);
    this.api.releaseDevice(deviceId).subscribe({
      next: () => {
        this.releasing.set(null);
        this.notice.set(this.language.t('users.notice.released', { device: this.deviceLabel(deviceId) }));
        // The drawer's checklist and the target row's device count both
        // read `assignable`/`user.devices` -- reloading both keeps them
        // honest rather than hand-patching two signals.
        this.draft.update((draft) => ({
          ...draft,
          devices: draft.devices.filter((id) => id !== deviceId),
        }));
        this.store.refresh();
        this.load();
      },
      error: (error: unknown) => {
        this.releasing.set(null);
        this.error.set(messageFor(error));
      },
    });
  }
}
