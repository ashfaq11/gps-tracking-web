import { Component, ElementRef, TemplateRef, computed, effect, inject, signal, viewChild } from '@angular/core';
import { MatButton, MatFabButton } from '@angular/material/button';
import { MatChipListbox, MatChipOption } from '@angular/material/chips';
import { MatDialog, MatDialogActions, MatDialogContent, MatDialogRef, MatDialogTitle } from '@angular/material/dialog';
import { MatError, MatFormField, MatHint, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatOption, MatSelect } from '@angular/material/select';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { forkJoin, of } from 'rxjs';

import { AddressService } from '../../core/address.service';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { batteryBars, digitsOnly, fixTime, formatNumber, formatSpeed, formatTimestamp, hasGpsLock, needsAttention, positionMayBeOld, parseTime, signalIsFresh, statusOf } from '../../core/format';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { DeviceSubscriptionPanel } from '../device-detail/device-subscription';
import { Language } from '../../core/language.service';
import { DeviceStatus, DeviceWithFix, Fix, User } from '../../core/models';
import { createPoller } from '../../core/polling';
import { DeviceNames } from '../../core/device-names.service';
import { AntiTheftStore } from '../../core/anti-theft-store';
import { TrackingStore, messageFor } from '../../core/tracking-store';
import { environment } from '../../../environments/environment';
import { RelativeTimePipe } from '../../shared/pipes/relative-time.pipe';
import { DeviceName } from '../../shared/ui/device-name';
import { RefreshBar } from '../../shared/ui/refresh-bar';
import { IgnitionBadge } from '../../shared/ui/ignition-badge';
import { IgnitionChip } from '../../shared/ui/ignition-chip';
import { TrackerSignal } from '../../shared/ui/tracker-signal';
import { STATUS_KEYS, StatusBadge } from '../../shared/ui/status-badge';
import { MarkerPreview } from '../../shared/ui/marker-preview';
import { DEFAULT_VEHICLE_ICON, VehicleIcon } from '../../shared/map/vehicle-icons';
import { CardState, cardState } from './card-state';
import { Skeleton } from '../../shared/ui/skeleton';
import { Pagination } from '../../shared/ui/pagination';
import { focusSearchOnSlash } from '../../shared/slash-focus';
import { Notice } from '../../core/notice.service';
import { FormFocus } from '../../shared/ui/form-focus';

const ROW_LIMIT = 100;

type SortKey = 'device' | 'lastSeen' | 'fixes' | 'speed';

/** How the list was left -- search, filter, sort and page -- so opening a
 * vehicle and coming back shows the same list. Kept for this page load only,
 * per account. */
interface ListView {
  user: number | null;
  query: string;
  status: DeviceStatus | 'all' | 'attention';
  sortKey: SortKey;
  sortAsc: boolean;
  page: number;
  pageSize: number;
}
let lastView: ListView | null = null;

@Component({
  selector: 'app-devices',
  imports: [FormFocus, 
    Skeleton,
    Pagination,
    RouterLink,
    FormsModule,
    StatusBadge,
    MarkerPreview,
    IgnitionBadge,
    IgnitionChip,
    TrackerSignal,
    RefreshBar,
    RelativeTimePipe,
    DeviceName,
    TranslatePipe,
    DeviceSubscriptionPanel,
    MatButton,
    MatFabButton,
    MatChipListbox,
    MatChipOption,
    MatDialogTitle,
    MatDialogContent,
    MatDialogActions,
    MatError, MatFormField,
    MatLabel,
    MatHint,
    MatInput,
    MatSelect,
    MatOption,
  ],
  templateUrl: './devices.html',
  styleUrl: './devices.css',
})
export class Devices {
  protected readonly store = inject(TrackingStore);
  private readonly notice = inject(Notice);
  protected readonly antiTheft = inject(AntiTheftStore);
  protected readonly names = inject(DeviceNames);
  protected readonly addresses = inject(AddressService);
  protected readonly language = inject(Language);
  protected readonly formatSpeed = formatSpeed;
  /** A position with no GPS lock is an old one the tracker kept: the row says so instead of naming a place. */
  protected readonly hasGpsLock = hasGpsLock;
  protected readonly positionMayBeOld = positionMayBeOld;

  private readonly api = inject(ApiService);
  protected readonly auth = inject(AuthService);
  protected readonly isAdmin = this.auth.isAdmin;

  /** The device whose subscription drawer is open, or null. Only one is
   * mounted at a time so a 200-row table does not fetch 200 subscriptions. */
  protected readonly subscriptionTarget = signal<string | null>(null);

  // --- pinned vehicles ---------------------------------------------------
  //
  // The star on a row pins that vehicle to the top of the list. Kept in this browser, per account, no server
  // involved; another account signing in here has its own pins.

  private readonly pinKey = computed(() => `gps.pinned.${this.auth.userId() ?? 0}`);
  private readonly pins = signal<ReadonlySet<string>>(new Set());

  protected isPinned(deviceId: string): boolean {
    return this.pins().has(deviceId);
  }

  protected togglePin(deviceId: string): void {
    const next = new Set(this.pins());
    if (!next.delete(deviceId)) next.add(deviceId);
    this.pins.set(next);
    try {
      localStorage.setItem(this.pinKey(), JSON.stringify([...next]));
    } catch {
      /* Private mode or no storage: the pin lasts until the page is closed. */
    }
  }

  private loadPins(): ReadonlySet<string> {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(this.pinKey()) ?? '[]');
      return new Set(Array.isArray(saved) ? saved.filter((x): x is string => typeof x === 'string') : []);
    } catch {
      return new Set();
    }
  }

  protected editSubscription(deviceId: string): void {
    this.subscriptionTarget.set(deviceId);
  }

  // --- add a device (admin) ---------------------------------------------
  //
  // The Devices page is the natural place to look for "add a device" -- it
  // already shows Owner/Unclaimed per row. An owner is optional here: an
  // admin pre-registering a batch of hardware before it is handed to any
  // customer just wants the IMEI (and maybe a label) on record, ready for
  // someone to claim later -- via this drawer's own "Assign" button once it
  // is reporting, or by the customer's own signup. Naming works even for a
  // device that has never reported (`set_device_profile` has no dependency
  // on device_locations), the same way ownership doesn't either.
  //
  // Unlike self-signup, neither path here requires the device to have
  // reported yet -- the same relaxation the Users page's own device picker
  // already allows.

  protected readonly addDeviceOpen = signal(false);
  private readonly dialog = inject(MatDialog);
  private readonly addDeviceTemplate = viewChild.required<TemplateRef<unknown>>('addDeviceDialog');
  private addDeviceDialogRef: MatDialogRef<unknown> | null = null;
  /** IMEI is numeric only -- bound directly in the template. */
  protected readonly digitsOnly = digitsOnly;
  protected readonly addDeviceId = signal('');
  protected readonly addDeviceName = signal('');
  protected readonly addDeviceUserId = signal<number | null>(null);
  protected readonly addDeviceSaving = signal(false);
  protected readonly addDeviceError = signal<string | null>(null);
  protected readonly assignableUsers = signal<User[]>([]);

  /** Opens the drawer, optionally pre-filled with an already-listed but
   * unclaimed device -- the "Assign" button next to that badge in the
   * table. A fresh IMEI (the header button) starts it blank. */
  protected openAddDevice(deviceId?: string): void {
    this.addDeviceId.set(deviceId ?? '');
    this.addDeviceName.set('');
    this.addDeviceUserId.set(null);
    this.addDeviceError.set(null);
    this.addDeviceOpen.set(true);
    this.addDeviceDialogRef = this.dialog.open(this.addDeviceTemplate(), {
      width: '480px',
      maxWidth: '94vw',
      ariaLabelledBy: 'add-device-title',
      autoFocus: 'first-tabbable',
    });
    this.addDeviceDialogRef.afterClosed().subscribe(() => {
      this.addDeviceOpen.set(false);
      this.addDeviceDialogRef = null;
    });
    if (!this.assignableUsers().length) {
      this.api.users().subscribe({
        // Admins see every device already; assigning one to an admin
        // account would be a no-op that only confuses the picker.
        next: (users) => this.assignableUsers.set(users.filter((u) => u.role !== 'admin')),
        error: () => {
          /* The picker just stays empty; the form still reports its own errors. */
        },
      });
    }
  }

  protected closeAddDevice(): void {
    this.addDeviceDialogRef?.close();
  }

  protected submitAddDevice(): void {
    const deviceId = this.addDeviceId().trim();
    const name = this.addDeviceName().trim();
    const userId = this.addDeviceUserId();
    if (!deviceId) {
      this.addDeviceError.set(this.language.t('devices.addDevice.error.imei'));
      return;
    }
    const target = userId === null ? null : this.assignableUsers().find((u) => u.id === userId);
    if (userId !== null && !target) {
      return;
    }
    // Assigning an owner and naming the device are independent -- claiming
    // it is the only action that requires a target, so a device can be
    // added with just a label, just an owner, or both.
    if (!target && !name) {
      this.addDeviceError.set(this.language.t('devices.addDevice.error.empty'));
      return;
    }

    this.addDeviceError.set(null);
    this.addDeviceSaving.set(true);
    const claim = target
      ? this.api.updateUser(target.id, {
          devices: target.devices.includes(deviceId) ? target.devices : [...target.devices, deviceId],
        })
      : of(null);
    const rename = name ? this.api.updateDeviceProfile(deviceId, { name }) : of(null);

    forkJoin([claim, rename]).subscribe({
      next: () => {
        this.addDeviceSaving.set(false);
        this.addDeviceDialogRef?.close();
        this.store.refresh();
        this.notice.saved();
      },
      error: (error: unknown) => {
        this.addDeviceSaving.set(false);
        this.addDeviceError.set(messageFor(error));
      },
    });
  }

  protected readonly formatNumber = formatNumber;

  /** What the table lists: the fleet (archived vehicles are not in it; an admin manages them on the Archive vehicles page). */
  private readonly source = computed<DeviceWithFix[]>(() => this.store.fleet());

  /** Google Maps walking directions from wherever the viewer is to the vehicle
   * ("find my vehicle"): a free link, no API key, opens the Maps app on a phone. */
  protected directionsUrl(lat: number, lng: number): string {
    return `https://www.google.com/maps/dir/?api=1&destination=${lat.toFixed(6)},${lng.toFixed(6)}&travelmode=walking`;
  }

  protected mapsUrl(lat: number, lng: number): string {
    return `https://www.google.com/maps?q=${lat.toFixed(6)},${lng.toFixed(6)}`;
  }

  /** The phone's share sheet where there is one, else the text on the clipboard: the name, when the
   * position was taken and, for an offline vehicle or one with no GPS lock, that it is the last known one. */
  protected async shareLocation(name: string, fix: Fix, lastSeen: string | null | undefined): Promise<void> {
    const url = this.mapsUrl(fix.latitude, fix.longitude);
    const old = positionMayBeOld(fix) || statusOf(lastSeen) === 'offline';
    const text = [name, formatTimestamp(fixTime(fix)), old ? this.language.t('share.lastKnown') : null]
      .filter((line): line is string => !!line)
      .join('\n');
    try {
      if (navigator.share) {
        await navigator.share({ title: name, text, url });
      } else {
        await navigator.clipboard.writeText(`${text}\n${url}`);
      }
    } catch {
      /* Cancelled share sheet or blocked clipboard: nothing to undo. */
    }
  }

  /** "Battery low · Weak signal" in words, only when a tracker needs a look (as on the app's card). */
  protected attentionText(device: DeviceWithFix['device']): string | null {
    if (!needsAttention(device)) return null;
    const parts: string[] = [];
    if ((batteryBars(device) ?? 6) <= 2) parts.push(this.language.t('signal.attention.battery'));
    if ((device.gsm_level ?? 4) <= 1) parts.push(this.language.t('signal.attention.signal'));
    return parts.join(' · ') || null;
  }

  /** A tracker whose signal is current but that sends no battery reading (some models never do). */
  protected batteryNotReported(device: DeviceWithFix['device']): boolean {
    return signalIsFresh(device) && device.gsm_level != null && batteryBars(device) == null;
  }

  /** The card edge's state for one row (see card-state.ts). */
  protected stateOf(device: DeviceWithFix['device']): CardState {
    return cardState(device.last_seen, device.halted_since);
  }

  /** The vehicle's own icon (car, bike, truck...), the default when none is chosen. */
  protected iconOf(device: DeviceWithFix['device']): VehicleIcon {
    return device.icon ?? DEFAULT_VEHICLE_ICON;
  }

  protected isOffline(lastSeen: string | null): boolean {
    return statusOf(lastSeen) === 'offline';
  }

  /** 'all' has no translation key -- it is this filter's own option, not a
   * device status. */
  protected filterLabel(option: DeviceStatus | 'all'): string {
    return this.language.t(option === 'all' ? 'devices.filter.all' : STATUS_KEYS[option]);
  }

  protected readonly query = signal('');
  protected readonly statusFilter = signal<DeviceStatus | 'all' | 'attention'>('all');
  /** Trackers with a very low battery or very weak signal (see needsAttention). */
  protected readonly attentionCount = computed(() => this.store.fleet().filter((e) => needsAttention(e.device)).length);
  protected readonly sortKey = signal<SortKey>('lastSeen');
  protected readonly sortAsc = signal(false);
  protected readonly refreshMs = signal(environment.refreshMs);

  protected readonly filters: readonly (DeviceStatus | 'all')[] = [
    'all',
    'live',
    'idle',
    'stale',
    'offline',
  ];

  /** The fleet is filtered and sorted in full, but only one slice is rendered. */
  protected readonly page = signal(1);
  protected readonly pageSize = signal(ROW_LIMIT);
  protected readonly pageSizeOptions = [20, 50, 100];
  protected readonly shownRows = computed(() => {
    const pages = Math.max(1, Math.ceil(this.rows().length / this.pageSize()));
    const page = Math.min(this.page(), pages);
    const start = (page - 1) * this.pageSize();
    return this.rows().slice(start, start + this.pageSize());
  });

  protected setQuery(value: string): void {
    this.query.set(value);
    this.page.set(1);
  }

  protected setStatusFilter(value: DeviceStatus | 'all' | 'attention'): void {
    this.statusFilter.set(value);
    this.page.set(1);
  }

  protected goToPage(page: number): void {
    const pages = Math.max(1, Math.ceil(this.rows().length / this.pageSize()));
    this.page.set(Math.min(Math.max(1, page), pages));
  }

  protected setPageSize(size: number): void {
    this.pageSize.set(size);
    this.page.set(1);
  }

  protected readonly rows = computed(() => {
    const needle = this.query().trim().toLowerCase();
    const status = this.statusFilter();
    const key = this.sortKey();
    const direction = this.sortAsc() ? 1 : -1;

    const filtered = this.source().filter((entry) => {
      // Search the name as well as the id: once devices are named, the id is
      // the thing nobody remembers.
      const matchesQuery = this.names.matches(entry.device.device_id, needle);
      const matchesStatus =
        status === 'all' ||
        (status === 'attention' ? needsAttention(entry.device) : statusOf(entry.device.last_seen) === status);
      return matchesQuery && matchesStatus;
    });

    // Sorting by "device" means sorting by what is on screen, which is the
    // name where one is set.
    const pins = this.pins();
    return filtered
      .map((entry) => ({ ...entry, label: this.names.labelFor(entry.device.device_id) }))
      .sort((a, b) => direction * compare(a, b, key))
      // Pinned first; the sort above is kept within each group (Array.sort is stable).
      .sort((a, b) => Number(pins.has(b.device.device_id)) - Number(pins.has(a.device.device_id)));
  });

  // Off by default -- a plain browse should not keep polling in the
  // background; Refresh and the Auto toggle are right there if wanted.
  protected readonly poller = createPoller(
    (manual) => (manual ? this.store.refresh() : this.store.refreshIfStale()),
    this.refreshMs,
    false,
  );

  private readonly searchBox = viewChild<ElementRef<HTMLInputElement>>('searchBox');

  constructor() {
    focusSearchOnSlash(() => this.searchBox()?.nativeElement);
    const saved = lastView;
    if (saved && saved.user === (this.auth.userId() ?? null)) {
      this.query.set(saved.query);
      this.statusFilter.set(saved.status);
      this.sortKey.set(saved.sortKey);
      this.sortAsc.set(saved.sortAsc);
      this.page.set(saved.page);
      this.pageSize.set(saved.pageSize);
    }
    effect(() => {
      lastView = {
        user: this.auth.userId() ?? null,
        query: this.query(),
        status: this.statusFilter(),
        sortKey: this.sortKey(),
        sortAsc: this.sortAsc(),
        page: this.page(),
        pageSize: this.pageSize(),
      };
    });
    this.pins.set(this.loadPins());
    this.store.refreshIfStale();
    this.antiTheft.ensureLoaded();
  }

  protected sortBy(key: SortKey): void {
    if (this.sortKey() === key) {
      this.sortAsc.update((asc) => !asc);
      return;
    }
    this.sortKey.set(key);
    // Identifiers read best A-Z; everything else is most-interesting-first.
    this.sortAsc.set(key === 'device');
  }

  protected indicator(key: SortKey): string {
    return this.sortKey() === key ? (this.sortAsc() ? '↑' : '↓') : '';
  }
}

type Row = DeviceWithFix & { label: string };

function compare(a: Row, b: Row, key: SortKey): number {
  switch (key) {
    case 'device':
      return a.label.localeCompare(b.label);
    case 'fixes':
      return a.device.fix_count - b.device.fix_count;
    case 'speed':
      return (a.latest?.speed_kmh ?? -1) - (b.latest?.speed_kmh ?? -1);
    case 'lastSeen':
    default:
      // A device that has never reported (last_seen null) sorts as the
      // oldest, not as NaN -- Date.parse(null) would coerce to "null" and
      // parse to NaN, leaving the row's position among equals undefined.
      return (parseTime(a.device.last_seen) ?? -Infinity) - (parseTime(b.device.last_seen) ?? -Infinity);
  }
}
