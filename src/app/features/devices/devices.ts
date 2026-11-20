import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { forkJoin, of } from 'rxjs';

import { AddressService } from '../../core/address.service';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { digitsOnly, formatNumber, formatSpeed, needsAttention, parseTime, statusOf } from '../../core/format';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { DeviceSubscriptionPanel } from '../device-detail/device-subscription';
import { Language } from '../../core/language.service';
import { Device, DeviceStatus, DeviceWithFix, User } from '../../core/models';
import { createPoller } from '../../core/polling';
import { DeviceNames } from '../../core/device-names.service';
import { TrackingStore, messageFor } from '../../core/tracking-store';
import { environment } from '../../../environments/environment';
import { RelativeTimePipe } from '../../shared/pipes/relative-time.pipe';
import { DeviceName } from '../../shared/ui/device-name';
import { RefreshBar } from '../../shared/ui/refresh-bar';
import { IgnitionBadge } from '../../shared/ui/ignition-badge';
import { TrackerSignal } from '../../shared/ui/tracker-signal';
import { STATUS_KEYS, StatusBadge } from '../../shared/ui/status-badge';
import { Skeleton } from '../../shared/ui/skeleton';

const ROW_LIMIT = 100;

type SortKey = 'device' | 'lastSeen' | 'fixes' | 'speed';

@Component({
  selector: 'app-devices',
  imports: [
    Skeleton,
    RouterLink,
    FormsModule,
    StatusBadge,
    IgnitionBadge,
    TrackerSignal,
    RefreshBar,
    RelativeTimePipe,
    DeviceName,
    TranslatePipe,
    DeviceSubscriptionPanel,
  ],
  templateUrl: './devices.html',
  styleUrl: './devices.css',
})
export class Devices {
  protected readonly store = inject(TrackingStore);
  protected readonly names = inject(DeviceNames);
  protected readonly addresses = inject(AddressService);
  protected readonly language = inject(Language);
  protected readonly formatSpeed = formatSpeed;

  private readonly api = inject(ApiService);
  protected readonly auth = inject(AuthService);
  protected readonly isAdmin = this.auth.isAdmin;

  /** The device whose subscription drawer is open, or null. Only one is
   * mounted at a time so a 200-row table does not fetch 200 subscriptions. */
  protected readonly subscriptionTarget = signal<string | null>(null);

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
    this.addDeviceOpen.set(false);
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
        this.addDeviceOpen.set(false);
        this.store.refresh();
      },
      error: (error: unknown) => {
        this.addDeviceSaving.set(false);
        this.addDeviceError.set(messageFor(error));
      },
    });
  }

  protected readonly formatNumber = formatNumber;

  // --- archive (admin) ----------------------------------------------------
  //
  // A vehicle that is sold or returned is hidden from the lists and the map
  // rather than deleted: its history stays, and "Archived" brings it back.

  /** Showing the archived vehicles instead of the normal list. */
  protected readonly showArchived = signal(false);
  private readonly archivedDevices = signal<Device[] | null>(null);
  protected readonly archivedLoading = signal(false);
  protected readonly archiveError = signal<string | null>(null);

  protected toggleArchived(): void {
    const on = !this.showArchived();
    this.showArchived.set(on);
    this.archiveError.set(null);
    if (on) {
      this.loadArchived();
    }
  }

  private loadArchived(): void {
    this.archivedLoading.set(true);
    this.api.devices(true).subscribe({
      next: (devices) => {
        this.archivedDevices.set(devices);
        this.archivedLoading.set(false);
      },
      error: (error: unknown) => {
        this.archiveError.set(messageFor(error));
        this.archivedLoading.set(false);
      },
    });
  }

  protected setArchived(deviceId: string, archived: boolean): void {
    if (archived && !window.confirm(this.language.t('devices.archive.confirm'))) {
      return;
    }
    this.archiveError.set(null);
    this.api.setDeviceArchived(deviceId, archived).subscribe({
      next: () => {
        this.store.refresh();
        if (this.showArchived()) {
          this.loadArchived();
        } else {
          this.archivedDevices.set(null);
        }
      },
      error: (error: unknown) => this.archiveError.set(messageFor(error)),
    });
  }

  /** What the table lists: the fleet, or (admin, "Archived") the hidden vehicles, which have no live position. */
  private readonly source = computed<DeviceWithFix[]>(() =>
    this.showArchived()
      ? (this.archivedDevices() ?? []).map((device) => ({ device, latest: null }))
      : this.store.fleet(),
  );

  /** Google Maps walking directions from wherever the viewer is to the vehicle
   * ("find my vehicle"): a free link, no API key, opens the Maps app on a phone. */
  protected directionsUrl(lat: number, lng: number): string {
    return `https://www.google.com/maps/dir/?api=1&destination=${lat.toFixed(6)},${lng.toFixed(6)}&travelmode=walking`;
  }

  protected mapsUrl(lat: number, lng: number): string {
    return `https://www.google.com/maps?q=${lat.toFixed(6)},${lng.toFixed(6)}`;
  }

  /** The phone's share sheet where there is one, else the link on the clipboard. */
  protected async shareLocation(name: string, fix: { latitude: number; longitude: number }): Promise<void> {
    const url = this.mapsUrl(fix.latitude, fix.longitude);
    try {
      if (navigator.share) {
        await navigator.share({ title: name, text: name, url });
      } else {
        await navigator.clipboard.writeText(`${name}\n${url}`);
      }
    } catch {
      /* Cancelled share sheet or blocked clipboard: nothing to undo. */
    }
  }

  /** "Battery low · Weak signal" in words, only when a tracker needs a look (as on the app's card). */
  protected attentionText(device: DeviceWithFix['device']): string | null {
    if (!needsAttention(device)) return null;
    const parts: string[] = [];
    if ((device.battery_level ?? 6) <= 2) parts.push(this.language.t('signal.attention.battery'));
    if ((device.gsm_level ?? 4) <= 1) parts.push(this.language.t('signal.attention.signal'));
    return parts.join(' · ') || null;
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

  /** The table draws this many rows until "Show all": a 500-vehicle fleet drew
   * (and kept re-checking) every one of them. Search and filters still cover all. */
  protected readonly rowLimit = signal(ROW_LIMIT);
  protected readonly shownRows = computed(() => this.rows().slice(0, this.rowLimit()));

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
    return filtered
      .map((entry) => ({ ...entry, label: this.names.labelFor(entry.device.device_id) }))
      .sort((a, b) => direction * compare(a, b, key));
  });

  // Off by default -- a plain browse should not keep polling in the
  // background; Refresh and the Auto toggle are right there if wanted.
  protected readonly poller = createPoller(
    (manual) => (manual ? this.store.refresh() : this.store.refreshIfStale()),
    this.refreshMs,
    false,
  );

  constructor() {
    this.store.refreshIfStale();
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
