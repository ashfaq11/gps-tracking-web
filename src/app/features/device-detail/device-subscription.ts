import { Component, effect, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { formatTimestamp, isoFromIstInput, istInputFromIso } from '../../core/format';
import {
  DeviceSubscription,
  DeviceSubscriptionHistoryEntry,
  DeviceSubscriptionUpdate,
} from '../../core/models';
import { messageFor } from '../../core/tracking-store';
import { RelativeTimePipe } from '../../shared/pipes/relative-time.pipe';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { Loading } from '../../shared/ui/loading';
import { ErrorAlert } from '../../shared/ui/error-alert';
import { FormFocus } from '../../shared/ui/form-focus';

/** `datetime-local` <-> ISO, always as IST wall-clock -- the zone every
 * other time on screen is shown in, whatever the browser's own zone. */
const isoToLocalInput = istInputFromIso;
const localInputToIso = isoFromIstInput;

interface Draft {
  /** '' means "use the default term" for subscriptionEndDate specifically. */
  subscriptionEndDate: string;
  installedAt: string;
  simExpiryDate: string;
}

const EMPTY: Draft = { subscriptionEndDate: '', installedAt: '', simExpiryDate: '' };

/**
 * A device's subscription status, installed/SIM-expiry dates and, for an
 * admin, the share code and renewal history -- everything
 * api/routers/devices.py's subscription endpoints expose.
 *
 * A non-admin gets the same card read-only: the dates only (the server
 * leaves the share code out for them, and the history and every write
 * stay admin-gated there), so an owner can see when their tracker or its
 * SIM runs out without being able to change it.
 */
@Component({
  selector: 'app-device-subscription',
  imports: [FormFocus, ErrorAlert, Loading, FormsModule, RelativeTimePipe,
    TranslatePipe,
  ],
  templateUrl: './device-subscription.html',
  styleUrl: './device-subscription.css',
})
export class DeviceSubscriptionPanel {
  readonly deviceId = input.required<string>();
  /**
   * False renders the drawer only, with no summary card -- how the Devices
   * list uses it, where the row itself is already the summary.
   */
  readonly showCard = input(true);
  /** Open the edit form as soon as the current values have loaded. */
  readonly autoEdit = input(false);
  /** Fires when the drawer closes, so a caller that mounted this on demand
   * can unmount it again. */
  readonly closed = output<void>();
  /** Fires after every successful write, so a caller showing the same
   * dates elsewhere (Settings' table) can update in step. */
  readonly changed = output<DeviceSubscription>();

  private readonly api = inject(ApiService);
  protected readonly auth = inject(AuthService);

  protected readonly details = signal<DeviceSubscription | null>(null);
  protected readonly history = signal<DeviceSubscriptionHistoryEntry[]>([]);
  /** The whole section: closed until asked for. */
  protected readonly open = signal(false);
  protected readonly historyOpen = signal(false);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly editing = signal(false);
  protected readonly draft = signal<Draft>({ ...EMPTY });
  protected readonly saving = signal(false);
  protected readonly formError = signal<string | null>(null);

  protected readonly generatingCode = signal(false);
  protected readonly codeGenerated = signal(false);
  protected readonly generatedCode = signal<string | null>(null);
  protected readonly codeError = signal<string | null>(null);
  protected readonly editingCode = signal(false);
  protected readonly codeDraft = signal('');
  protected readonly linkCopied = signal(false);

  protected readonly formatTimestamp = formatTimestamp;

  constructor() {
    // Reload when the route's device changes -- the same component instance
    // is reused across devices, same as the rest of this page.
    effect(() => {
      const id = this.deviceId();
      if (id) {
        this.load();
        this.history.set([]);
        this.historyOpen.set(false);
      }
    });
  }

  protected load(): void {
    this.loading.set(true);
    this.api.deviceSubscription(this.deviceId()).subscribe({
      next: (details) => {
        this.details.set(details);
        this.error.set(null);
        this.loading.set(false);
        if (this.autoEdit() && this.auth.isAdmin() && !this.editing()) {
          this.startEdit();
        }
      },
      error: (error: unknown) => {
        this.error.set(messageFor(error));
        this.loading.set(false);
      },
    });
  }

  protected toggleHistory(): void {
    const opening = !this.historyOpen();
    this.historyOpen.set(opening);
    if (opening) {
      this.loadHistory();
    }
  }

  private loadHistory(): void {
    this.api.deviceSubscriptionHistory(this.deviceId()).subscribe({
      next: (rows) => this.history.set(rows),
      error: (error: unknown) => this.error.set(messageFor(error)),
    });
  }

  // --- edit form ---

  protected startEdit(): void {
    const current = this.details();
    this.draft.set({
      subscriptionEndDate: isoToLocalInput(current?.subscription_end_date),
      installedAt: isoToLocalInput(current?.installed_at),
      simExpiryDate: isoToLocalInput(current?.sim_expiry_date),
    });
    this.formError.set(null);
    this.editing.set(true);
  }

  protected cancel(): void {
    this.editing.set(false);
    this.formError.set(null);
    this.closed.emit();
  }

  protected patchDraft<K extends keyof Draft>(key: K, value: Draft[K]): void {
    this.draft.update((draft) => ({ ...draft, [key]: value }));
  }

  protected save(): void {
    if (this.saving()) {
      return;
    }
    this.saving.set(true);
    this.formError.set(null);

    const draft = this.draft();
    const body: DeviceSubscriptionUpdate = {};
    const endDate = localInputToIso(draft.subscriptionEndDate);
    if (endDate) {
      body.subscription_end_date = endDate;
    }
    const installedAt = localInputToIso(draft.installedAt);
    if (installedAt) {
      body.installed_at = installedAt;
    }
    const simExpiry = localInputToIso(draft.simExpiryDate);
    if (simExpiry) {
      body.sim_expiry_date = simExpiry;
    }

    this.api.setDeviceSubscription(this.deviceId(), body).subscribe({
      next: (details) => this.applyChange(details),
      error: (error: unknown) => {
        this.saving.set(false);
        this.formError.set(messageFor(error));
      },
    });
  }

  /** Renew for the default term (365 days from today) without opening the form. */
  protected renew(): void {
    this.saving.set(true);
    this.error.set(null);
    this.api.setDeviceSubscription(this.deviceId(), {}).subscribe({
      next: (details) => this.applyChange(details),
      error: (error: unknown) => {
        this.saving.set(false);
        this.error.set(messageFor(error));
      },
    });
  }

  /** Lifts metering entirely -- installed_at/sim_expiry_date are left as they were. */
  protected clear(): void {
    this.saving.set(true);
    this.error.set(null);
    this.api.clearDeviceSubscription(this.deviceId()).subscribe({
      next: (details) => this.applyChange(details),
      error: (error: unknown) => {
        this.saving.set(false);
        this.error.set(messageFor(error));
      },
    });
  }

  private applyChange(details: DeviceSubscription): void {
    this.details.set(details);
    this.changed.emit(details);
    this.saving.set(false);
    const wasEditing = this.editing();
    this.editing.set(false);
    // Stale after any change; refetch next time it is opened rather than now.
    this.history.set([]);
    if (this.historyOpen()) {
      this.loadHistory();
    }
    // Drawer-only callers mount this per edit, so a successful save has to
    // close it the same way Cancel does.
    if (wasEditing && !this.showCard()) {
      this.closed.emit();
    }
  }

  /** Auto-generate a random code, replacing any existing one. */
  protected generateSecretCode(): void {
    this.submitSecretCode(undefined);
  }

  /** Open the inline field for typing a specific, human-memorable code. */
  protected startEditCode(): void {
    this.codeDraft.set(this.details()?.secret_code ?? '');
    this.codeError.set(null);
    this.editingCode.set(true);
  }

  protected cancelEditCode(): void {
    this.editingCode.set(false);
    this.codeError.set(null);
  }

  protected saveCustomCode(): void {
    const code = this.codeDraft().trim();
    if (!code) {
      this.codeError.set('Enter a code, or use Generate for a random one.');
      return;
    }
    this.submitSecretCode(code, () => this.editingCode.set(false));
  }

  private submitSecretCode(code: string | undefined, onSuccess?: () => void): void {
    if (this.generatingCode()) {
      return;
    }
    this.generatingCode.set(true);
    this.codeError.set(null);
    this.api.generateDeviceSecretCode(this.deviceId(), code).subscribe({
      next: (response) => {
        this.generatedCode.set(response.secret_code);
        this.codeGenerated.set(true);
        this.generatingCode.set(false);
        this.load();
        onSuccess?.();
      },
      error: (error: unknown) => {
        this.codeError.set(messageFor(error));
        this.generatingCode.set(false);
      },
    });
  }

  /** The public live-tracking page for this vehicle's share code. */
  protected shareLink(): string {
    const code = this.generatedCode() ?? this.details()?.secret_code;
    return code ? `${location.origin}/track/${encodeURIComponent(code)}` : '';
  }

  protected copyLink(): void {
    const link = this.shareLink();
    if (!link) {
      return;
    }
    const done = () => {
      this.linkCopied.set(true);
      setTimeout(() => this.linkCopied.set(false), 2000);
    };
    navigator.clipboard.writeText(link).then(done, () => {
      // No clipboard permission (plain http, old webview): the textarea route still works.
      const box = document.createElement('textarea');
      box.value = link;
      document.body.appendChild(box);
      box.select();
      try {
        if (document.execCommand('copy')) {
          done();
        }
      } finally {
        box.remove();
      }
    });
  }

  protected copyCodeToClipboard(): void {
    const code = this.generatedCode() ?? this.details()?.secret_code;
    if (code) {
      navigator.clipboard.writeText(code).catch(() => {});
    }
  }
}
