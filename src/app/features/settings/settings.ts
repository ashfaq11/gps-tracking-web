import { Component, DestroyRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { Router, RouterLink } from '@angular/router';

import { environment } from '../../../environments/environment';
import { AlertSound } from '../../core/alert-sound.service';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { DeviceSubscription, MapChoice, MapSettings, User } from '../../core/models';
import { DeviceNames } from '../../core/device-names.service';
import { Lang } from '../../core/i18n-en';
import { isStrongPassword } from '../../core/password-rule';
import { DeviceIcons } from '../../core/device-icons.service';
import { LANGS, Language } from '../../core/language.service';
import { TourService } from '../../core/tour.service';
import { MapEngine } from '../../core/map-engine.service';
import { MapSettingsStore } from '../../core/map-settings.service';
import { AiStore } from '../../core/ai-store';
import { MarkerPreview } from '../../shared/ui/marker-preview';
import {
  VEHICLE_ICONS,
  VEHICLE_ICON_LABEL_KEYS,
  VehicleIcon,
} from '../../shared/map/vehicle-icons';
import { createPoller } from '../../core/polling';
import { BatterySaver } from '../../core/battery-saver.service';
import { digitsOnly, formatTimestamp } from '../../core/format';
import { TrackingStore, messageFor } from '../../core/tracking-store';
import { VehicleNotifications } from '../../core/vehicle-notifications.service';
import { AlertCenter, AlertKind } from '../../core/alert-center.service';
import { MatFormField, MatHint, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { DeviceName } from '../../shared/ui/device-name';
import { DeviceSubscriptionPanel } from '../device-detail/device-subscription';
import { Loading } from '../../shared/ui/loading';

@Component({
  selector: 'app-settings',
  imports: [MatFormField, MatLabel, MatHint, MatInput, Loading, FormsModule, RouterLink, DeviceName, TranslatePipe,
    MarkerPreview, DeviceSubscriptionPanel,
  ],
  templateUrl: './settings.html',
  styleUrl: './settings.css',
})
export class Settings {
  /** "Show the tour again" (account tab). */
  protected readonly tour = inject(TourService);
  protected readonly notifications = inject(VehicleNotifications);
  protected readonly alertSound = inject(AlertSound);
  protected readonly alerts = inject(AlertCenter);
  private readonly allAlertKinds: readonly { id: AlertKind; titleKey: string }[] = [
    { id: 'ignition', titleKey: 'settings.notifications.kind.ignition' },
    { id: 'motion', titleKey: 'settings.notifications.rowTitle' },
    { id: 'overspeed', titleKey: 'settings.notifications.kind.overspeed' },
    { id: 'harsh', titleKey: 'settings.notifications.kind.harsh' },
    { id: 'geofence', titleKey: 'settings.notifications.kind.geofence' },
    { id: 'power', titleKey: 'settings.notifications.kind.power' },
  ];
  /** Geofence alerts only for an account with geofences switched on (or an admin). */
  protected readonly alertKinds = computed(() =>
    this.allAlertKinds.filter((kind) =>
      kind.id === 'geofence'
        ? this.auth.canUseGeofences()
        : kind.id === 'overspeed' || kind.id === 'harsh'
          ? this.auth.canUseDriving()
          : true,
    ),
  );
  protected readonly store = inject(TrackingStore);
  protected readonly language = inject(Language);
  protected readonly saver = inject(BatterySaver);
  protected readonly saverModes = ['auto', 'on', 'off'] as const;
  protected readonly names = inject(DeviceNames);
  protected readonly mapEngine = inject(MapEngine);
  protected readonly mapSettings = inject(MapSettingsStore);
  protected readonly isAdmin = inject(AuthService).isAdmin;
  /** The rows of Settings > Map, in this order, each shown only while the admin has it on. */
  protected readonly mapRows: readonly { id: MapChoice; labelKey: string }[] = [
    { id: 'maplibre', labelKey: 'settings.mapEngine.maplibre' },
    { id: 'ola', labelKey: 'settings.mapEngine.ola' },
    { id: 'leaflet', labelKey: 'settings.mapEngine.leaflet' },
  ];
  /** What the admin is typing into the Ola key box, starting from the saved key. */
  protected readonly olaKeyDraft = signal(this.mapSettings.olaKey() ?? '');
  /** The saved key arrives after this page may have opened: show it when it does. */
  private readonly syncOlaDraft = effect(() => {
    const key = this.mapSettings.olaKey();
    untracked(() => this.olaKeyDraft.set(key ?? ''));
  });
  protected readonly mapSaving = signal(false);
  /** A translation key: saved, removed, or could not save. */
  protected readonly mapMessage = signal<string | null>(null);

  protected pickMap(map: MapChoice): void {
    if (map === 'ola') {
      this.mapEngine.useOla();
    } else {
      this.mapEngine.set(map);
    }
  }

  /** Admin: any provider can be switched off while at least one other remains enabled. */
  protected canSwitchOff(map: MapChoice | 'google'): boolean {
    return map === 'google' || this.mapSettings.enabled().some((other) => other !== map && other !== 'google');
  }

  protected async toggleMap(map: MapChoice | 'google', on: boolean): Promise<void> {
    if (!on && !this.canSwitchOff(map)) {
      return;
    }
    const enabled = this.mapSettings.enabled().filter((m) => m !== map);
    await this.saveMaps({ maps_enabled: on ? [...enabled, map] : enabled }, 'settings.mapEngine.saved');
  }

  protected async saveOlaKey(): Promise<void> {
    const key = this.olaKeyDraft().trim();
    await this.saveMaps(
      { ola_maps_key: key },
      key ? 'settings.mapEngine.olaKeySaved' : 'settings.mapEngine.olaKeyRemoved',
    );
  }

  private async saveMaps(changes: Partial<MapSettings>, done: string): Promise<void> {
    this.mapSaving.set(true);
    this.mapMessage.set(null);
    try {
      await this.mapSettings.save(changes);
      this.mapMessage.set(done);
    } catch {
      this.mapMessage.set('settings.mapEngine.saveFailed');
    } finally {
      this.mapSaving.set(false);
    }
  }

  /** Admin: the Gemini key for Ask AI. Never shown back: the server only says whether one is saved. */
  protected readonly ai = inject(AiStore);
  protected readonly geminiKeyDraft = signal('');
  protected readonly aiSaving = signal(false);
  protected readonly aiMessage = signal<string | null>(null);

  protected async saveGeminiKey(remove = false): Promise<void> {
    const key = remove ? '' : this.geminiKeyDraft().trim();
    if (!remove && !key) {
      return;
    }
    this.aiSaving.set(true);
    this.aiMessage.set(null);
    try {
      const on = await this.ai.saveKey(key);
      this.geminiKeyDraft.set('');
      this.aiMessage.set(on ? 'settings.ai.saved' : 'settings.ai.removed');
    } catch {
      this.aiMessage.set('settings.ai.saveFailed');
    } finally {
      this.aiSaving.set(false);
    }
  }

  protected readonly icons = inject(DeviceIcons);
  protected readonly markerIcons = VEHICLE_ICONS;
  protected markerLabelKey(icon: VehicleIcon): string {
    return VEHICLE_ICON_LABEL_KEYS[icon];
  }

  /**
   * The device whose marker choice was just changed, so the row can flash a
   * "Saved" confirmation. There is no server round-trip to wait on -- the
   * write to DeviceIcons (and its localStorage backing) is already done by
   * the time this runs -- but a `<select>` alone gives no feedback that
   * anything happened, which read as "nothing saved" even though it did.
   */
  protected readonly justSaved = signal<string | null>(null);
  private savedTimer?: ReturnType<typeof setTimeout>;

  protected setIcon(deviceId: string, icon: VehicleIcon): void {
    this.icons.set(deviceId, icon);
    clearTimeout(this.savedTimer);
    this.justSaved.set(deviceId);
    this.savedTimer = setTimeout(() => this.justSaved.set(null), 1500);
  }

  /** Each vehicle's overspeed limit (km/h), as set on the server -- the same
   * one the app shows; a vehicle not in the list has 80. */
  protected readonly speedLimits = signal<Record<string, number>>({});
  protected readonly speedLimitChoices: readonly number[] = [40, 60, 80, 100, 120];
  protected readonly limitSaved = signal<string | null>(null);

  protected limitOf(deviceId: string): number {
    return this.speedLimits()[deviceId] ?? 80;
  }

  protected setSpeedLimit(deviceId: string, value: string): void {
    const limit = Number(value);
    if (!Number.isFinite(limit)) {
      return;
    }
    this.api.setSpeedLimit(deviceId, limit).subscribe({
      next: (saved) => {
        this.speedLimits.update((all) => ({ ...all, [saved.device_id]: saved.limit_kmh }));
        this.limitSaved.set(deviceId);
        setTimeout(() => this.limitSaved.set(null), 1500);
      },
      error: () => {},
    });
  }

  protected readonly languages = LANGS;
  private static readonly LANGUAGE_LABEL_KEYS: Record<Lang, string> = {
    en: 'settings.language.english',
    hi: 'settings.language.hindi',
    kn: 'settings.language.kannada',
    mr: 'settings.language.marathi',
    ta: 'settings.language.tamil',
    ml: 'settings.language.malayalam',
    ur: 'settings.language.urdu',
    te: 'settings.language.telugu',
  };
  protected languageLabelKey(lang: Lang): string {
    return Settings.LANGUAGE_LABEL_KEYS[lang];
  }

  /**
   * One tab per functionality instead of one long scrolling page -- each
   * entry's label reuses that section's own title key, so a tab never needs
   * a translation of its own.
   */
  protected static readonly TABS = [
    { id: 'account', titleKey: 'settings.account.title' },
    { id: 'addDevice', titleKey: 'settings.addDevice.title' },
    { id: 'deviceNames', titleKey: 'settings.deviceNames.title' },
    { id: 'subscription', titleKey: 'sub.title' },
    { id: 'notifications', titleKey: 'settings.notifications.title' },
    { id: 'language', titleKey: 'settings.language.title' },
    { id: 'mapEngine', titleKey: 'settings.mapEngine.title' },
  ] as const;
  // A read-only account cannot add, rename or re-icon vehicles: those sections are hidden.
  protected readonly tabs = Settings.TABS.filter(
    (tab) => !inject(AuthService).isReadOnly() || (tab.id !== 'addDevice' && tab.id !== 'deviceNames'),
  );
  /** Null until a section is picked: /settings on its own lists them all,
   * rather than opening Account as if that were what was asked for. */
  protected readonly activeTab = signal<(typeof Settings.TABS)[number]['id'] | null>(null);

  /**
   * Which section to show, from the `section` query parameter -- bound
   * straight to this input by withComponentInputBinding (see
   * app.config.ts). The side panel's Settings sub-items are ordinary links
   * carrying it, so each one is its own URL: shareable, and Back steps
   * between sections the way it does everywhere else.
   */
  readonly section = input<string | undefined>(undefined);

  protected readonly query = signal('');
  protected readonly refreshMs = signal(environment.refreshMs);
  /** The same version the Android app shows (package.json). */
  protected readonly version = environment.version;

  /** The visible fleet, filtered to whatever the search box has typed. Not
   * the richer sort/filter from devices.ts: this list exists to find a
   * device and rename it, not to triage the fleet. */
  protected readonly devices = computed(() => {
    const needle = this.query().trim().toLowerCase();
    return this.store
      .devices()
      .filter((device) => this.names.matches(device.device_id, needle));
  });

  // Off by default: nothing on a settings screen changes by itself, so
  // polling here only cost requests. Refresh is still there.
  protected readonly poller = createPoller(
    (manual) => (manual ? this.store.refresh() : this.store.refreshIfStale()),
    this.refreshMs,
    false,
  );

  // --- add a device (self-serve second vehicle) ---
  //
  // Same claim rules as signup, minus creating an account: the device must
  // already have reported a position, and first claim wins. See
  // api/routers/users.py's signup / claim_or_conflict.
  private readonly api = inject(ApiService);
  /** IMEI is numeric only -- bound directly in the template. */
  protected readonly digitsOnly = digitsOnly;
  protected readonly claimDeviceId = signal('');
  protected readonly claiming = signal(false);
  protected readonly claimError = signal<string | null>(null);
  protected readonly claimNotice = signal<string | null>(null);

  /** The summary pushes (evening and Monday): null until the notifications tab asks the server. */
  protected readonly summaryOn = signal<boolean | null>(null);
  private summaryAsked = false;

  protected toggleSummary(): void {
    const next = !this.summaryOn();
    this.summaryOn.set(next);
    this.api.setSummaryPush(next).subscribe({ error: () => this.summaryOn.set(!next) });
  }

  /** The "Send a test notification" button: proves alerts reach this browser. */
  protected readonly testing = signal(false);
  protected readonly testResult = signal<string | null>(null);

  protected sendTest(): void {
    if (this.testing()) return;
    this.testing.set(true);
    this.testResult.set(null);
    this.api.pushTest().subscribe({
      next: (r) => {
        this.testing.set(false);
        this.testResult.set(
          r.sent > 0
            ? this.language.t('settings.test.sent')
            : r.subscriptions === 0
              ? this.language.t('settings.test.none')
              : this.language.t('settings.test.failed', { error: this.language.t('settings.test.refused') }),
        );
      },
      error: (error: unknown) => {
        this.testing.set(false);
        const status = (error as { status?: number }).status;
        this.testResult.set(
          status === 429
            ? this.language.t('settings.test.wait')
            : status === 503
              ? this.language.t('settings.test.off')
              : this.language.t('settings.test.failed', { error: messageFor(error) }),
        );
      },
    });
  }

  protected claimDevice(): void {
    const deviceId = this.claimDeviceId().trim();
    if (!deviceId || this.claiming()) {
      return;
    }
    this.claiming.set(true);
    this.claimError.set(null);
    this.api.claimDevice({ device_id: deviceId }).subscribe({
      next: () => {
        this.claiming.set(false);
        this.claimDeviceId.set('');
        this.claimNotice.set(`Added ${this.names.labelFor(deviceId)}.`);
        this.store.refresh();
      },
      error: (error: unknown) => {
        this.claiming.set(false);
        this.claimError.set(messageFor(error));
      },
    });
  }

  // --- subscription (read-only for an owner) ---
  //
  // One GET /devices/{id}/subscription per vehicle, fetched the first time
  // the tab is opened. There is no separate "start" date in the schema;
  // installed_at -- when the tracker was fitted and put into service -- is
  // the nearest thing, so that is what the Start column shows.
  protected readonly subscriptions = signal<Record<string, DeviceSubscription | null>>({});
  protected readonly subscriptionError = signal<string | null>(null);
  protected readonly formatTimestamp = formatTimestamp;
  /** The row whose full card (edit, renew, history, share code) is open --
   * admin only; everyone else gets the table alone. */
  protected readonly managing = signal<string | null>(null);

  protected toggleManage(deviceId: string): void {
    this.managing.update((open) => (open === deviceId ? null : deviceId));
  }

  protected subscriptionChanged(details: DeviceSubscription): void {
    this.subscriptions.update((rows) => ({ ...rows, [details.device_id]: details }));
  }

  private loadSubscriptions(deviceIds: readonly string[]): void {
    const known = this.subscriptions();
    for (const deviceId of deviceIds) {
      if (deviceId in known) {
        continue;
      }
      // Mark as requested so the effect does not fire the same GET twice.
      this.subscriptions.update((rows) => ({ ...rows, [deviceId]: null }));
      this.api.deviceSubscription(deviceId).subscribe({
        next: (details) => this.subscriptions.update((rows) => ({ ...rows, [deviceId]: details })),
        error: (error: unknown) => this.subscriptionError.set(messageFor(error)),
      });
    }
  }

  // --- my account (self-service) ---
  //
  // PATCH /auth/me -- deliberately narrower than an admin's edit: no role,
  // is_active or devices, so this can never touch anything but the caller's
  // own name and contact details, or their own password.
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly me = signal<User | null>(null);
  protected readonly profileFullName = signal('');
  protected readonly profileEmail = signal('');
  protected readonly profileMobile = signal('');
  protected readonly savingProfile = signal(false);
  protected readonly profileError = signal<string | null>(null);
  protected readonly profileNotice = signal<string | null>(null);

  protected saveProfile(): void {
    if (this.savingProfile()) {
      return;
    }
    this.savingProfile.set(true);
    this.profileError.set(null);
    this.api
      .updateMe({
        full_name: this.profileFullName().trim() || null,
        email: this.profileEmail().trim() || null,
        mobile: this.profileMobile().trim() || null,
      })
      .subscribe({
        next: (user) => {
          this.savingProfile.set(false);
          this.me.set(user);
          this.auth.applyUser(user);
          this.profileNotice.set('Saved.');
        },
        error: (error: unknown) => {
          this.savingProfile.set(false);
          this.profileError.set(messageFor(error));
        },
      });
  }

  protected readonly currentPassword = signal('');
  protected readonly newPassword = signal('');
  protected readonly confirmNewPassword = signal('');
  protected readonly changingPassword = signal(false);
  protected readonly passwordError = signal<string | null>(null);

  protected readonly passwordMismatch = computed(
    () => this.confirmNewPassword().length > 0 && this.newPassword() !== this.confirmNewPassword(),
  );

  protected readonly deleteOpen = signal(false);
  protected readonly deletePassword = signal('');
  protected readonly deleting = signal(false);
  protected readonly deleteError = signal<string | null>(null);

  /** "Delete my account": the API removes the account and its data; then sign out here too. */
  protected deleteAccount(): void {
    if (this.deleting() || !this.deletePassword()) {
      return;
    }
    if (!confirm(this.language.t('settings.delete.areYouSure'))) {
      return;
    }
    this.deleting.set(true);
    this.deleteError.set(null);
    this.api.deleteMe(this.deletePassword()).subscribe({
      next: () => {
        this.auth.signOut().subscribe();
        void this.router.navigateByUrl('/login');
      },
      error: (error: unknown) => {
        this.deleting.set(false);
        this.deleteError.set(messageFor(error));
      },
    });
  }

  protected changePassword(): void {
    if (this.changingPassword() || this.passwordMismatch()) {
      return;
    }
    if (!isStrongPassword(this.newPassword())) {
      this.passwordError.set(this.language.t('signup.password.hint'));
      return;
    }
    this.changingPassword.set(true);
    this.passwordError.set(null);
    this.api
      .updateMe({ current_password: this.currentPassword(), password: this.newPassword() })
      .subscribe({
        next: () => {
          // The API just signed out every session on this account, this one
          // included -- the token this tab is holding is already dead, so
          // there is no "stay signed in" option; sign out locally too and
          // send them to log in again with the new password.
          this.auth.signOut().subscribe();
          void this.router.navigateByUrl('/login');
        },
        error: (error: unknown) => {
          this.changingPassword.set(false);
          this.passwordError.set(messageFor(error));
        },
      });
  }

  constructor() {
    // Asked once, the first time the notifications tab opens -- not on every visit to Settings.
    effect(() => {
      if (this.activeTab() === 'notifications' && !this.summaryAsked) {
        this.summaryAsked = true;
        this.api.summaryPush().subscribe({ next: (r) => this.summaryOn.set(r.enabled), error: () => undefined });
      }
    });
    this.api.speedLimits().subscribe({
      next: (list) =>
        this.speedLimits.set(Object.fromEntries(list.map((l) => [l.device_id, l.limit_kmh]))),
      error: () => {},
    });
    // No ?section= at all is the list. Otherwise only a recognised section
    // wins -- a hand-typed or stale one leaves whatever was showing rather
    // than blanking the page.
    effect(() => {
      const section = this.section();
      // Geofences moved to their own page; old links and bookmarks follow.
      if (section === 'geofences') {
        untracked(
          () =>
            void this.router.navigate(['/geofences'], {
              queryParams: { tab: 'manage' },
              replaceUrl: true,
            }),
        );
        return;
      }
      if (section === undefined) {
        this.activeTab.set(null);
        return;
      }
      const wanted = Settings.TABS.find((tab) => tab.id === section);
      if (wanted) {
        this.activeTab.set(wanted.id);
      }
    });

    effect(() => {
      if (this.activeTab() === 'subscription') {
        const ids = this.store.devices().map((device) => device.device_id);
        untracked(() => this.loadSubscriptions(ids));
      }
    });

    this.store.refreshIfStale();
    this.api.me().subscribe((user) => {
      this.me.set(user);
      this.profileFullName.set(user.full_name ?? '');
      this.profileEmail.set(user.email ?? '');
      this.profileMobile.set(user.mobile ?? '');
    });
    inject(DestroyRef).onDestroy(() => clearTimeout(this.savedTimer));
  }

  /** The toggle click handler -- async because turning it on may prompt the
   * browser's permission dialog, which only appears in response to a click. */
  protected async toggleStartStop(): Promise<void> {
    // `active`, not `enabled`: the switch shows whether alerts are really
    // arriving, so a tap on one that looks off must turn it on -- even when
    // the preference is already on and only the permission is missing.
    await this.notifications.setEnabled(!this.notifications.active());
  }
}
