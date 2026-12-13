import { Location, NgTemplateOutlet } from '@angular/common';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatRipple } from '@angular/material/core';
import {
  Component,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
  ElementRef,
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

import { AlertCenter } from './core/alert-center.service';
import { AlertFeed } from './core/alert-feed.service';
import { AlertKind, AlertTone, describeAlert } from './core/alert-text';
import { AlertSound } from './core/alert-sound.service';
import { AndroidBack } from './core/android-back.service';
import { ApiActivity } from './core/api-activity';
import { Presence } from './core/presence.service';
import { AuthService } from './core/auth.service';
import { DeviceNames } from './core/device-names.service';
import { formatAlertTime, parseTime } from './core/format';
import { Feature, ServerAlert } from './core/models';
import { Language } from './core/language.service';
import { MapEngine } from './core/map-engine.service';
import { NativeChrome } from './core/native-chrome.service';
import { createPoller } from './core/polling';
import { BatterySaver } from './core/battery-saver.service';
import { NativeNotifications } from './core/native-notifications.service';
import { PageTitleStrategy } from './core/page-title.strategy';
import { SupportUnread } from './core/support-unread.service';
import { Theme } from './core/theme.service';
import { TrackingStore } from './core/tracking-store';
import { VehicleNotifications } from './core/vehicle-notifications.service';
import { TranslatePipe } from './shared/pipes/translate.pipe';
import { startTableCards } from './shared/table-cards';
import { watchTopCornerInset } from './shared/top-corner-inset';
import { AlertsBell } from './shared/ui/alerts-bell';
import { AnnouncementBanner } from './shared/ui/announcement-banner';
import { OfflineBanner } from './shared/ui/offline-banner';
import { FirstRunTour } from './shared/ui/first-run-tour';
import { AlertMapDialog } from './shared/ui/alert-map-dialog';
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
  /** Overspeed or harsh driving: something to look at. */
  warn?: boolean;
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
  | 'gear'
  | 'bell';

/** A section of the Settings page, reached as a sub-item of the Settings
 * link rather than from a second menu inside the page itself. */
/** The screens on the phone's bottom bar, in order. */
export const BOTTOM_NAV_PATHS = ['/dashboard', '/devices', '/map', '/history'] as const;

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
  /** Hidden when an admin switched this everyday feature off for the account. */
  feature?: Feature;
  /** Visible only to administrators, even inside a shared navigation section. */
  adminOnly?: boolean;
  /** A count shown beside the label (support: tickets with something unread). */
  badge?: 'support';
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
      { path: '/dashboard', labelKey: 'nav.dashboard', icon: 'grid', hintKey: 'nav.dashboard.hint' },
      { path: '/map', labelKey: 'nav.liveMap', icon: 'pin', hintKey: 'nav.liveMap.hint' },
      { path: '/devices', labelKey: 'nav.devices', icon: 'list', hintKey: 'nav.devices.hint' },
      { path: '/history', labelKey: 'nav.history', icon: 'history', hintKey: 'nav.history.hint', feature: 'history' },
      { path: '/geofences', labelKey: 'nav.geofences', icon: 'fence', hintKey: 'nav.geofences.hint', geofences: true },
    ],
  },
  {
    titleKey: 'nav.section.insights',
    adminOnly: false,
    items: [
      { path: '/reports', labelKey: 'nav.reports', icon: 'report', hintKey: 'nav.reports.hint' },
      { path: '/notifications', labelKey: 'nav.notifications', icon: 'bell', hintKey: 'nav.notifications.hint' },
      { path: '/position-storage', labelKey: 'nav.positionStorage', icon: 'report', hintKey: 'nav.positionStorage.hint', adminOnly: true },
    ],
  },
  {
    titleKey: 'nav.group.people',
    adminOnly: true,
    items: [
      { path: '/users', labelKey: 'nav.users', icon: 'users', hintKey: 'nav.users.hint' },
      { path: '/orders', labelKey: 'nav.orders', icon: 'box', hintKey: 'nav.orders.hint' },
      { path: '/renewals', labelKey: 'nav.renewals', icon: 'report', hintKey: 'nav.renewals.hint' },
      { path: '/tracker-rate', labelKey: 'nav.trackerRate', icon: 'list', hintKey: 'nav.trackerRate.hint' },
    ],
  },
  {
    titleKey: 'nav.group.operations',
    adminOnly: true,
    items: [
      { path: '/trackers', labelKey: 'nav.trackers', icon: 'shield', hintKey: 'nav.trackers.hint' },
      { path: '/attention', labelKey: 'nav.attention', icon: 'shield', hintKey: 'nav.attention.hint' },
      { path: '/archive-vehicles', labelKey: 'nav.archive', icon: 'box', hintKey: 'nav.archive.hint' },
      { path: '/engine-log', labelKey: 'nav.engineLog', icon: 'shield', hintKey: 'nav.engineLog.hint' },
      { path: '/announcements', labelKey: 'nav.announcements', icon: 'bell', hintKey: 'nav.announcements.hint' },
    ],
  },
  {
    titleKey: 'nav.group.diagnostics',
    adminOnly: true,
    items: [
      { path: '/system', labelKey: 'nav.system', icon: 'grid', hintKey: 'nav.system.hint' },
      { path: '/audit', labelKey: 'nav.audit', icon: 'shield', hintKey: 'nav.audit.hint' },
      { path: '/security', labelKey: 'nav.security', icon: 'shield', hintKey: 'nav.security.hint' },
      { path: '/logs', labelKey: 'nav.logs', icon: 'list', hintKey: 'nav.logs.hint' },
      { path: '/crashes', labelKey: 'nav.crashes', icon: 'shield', hintKey: 'nav.crashes.hint' },
    ],
  },
  {
    titleKey: 'nav.section.help',
    adminOnly: false,
    items: [
      { path: '/order', labelKey: 'nav.order', icon: 'cart', hintKey: 'nav.order.hint', feature: 'shop' },
      { path: '/support', labelKey: 'nav.support', icon: 'list', hintKey: 'nav.support.hint', badge: 'support' },
    ],
  },
  {
    titleKey: 'nav.section.preferences',
    adminOnly: false,
    items: [
      {
        path: '/settings',
        labelKey: 'nav.settings',
        icon: 'gear',
        hintKey: 'nav.settings.hint',
        children: [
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
];;

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, NgTemplateOutlet, MatButton, MatIconButton, MatRipple, TranslatePipe, AlertsBell, AlertsPanel, AlertMapDialog, AnnouncementBanner, OfflineBanner, FirstRunTour],
  templateUrl: './app.html',
  styleUrls: ['./app.css', './bottom-nav.css'],
})
export class App {
  private readonly auth = inject(AuthService);
  private readonly store = inject(TrackingStore);
  private readonly router = inject(Router);
  protected readonly theme = inject(Theme);
  protected readonly saver = inject(BatterySaver);
  protected readonly language = inject(Language);
  // Injected here, not just on the Settings page, so the watcher starts at
  // app boot rather than waiting for someone to open a lazy-loaded route --
  // a preference already on from a previous session must take effect
  // immediately, not only after a visit to /settings. Language works the
  // same way: the root `lang` attribute and date/number formatting must be
  // right from the first render, not just after a Settings visit.
  protected readonly notifications = inject(VehicleNotifications);
  protected readonly alerts = inject(AlertCenter);
  protected readonly support = inject(SupportUnread);
  private readonly nativeNotifications = inject(NativeNotifications);
  private readonly topCorner = viewChild<ElementRef<HTMLElement>>('topCorner');
  private readonly alertSound = inject(AlertSound);
  protected readonly androidBack = inject(AndroidBack);
  private readonly nativeChrome = inject(NativeChrome);
  private readonly names = inject(DeviceNames);
  private readonly alertFeed = inject(AlertFeed);
  private lastFeedBatch: readonly ServerAlert[] | null = null;

  /** The notification panel: what was announced, and why nothing is
   * reaching the phone's tray if it is not. */
  protected readonly alertsOpen = signal(false);

  protected readonly signedIn = this.auth.isAuthenticated;
  /** An admin is looking in as another account (read-only). */
  protected readonly viewing = this.auth.viewing;

  protected exitView(): void {
    this.auth.endView().subscribe(() => void this.router.navigate(['/users']));
  }

  /** A screen's code still downloading -- the first visit, before the
   * background preload has fetched it. */
  private readonly navigating = signal(false);
  private readonly apiActivity = inject(ApiActivity);
  // Says the dashboard is open (the Users page's "last active"); it starts itself once injected.
  private readonly presence = inject(Presence);
  /** The loading bar: data still on its way from the API, or a screen. */
  protected readonly loading = computed(() => this.apiActivity.visible() || this.navigating());
  protected readonly username = this.auth.username;
  protected readonly displayName = this.auth.displayName;
  protected readonly role = this.auth.role;
  protected readonly isAdmin = this.auth.isAdmin;
  /** Google-style account switcher in the application header. */
  protected readonly profileMenuOpen = signal(false);
  protected readonly profileInitials = computed(() => {
    const name = (this.displayName() || this.username() || 'U').trim();
    const parts = name.split(/[\s._-]+/).filter(Boolean);
    return (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : name.slice(0, 2))
      .toUpperCase();
  });

  /** Sections, and items, this account may actually reach. */
  protected readonly sections = computed(() => {
    const geofences = this.auth.canUseGeofences();
    const readOnly = this.auth.isReadOnly();
    return NAV.filter((section) => !section.adminOnly || this.isAdmin()).map((section) => ({
      ...section,
      items: section.items
        .filter((item) => (!item.adminOnly || this.isAdmin()) && (!item.geofences || geofences) && (!item.feature || this.auth.hasFeature(item.feature)))
        // An older server without the support route: no dead link.
        .filter((item) => item.badge !== 'support' || this.support.available())
        .map((item) =>
          // A read-only account cannot add, rename or re-icon vehicles.
          readOnly && item.children
            ? { ...item, children: item.children.filter((c) => c.section !== 'addDevice' && c.section !== 'deviceNames') }
            : item,
        ),
    }));
  });

  /** The phone's bottom bar: these four, when this account may reach them (a feature switched off hides its item). */
  protected readonly bottomItems = computed(() => {
    const reachable = new Map(this.sections().flatMap((section) => section.items).map((item) => [item.path, item]));
    return BOTTOM_NAV_PATHS.map((path) => reachable.get(path)).filter((item): item is NavItem => !!item);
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
  /** The More sheet over the bottom bar (phones and tablets): every screen not on the bar, grouped. */
  protected readonly moreOpen = signal(false);
  protected readonly moreQuery = signal('');
  /** The sheet's groups: the side panel's, minus the bar's own screens, narrowed by the search box. */
  protected readonly moreSections = computed(() => {
    const onBar = new Set<string>(BOTTOM_NAV_PATHS);
    const query = this.moreQuery().trim().toLowerCase();
    return this.sections()
      .map((section) => ({
        ...section,
        items: section.items.filter(
          (item) =>
            !onBar.has(item.path) &&
            (!query ||
              this.language.t(item.labelKey).toLowerCase().includes(query) ||
              this.language.t(item.hintKey).toLowerCase().includes(query)),
        ),
      }))
      .filter((section) => section.items.length > 0);
  });
  /** A search box is worth its space only in a long menu (an admin's). */
  protected readonly moreSearchable = computed(
    () => this.sections().reduce((count, section) => count + section.items.length, 0) - BOTTOM_NAV_PATHS.length > 8,
  );
  protected readonly navCollapsed = signal(false);
  protected readonly expandedItemPath = signal<string | null>(null);

  /**
   * In-app toasts for each new alert in the server's history (AlertFeed) --
   * no service worker, no browser permission, no push service in the loop.
   * See VehicleNotifications for the OS-push version of start/stop and
   * geofence alerts (browser tabs only -- Android's WebView cannot receive
   * Web Push), and NativeNotifications for the Android-tray version, fired
   * from the same place below rather than delivered by a server.
   */
  protected readonly toasts = signal<MotionToast[]>([]);
  private toastSeq = 0;

  constructor() {
    // Nearly every signed-in screen opens on a map: fetch its code as soon
    // as the first frame is up, so the map is ready by the time it is shown.
    const mapEngine = inject(MapEngine);
    afterNextRender(() => mapEngine.warmUp());
    // Data tables turn into one card per row on phones (see styles.css).
    afterNextRender(() =>
      startTableCards(() => ({ more: this.language.t('table.card.more'), less: this.language.t('table.card.less') })),
    );
    // Page headers keep clear of the floating top-right buttons on wide screens. The corner
    // exists only while signed in, hence the effect rather than a one-off measurement.
    effect((onCleanup) => {
      const corner = this.topCorner()?.nativeElement;
      if (corner) onCleanup(watchTopCornerInset(corner));
    });

    // "(3) Live map - GPS Tracking": new alerts show on a background tab.
    const pageTitle = inject(PageTitleStrategy);
    effect(() => pageTitle.setUnread(this.signedIn() ? this.alerts.unread() : 0));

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
        this.moreOpen.set(false);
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
      if (this.moreOpen()) {
        this.moreOpen.set(false);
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

    // New alerts from the server's history, each batch announced once. The
    // batch is the only thing read tracked and announcing happens untracked:
    // announcing reads the device's label, which reads store.devices(),
    // which a refresh rebuilds -- as a tracked dependency that re-announced
    // every past alert once per refresh. The identity check is the belt to
    // those braces.
    effect(() => {
      const batch = this.alertFeed.batch();
      if (batch === this.lastFeedBatch) {
        return;
      }
      this.lastFeedBatch = batch;
      untracked(() => this.announce(batch));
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

    const id = this.toastSeq++;
    this.toasts.update((list) => [
      ...list,
      { id, deviceId, moving: tone === 'on', warn: tone === 'warn', text, time, geofence: alert.geofence },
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
      // ignition, overspeed and harsh driving have no server push, so the
      // open tab raises its own.
      if (kind === 'ignition' || kind === 'overspeed' || kind === 'harsh') {
        void this.notifications.show(alert.title, body, deviceId);
      }
    }
  }

  /** Called untracked -- see the effect above. */
  private announce(alerts: readonly ServerAlert[]): void {
    for (const alert of alerts) {
      const view = describeAlert(alert, this.names.labelFor(alert.device_id), (key, params) =>
        this.language.t(key, params),
      );
      this.raise({
        kind: view.group,
        tone: view.tone,
        deviceId: alert.device_id,
        title: view.title,
        text: view.text,
        at: parseTime(alert.occurred_at) ?? Date.now(),
        // Longer on screen for what someone asked to be told about, or has to look at.
        showMs: view.group === 'geofence' ? 12_000 : view.tone === 'warn' ? 10_000 : 6000,
        geofence:
          alert.kind === 'geofence_exit' ? 'exit' : alert.kind === 'geofence_enter' ? 'enter' : undefined,
      });
    }
  }

  /** Opens or closes the More sheet, fresh each time (no search left over from last time). */
  protected toggleMore(): void {
    const open = !this.moreOpen();
    this.panelOpen.set(false);
    this.moreQuery.set('');
    this.moreOpen.set(open);
    // Focus moves into the sheet (not to the search box, which would pop up a phone's keyboard).
    if (open) setTimeout(() => document.getElementById('more-sheet')?.focus());
  }

  protected openAlerts(): void {
    this.panelOpen.set(false);
    this.moreOpen.set(false);
    this.alertsOpen.set(true);
    this.alerts.refresh();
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

  /** "View all": the full history, by day, kind and vehicle. */
  protected openHistory(): void {
    this.closeAlerts();
    void this.router.navigate(['/notifications']);
  }

  /** The alert opened from the bell's panel, on a map (an ignition switch has its position looked up). */
  protected readonly shownAlert = signal<ServerAlert | null>(null);

  protected openAlert(alert: ServerAlert): void {
    this.closeAlerts();
    this.shownAlert.set(alert);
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
        return { icon: '☀', label: this.language.t('app.theme.light') };
      case 'dark':
        return { icon: '☾', label: this.language.t('app.theme.dark') };
      default:
        return { icon: '◐', label: this.language.t('app.theme.system', { mode: this.language.t('app.theme.mode.' + this.theme.resolved()) }) };
    }
  });

  protected signOut(): void {
    this.profileMenuOpen.set(false);
    // Navigate as soon as local state is cleared rather than waiting on the
    // API: the token is already gone from this browser either way.
    this.auth.signOut().subscribe();
    this.store.clear();
    // The next account on this phone should not read this one's alerts.
    this.alertsOpen.set(false);
    this.alerts.reset();
    void this.router.navigate(['/login']);
  }
}
