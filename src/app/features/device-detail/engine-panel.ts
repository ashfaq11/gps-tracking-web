import {
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';

import { ApiFailure } from '../../core/api-error.interceptor';
import { ApiService } from '../../core/api.service';
import { Language } from '../../core/language.service';
import { DeviceCommand, RelayAction, RelayState } from '../../core/models';
import { messageFor } from '../../core/tracking-store';
import { RelativeTimePipe } from '../../shared/pipes/relative-time.pipe';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';

/** While a command is on its way, how often to look for the tracker's answer. */
const POLL_MS = 2_000;
/** Stop looking after this -- the gateway records 'no_reply' after a minute
 * anyway, and the history shows the outcome on the next visit. */
const POLL_FOR_MS = 90_000;

/**
 * Engine cut-off: send the tracker's relay command (PT06 "RELAY,1#" cut
 * fuel, "RELAY,0#" restore) and follow it to the tracker's answer.
 *
 * Admin only -- the page mounts this only for an admin, and the API refuses
 * anyone else. Engine cut-off is switched on per device by an admin (off by
 * default), and a cut is only offered while it is on and the ignition is
 * off; the API and the gateway enforce both too, so this button is a
 * convenience, not the safety. Restore is always offered. The command
 * history doubles as the audit log.
 *
 * API calls: the switch and history in one call when opened, then only
 * while a command is pending (every POLL_MS, for at most POLL_FOR_MS).
 */
@Component({
  selector: 'app-engine-panel',
  imports: [RelativeTimePipe, TranslatePipe],
  templateUrl: './engine-panel.html',
  styleUrl: './engine-panel.css',
})
export class EnginePanel {
  readonly deviceId = input.required<string>();
  /** The vehicle's current ignition; null/undefined when never reported. */
  readonly ignition = input<boolean | null | undefined>(null);
  readonly label = input('');

  private readonly api = inject(ApiService);
  private readonly language = inject(Language);

  protected readonly commands = signal<DeviceCommand[]>([]);
  /** Cut-off switched on for this device; null until loaded. */
  protected readonly enabled = signal<boolean | null>(null);
  protected readonly switchedBy = signal<{ at: string | null; by: string | null }>({
    at: null,
    by: null,
  });
  protected readonly switching = signal(false);
  /** The section below the head, and its recent commands: closed until asked for. */
  protected readonly open = signal(false);
  protected readonly historyOpen = signal(false);
  protected readonly confirming = signal<RelayAction | null>(null);
  protected readonly sending = signal(false);
  /** The admin's own password, asked again for every cut. */
  protected readonly password = signal('');
  protected readonly error = signal<string | null>(null);
  /** An API server from before engine cut-off existed. */
  protected readonly unavailable = signal(false);
  private pollTimer: ReturnType<typeof setTimeout> | undefined;
  private pollUntil = 0;

  /** A cut is only offered while cut-off is on and the ignition is known off. */
  protected readonly canCut = computed(() => this.enabled() === true && this.ignition() === false);

  protected readonly pending = computed(
    () => this.commands().find((c) => c.status === 'queued' || c.status === 'sent') ?? null,
  );

  /** What the relay was last confirmed to do; null if never. */
  protected readonly relayState = computed<RelayAction | null>(() => {
    // The relay endpoint lists only cut/restore; the guard narrows the type.
    const action = this.commands().find((c) => c.status === 'confirmed')?.action;
    return action === 'cut' || action === 'restore' ? action : null;
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stopPolling());
    effect(() => {
      const id = this.deviceId();
      untracked(() => {
        this.stopPolling();
        this.commands.set([]);
        this.enabled.set(null);
        this.confirming.set(null);
        this.error.set(null);
        this.load(id);
      });
    });
  }

  protected toggle(): void {
    const next = !this.enabled();
    const id = this.deviceId();
    this.switching.set(true);
    this.error.set(null);
    this.api.setRelayEnabled(id, next).subscribe({
      next: (state) => {
        this.switching.set(false);
        if (id === this.deviceId()) {
          this.apply(state);
        }
      },
      error: (error: unknown) => {
        this.switching.set(false);
        this.error.set(messageFor(error));
      },
    });
  }

  protected ask(action: RelayAction): void {
    this.error.set(null);
    this.password.set('');
    this.confirming.set(action);
  }

  protected send(): void {
    const action = this.confirming();
    if (!action || this.sending()) {
      return;
    }
    if (action === 'cut' && !this.password()) {
      this.error.set(this.language.t('engine.passwordNeeded'));
      return;
    }
    const id = this.deviceId();
    this.sending.set(true);
    this.error.set(null);
    this.api.sendRelayCommand(id, action, this.password()).subscribe({
      next: (command) => {
        this.sending.set(false);
        this.confirming.set(null);
        this.password.set('');
        this.commands.update((list) => [
          command,
          ...list
            .filter((c) => c.id !== command.id)
            .map((c) => (c.status === 'queued' ? { ...c, status: 'superseded' as const } : c)),
        ]);
        this.pollUntil = Date.now() + POLL_FOR_MS;
        this.schedulePoll(id);
      },
      error: (error: unknown) => {
        this.sending.set(false);
        // A wrong password leaves the prompt open to try again; anything else closes it.
        if (!(action === 'cut' && error instanceof ApiFailure && error.status === 403)) {
          this.confirming.set(null);
        }
        this.password.set('');
        this.error.set(messageFor(error));
      },
    });
  }

  private apply(state: RelayState): void {
    this.enabled.set(state.enabled);
    this.switchedBy.set({ at: state.changed_at, by: state.changed_by });
    this.commands.set(state.commands);
  }

  private load(id: string): void {
    this.api.relayState(id).subscribe({
      next: (state) => {
        if (id !== this.deviceId()) {
          return;
        }
        this.apply(state);
        if (this.pending()) {
          if (!this.pollUntil) {
            this.pollUntil = Date.now() + POLL_FOR_MS;
          }
          this.schedulePoll(id);
        }
      },
      error: (error: unknown) => {
        if (error instanceof ApiFailure && error.isMissingEndpoint) {
          this.unavailable.set(true);
        } else {
          this.error.set(messageFor(error));
        }
      },
    });
  }

  private schedulePoll(id: string): void {
    this.stopPolling();
    if (Date.now() >= this.pollUntil) {
      this.pollUntil = 0;
      return;
    }
    this.pollTimer = setTimeout(() => this.load(id), POLL_MS);
  }

  private stopPolling(): void {
    if (this.pollTimer !== undefined) {
      clearTimeout(this.pollTimer);
      this.pollTimer = undefined;
    }
  }
}
