import { Location, NgTemplateOutlet } from '@angular/common';
import {
  Component,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import {
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationStart,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';

import { AlertCenter, AlertEntry, AlertKind, AlertTone } from './core/alert-center.service';
import { AlertSound } from './core/alert-sound.service';
import { AndroidBack } from './core/android-back.service';
import { ApiActivity } from './core/api-activity';
import { AuthService } from './core/auth.service';
import { DeviceNames } from './core/device-names.service';
import { formatAlertTime, parseTime } from './core/format';
import { GeofenceAlerts } from './core/geofence-alerts.service';
import { GeofenceEvent } from './core/models';
import { Language } from './core/language.service';
import { MapEngine } from './core/map-engine.service';
import { NativeChrome } from './core/native-chrome.service';
import { createPoller } from './core/polling';
import { NativeNotifications } from './core/native-notifications.service';
import { Theme } from './core/theme.service';
import { IgnitionEvent, MotionEvent, TrackingStore } from './core/tracking-store';
import { VehicleNotifications } from './core/vehicle-notifications.service';
import { TranslatePipe } from './shared/pipes/translate.pipe';
import { AlertsBell } from './shared/ui/alerts-bell';
import { AlertsPanel } from './shared/ui/alerts-panel';

/** How often the shell checks whether the fleet it holds has gone stale. */
const BACKGROUND_REFRESH_MS = 60_000;

interface MotionToast {
  id: number;
  deviceId: string;
  moving: boolean;
  text: string;
  /** When the event happened, already formatted. */
  time: string;
  /** Set for a geofence alert rather than a start/stop one. */
  geofence?: 'exit' | 'enter';
}

/** Everything one alert needs to be shown in all three places at once. */
interface Announcement {
  kind: AlertKind;
  tone: AlertTone;
  deviceId: string;
  /** The notification's heading in the phone's tray. */
  title: string;
  text: string;
  at: number;
  /** How long the pop-up stays. */
  showMs: number;
  geofence?: 'exit' | 'enter';
}

/** Keys into the icon set drawn in the template. */
type IconName =
  | 'grid'
  | 'pin'
  | 'list'
  | 'history'
  | 'report'
  | 'fence'
  | 'users'
  | 'shield'
  | 'cart'
  | 'box'
  | 'gear';

/** A section of the Settings page, reached as a sub-item of the Settings
 * link rather than from a second menu inside the page itself. */
interface NavChild {
  /** Matches a Settings tab id; travels as `?section=`. */
  section: string;
  labelKey: string;
}

interface NavItem {
  path: string;
  labelKey: string;
  icon: IconName;
  hintKey: string;
  /** Shown indented beneath this item while it is the open one. */
  children?: NavChild[];
  /** Shown only to an account with geofences switched on (or an admin). */
  geofences?: boolean;
}

interface NavSection {
  /** Empty: no heading -- a group of one item (Settings) needs none. */
  titleKey: string;
  adminOnly: boolean;
  items: NavItem[];
}

/**
 * The side panel's contents.
 *
 * Grouped rather than a flat list: watching the fleet and administering it
 * are different jobs, and a "Users" link sitting beside "Live map" invites
 * the wrong click. The admin group is hidden outright for a non-admin, since
 * showing a link that answers 403 is worse than not showing it.
 *
 * Labels/hints are translation keys, not text -- resolved in the template
 * via the `translate` pipe, so the panel updates when the language does.
 */
const NAV: NavSection[] = [
  {
    titleKey: 'nav.section.monitor',
    adminOnly: false,
    items: [
      {
        path: '/dashboard',
        labelKey: 'nav.dashboard',
        icon: 'grid',
        hintKey: 'nav.dashboard.hint',
      },
      { path: '/map', labelKey: 'nav.liveMap', icon: 'pin', hintKey: 'nav.liveMap.hint' },
      { path: '/devices', labelKey: 'nav.devices', icon: 'list', hintKey: 'nav.devices.hint' },
      {
        path: '/history',
        labelKey: 'nav.history',
        icon: 'history',
        hintKey: 'nav.history.hint',
      },
      { path: '/reports', labelKey: 'nav.reports', icon: 'report', hintKey: 'nav.reports.hint' },
      {
        path: '/geofences',
        labelKey: 'nav.geofences',
        icon: 'fence',
        hintKey: 'nav.geofences.hint',
        geofences: true,
      },
    ],
  },
  {
    titleKey: 'nav.section.administration',
    adminOnly: true,
    items: [
      { path: '/users', labelKey: 'nav.users', icon: 'users', hintKey: 'nav.users.hint' },
      { path: '/trackers', labelKey: 'nav.trackers', icon: 'shield', hintKey: 'nav.trackers.hint' },
      { path: '/orders', labelKey: 'nav.orders', icon: 'box', hintKey: 'nav.orders.hint' },
      { path: '/logs', labelKey: 'nav.logs', icon: 'list', hintKey: 'nav.logs.hint' },
    ],
  },
  {
    titleKey: '',
    adminOnly: false,
    items: [
      { path: '/order', labelKey: 'nav.order', icon: 'cart', hintKey: 'nav.order.hint' },
      {
        path: '/settings',
        labelKey: 'nav.settings',
        icon: 'gear',
        hintKey: 'nav.settings.hint',
        // Labels reuse each section's own title key, so a sub-item never
        // needs a translation of its own (same trick the page's headings
        // already use).
        children: [
          // Same order as the Settings page's own list. Geofences are
          // drawn on the Geofences page, not here.
          { section: 'account', labelKey: 'settings.account.title' },
          { section: 'addDevice', labelKey: 'settings.addDevice.title' },
          { section: 'deviceNames', labelKey: 'settings.deviceNames.title' },
          { section: 'subscription', labelKey: 'sub.title' },
          { section: 'notifications', labelKey: 'settings.notifications.title' },
          { section: 'language', labelKey: 'settings.language.title' },
          { section: 'mapEngine', labelKey: 'settings.mapEngine.title' },
        ],
      },
    ],
  },
];

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, NgTemplateOutlet, TranslatePipe, AlertsBell, AlertsPanel],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  private readonly auth = inject(AuthService);
  private readonly store = inject(TrackingStore);
  private readonly router = inject(Router);
  protected readonly theme = inject(Theme);
  protected readonly language = inject(Language);
  // Injected here, not just on the Settings page, so the watcher starts at
  // app boot rather than waiting for someone to open a lazy-loaded route --
  // a preference already on from a previous session must take effect
  // immediately, not only after a visit to /settings. Language works the
  // same way: the root `lang` attribute and date/number formatting must be
  // right from the first render, not just after a Settings visit.
  protected readonly notifications = inject(VehicleNotifications);
  protected readonly alerts = inject(AlertCenter);
  private readonly nativeNotifications = inject(NativeNotifications);
  private readonly alertSound = inject(AlertSound);
  protected readonly androidBack = inject(AndroidBack);
  private readonly nativeChrome = inject(NativeChrome);
  private readonly names = inject(DeviceNames);
  private readonly geofenceAlerts = inject(GeofenceAlerts);
  private lastGeofenceBatch: readonly GeofenceEvent[] | null = null;
  private lastIgnitionBatch: readonly IgnitionEvent[] | null = null;

  /** The notification panel: what was announced, and why nothing is
   * reaching the phone's tray if it is not. */
  protected readonly alertsOpen = signal(false);

  protected readonly signedIn = this.auth.isAuthenticated;

  /** A screen's code still downloading -- the first visit, before the
   * background preload has fetched it. */
  private readonly navigating = signal(false);
  private readonly apiActivity = inject(ApiActivity);
  /** The loading bar: data still on its way from the API, or a screen. */
  protected readonly loading = computed(() => this.apiActivity.visible() || this.navigating());
  protected readonly username = this.auth.username;
  protected readonly displayName = this.auth.displayName;
  protected readonly role = this.auth.role;
  protected readonly isAdmin = this.auth.isAdmin;

  /** Sections, and items, this account may actually reach. */
  protected readonly sections = computed(() => {
    const geofences = this.auth.canUseGeofences();
    return NAV.filter((section) => !section.adminOnly || this.isAdmin()).map((section) => ({
      ...section,
      items: section.items.filter((item) => !item.geofences || geofences),
    }));
  });

  /** The current URL, kept as a signal so the panel can react to it --
   * routerLinkActive handles the parent links, but sub-items also need to
   * know *which* section is open, which lives in a query parameter. */
  private readonly url = signal(this.router.url);

  /** Sub-items expand only while their parent's page is the one open, so
   * the panel is a flat list everywhere else. */
  protected childrenVisible(item: NavItem): boolean {
    return !!item.children?.length && this.expandedItemPath() === item.path;
  }

  /** Whether the current page is this item's, for a row that has no
   * routerLink of its own to let routerLinkActive decide. */
  protected isUnder(path: string): boolean {
    const url = this.url().split(/[?#]/)[0];
    return url === path || url.startsWith(path + '/');
  }

  protected toggleChildren(item: NavItem): void {
    this.expandedItemPath.update((current) => (current === item.path ? null : item.path));
  }

  protected collapseChildren(): void {
    this.expandedItemPath.set(null);
  }

  /** Which Settings section the URL is pointing at; none when the
   * parameter is missing, where the page lists them all instead. */
  protected readonly openSection = computed(
    () => this.router.parseUrl(this.url()).queryParams['section'] ?? null,
  );

  /**
   * What the phone top bar names: the page (or Settings section) currently
   * open, rather than the app's own name, which the side panel already
   * shows. A device's history page shows that vehicle's name. `key` is a
   * translation key; `text` is shown as-is.
   */
  /**
   * A page reached from another one (a vehicle's history), where the top
   * bar offers a way back instead of a title -- the body already names the
   * vehicle. The route to fall back to when there is no in-app history.
   */
  protected readonly backTarget = computed(() =>
    /^\/devices\/[^/]+/.test(this.url().split(/[?#]/)[0]) ? '/devices' : null,
  );

  private readonly location = inject(Location);
  /** In-app navigations so far; the first one is the page the app opened on. */
  private navigations = 0;

  /** Back to wherever the vehicle was opened from (Devices, Live map,
   * Dashboard), or to Devices when the app was opened on this page. */
  protected goBack(): void {
    if (this.navigations > 1) {
      this.location.back();
    } else {
      void this.router.navigateByUrl(this.backTarget() ?? '/dashboard');
    }
  }

  protected readonly pageTitle = computed((): { key?: string; text?: string } => {
    const path = this.url().split(/[?#]/)[0];
    if (this.backTarget()) {
      return {};
    }
    for (const section of NAV) {
      for (const item of section.items) {
        if (path === item.path || path.startsWith(item.path + '/')) {
          const child = item.children?.find((c) => c.section === this.openSection());
          return { key: child?.labelKey ?? item.labelKey };
        }
      }
    }
    return { text: 'GPS Tracking' };
  });

  /**
   * Whether the panel is open on a narrow screen. On a wide one it is always
   * open and this does nothing.
   */
  protected readonly panelOpen = signal(false);
  protected readonly navCollapsed = signal(false);
  protected readonly expandedItemPath = signal<string | null>(null);

  /**
   * In-app toasts for a device crossing stopped/moving, straight from
   * `store.motionEvents()` -- no service worker, no browser permission, no
   * push service in the loop, so it works the instant the poll that already
   * runs (including the one on page load) sees the change. See
   * VehicleNotifications for the OS-push version of the same event (browser
   * tabs only -- Android's WebView cannot receive Web Push), and
   * NativeNotifications for the Android-tray version, fired from this same
   * effect below rather than delivered by a server.
   */
  protected readonly toasts = signal<MotionToast[]>([]);
  private toastSeq = 0;
  /** The last batch of motion events already turned into toasts, held by
   * identity so the same one is never announced twice. */
  private lastAnnounced: readonly MotionEvent[] | null = null;

  constructor() {
    // Nearly every signed-in screen opens on a map: fetch its code as soon
    // as the first frame is up, so the map is ready by the time it is shown.
    const mapEngine = inject(MapEngine);
    afterNextRender(() => mapEngine.warmUp());

    // Following a link on a phone should reveal the page it went to, not
    // leave the panel covering it.
    this.router.events.subscribe((event) => {
      if (event instanceof NavigationStart) {
        this.navigating.set(true);
      } else if (event instanceof NavigationCancel || event instanceof NavigationError) {
        this.navigating.set(false);
      }
      if (event instanceof NavigationEnd) {
        this.navigating.set(false);
        this.panelOpen.set(false);
        this.closeAlerts();
        this.url.set(event.urlAfterRedirects);
        this.navigations++;
      }
    });

    // A no-op on web; on Android this is what makes the OS permission
    // prompt appear, once, at launch rather than on the first motion event.
    void this.nativeNotifications
      .requestPermission()
      .then(() => this.notifications.refreshPermission());

    // Android's launch screen and system bars; also a no-op on web.
    this.nativeChrome.start();

    // Android's Back gesture. The drawer is the only thing that covers the
    // screen, and it is this component's state, so closing it is the one
    // piece the service cannot do for itself.
    this.androidBack.start(() => {
      if (this.alertsOpen()) {
        this.closeAlerts();
        return true;
      }
      if (!this.panelOpen()) {
        return false;
      }
      this.panelOpen.set(false);
      return true;
    });

    // Alerts come from comparing one look at the fleet with the next, and
    // until now only the live map looked on a timer -- on any other screen
    // an ignition reported by heartbeat (which the socket does not carry)
    // went unannounced until someone pressed Refresh. refreshIfStale keeps
    // this cheap: it fetches only when what is held is actually old.
    createPoller(() => {
      if (this.signedIn()) {
        this.store.refreshIfStale();
      }
    }, signal(BACKGROUND_REFRESH_MS));

    // Tapping a notification in the tray opens the vehicle it was about,
    // as it would in any other app, rather than wherever the app was left.
    void this.nativeNotifications.onTap((deviceId) => {
      this.closeAlerts();
      void this.router.navigate(deviceId ? ['/devices', deviceId] : ['/dashboard']);
    });

    // Coming back to the app is when the permission may have changed --
    // the warning sends people to the system settings to change it.
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          void this.notifications.refreshPermission();
        }
      });
    }

    effect(() => {
      const batch = this.store.motionEvents();
      // The store *replaces* this list and never clears it, so the last
      // batch stays readable forever -- which makes any extra run of this
      // effect a replay of notifications the user already saw. That is not
      // hypothetical: announce() below reads the device's label, which
      // reads store.devices(), which `refresh()` rebuilds on every poll.
      // As a tracked dependency that re-fired every past motion event once
      // per refresh, for as long as the app stayed open.
      //
      // So the batch is the only thing read tracked, and announcing happens
      // untracked. The identity check is the belt to that braces: it makes
      // a replay impossible even if some later edit lets another signal
      // back into the dependency set.
      if (batch === this.lastAnnounced) {
        return;
      }
      this.lastAnnounced = batch;
      untracked(() => this.announce(batch));
    });

    // Ignition switching on or off, the same way.
    effect(() => {
      const batch = this.store.ignitionEvents();
      if (batch === this.lastIgnitionBatch) {
        return;
      }
      this.lastIgnitionBatch = batch;
      untracked(() => this.announceIgnition(batch));
    });

    // Geofence alerts, the same way: each batch announced once, untracked.
    effect(() => {
      const batch = this.geofenceAlerts.batch();
      if (batch === this.lastGeofenceBatch) {
        return;
      }
      this.lastGeofenceBatch = batch;
      untracked(() => this.announceGeofence(batch));
    });
  }

  /**
   * One alert, everywhere it is shown: the pop-up, the notification panel,
   * and the phone's tray. A kind switched off in Settings stops here, so
   * it reaches none of them.
   *
   * The tray is gated on the Settings switch (`active()`), the other two
   * are not -- with phone notifications off the app still says what it
   * saw while it is the thing on screen.
   */
  private raise(alert: Announcement): void {
    if (!this.alerts.wants(alert.kind)) {
      return;
    }
    const { kind, tone, deviceId, text, at } = alert;
    const time = formatAlertTime(at);
    this.alerts.add({ kind, tone, deviceId, text, at });

    const id = this.toastSeq++;
    this.toasts.update((list) => [
      ...list,
      { id, deviceId, moving: tone === 'on', text, time, geofence: alert.geofence },
    ]);
    setTimeout(() => this.dismissToast(id), alert.showMs);

    // The loud alarm, everywhere -- except where the Android app's tray
    // notification is about to play the same sound itself.
    if (!(this.nativeNotifications.loudTray && this.notifications.active())) {
      this.alertSound.play();
    }

    if (this.notifications.active()) {
      const body = `${text} · ${time}`;
      void this.nativeNotifications.notify(alert.title, body, deviceId);
      // A browser is sent start/stop and geofence pushes by the server;
      // ignition has no server push, so the open tab raises its own.
      if (kind === 'ignition') {
        void this.notifications.show(alert.title, body, deviceId);
      }
    }
  }

  /** Longer on screen than a start/stop pop-up -- this is the one someone
   * asked to be told about. */
  private announceGeofence(events: readonly GeofenceEvent[]): void {
    for (const event of events) {
      this.raise({
        kind: 'geofence',
        tone: event.kind === 'enter' ? 'on' : 'off',
        deviceId: event.device_id,
        title: this.language.t('geofence.alert.title'),
        text: this.language.t(
          event.kind === 'exit' ? 'geofence.alert.exit' : 'geofence.alert.enter',
          { vehicle: this.names.labelFor(event.device_id), fence: event.geofence_name },
        ),
        at: parseTime(event.occurred_at) ?? Date.now(),
        showMs: 12_000,
        geofence: event.kind,
      });
    }
  }

  private announceIgnition(events: readonly IgnitionEvent[]): void {
    for (const event of events) {
      const vehicle = this.names.labelFor(event.deviceId);
      this.raise({
        kind: 'ignition',
        tone: event.on ? 'on' : 'off',
        deviceId: event.deviceId,
        title: this.language.t(event.on ? 'alert.ignition.onTitle' : 'alert.ignition.offTitle'),
        text: this.language.t(event.on ? 'alert.ignition.on' : 'alert.ignition.off', { vehicle }),
        at: event.at,
        showMs: 8000,
      });
    }
  }

  /** Called untracked -- see the effect above. */
  private announce(events: readonly MotionEvent[]): void {
    for (const event of events) {
      const vehicle = this.names.labelFor(event.deviceId);
      const text = !event.moving
        ? this.language.t('alert.motion.stop', { vehicle })
        : event.speedKmh
          ? this.language.t('alert.motion.startSpeed', { vehicle, speed: event.speedKmh })
          : this.language.t('alert.motion.start', { vehicle });
      this.raise({
        kind: 'motion',
        tone: event.moving ? 'on' : 'off',
        deviceId: event.deviceId,
        title: this.language.t(event.moving ? 'alert.motion.startTitle' : 'alert.motion.stopTitle'),
        text,
        at: event.at,
        showMs: 6000,
      });
    }
  }

  protected openAlerts(): void {
    this.panelOpen.set(false);
    this.alertsOpen.set(true);
    void this.notifications.refreshPermission();
  }

  /** Read once looked at: the unread dots are still there while the panel
   * is open, and gone the next time. */
  protected closeAlerts(): void {
    if (this.alertsOpen()) {
      this.alertsOpen.set(false);
      this.alerts.markAllRead();
    }
  }

  protected openAlert(entry: AlertEntry): void {
    this.closeAlerts();
    void this.router.navigate(['/devices', entry.deviceId]);
  }

  protected dismissToast(id: number): void {
    this.toasts.update((list) => list.filter((toast) => toast.id !== id));
  }

  /** Header health pill: null until the first refresh answers. */
  protected readonly health = this.store.health;
  /** Whether the live-location socket is connected right now. */
  protected readonly live = this.store.live;
  protected readonly apiState = computed(() => {
    const health = this.health();
    if (!this.store.hasLoaded()) {
      return { label: 'Connecting', cls: 'status-offline' };
    }
    if (this.store.error()) {
      return { label: 'API unreachable', cls: 'status-stale' };
    }
    if (!health) {
      return { label: 'API up', cls: 'status-idle' };
    }
    return health.database === 'ok'
      ? { label: `DB ${health.backend}`, cls: 'status-live' }
      : { label: 'DB unreachable', cls: 'status-stale' };
  });

  /** Icon and label for the current preference, in cycle order. */
  protected readonly themeButton = computed(() => {
    switch (this.theme.preference()) {
      case 'light':
        return { icon: '☀', label: 'Light theme' };
      case 'dark':
        return { icon: '☾', label: 'Dark theme' };
      default:
        return { icon: '◐', label: `System theme (${this.theme.resolved()})` };
    }
  });

  protected signOut(): void {
    // Navigate as soon as local state is cleared rather than waiting on the
    // API: the token is already gone from this browser either way.
    this.auth.signOut().subscribe();
    this.store.clear();
    // The next account on this phone should not read this one's alerts.
    this.alertsOpen.set(false);
    this.alerts.clear();
    void this.router.navigate(['/login']);
  }
}
