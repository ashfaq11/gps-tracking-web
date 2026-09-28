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
import { DeviceCommand, RelayAction } from '../../core/models';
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
 * anyone else. A cut is only offered while the ignition is off; the API and
 * the gateway both enforce that too, so this button is a convenience, not
 * the safety. The command history doubles as the audit log.
 *
 * API calls: the history once when opened, then only while a command is
 * pending (every POLL_MS, for at most POLL_FOR_MS).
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

  protected readonly commands = signal<DeviceCommand[]>([]);
  protected readonly confirming = signal<RelayAction | null>(null);
  protected readonly sending = signal(false);
  protected readonly error = signal<string | null>(null);
  /** An API server from before engine cut-off existed. */
  protected readonly unavailable = signal(false);
  private pollTimer: ReturnType<typeof setTimeout> | undefined;
  private pollUntil = 0;

  /** A cut is only offered while the ignition is known to be off. */
  protected readonly canCut = computed(() => this.ignition() === false);

  protected readonly pending = computed(
    () => this.commands().find((c) => c.status === 'queued' || c.status === 'sent') ?? null,
  );

  /** What the relay was last confirmed to do; null if never. */
  protected readonly relayState = computed<RelayAction | null>(
    () => this.commands().find((c) => c.status === 'confirmed')?.action ?? null,
  );

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stopPolling());
    effect(() => {
      const id = this.deviceId();
      untracked(() => {
        this.stopPolling();
        this.commands.set([]);
        this.confirming.set(null);
        this.error.set(null);
        this.load(id);
      });
    });
  }

  protected ask(action: RelayAction): void {
    this.error.set(null);
    this.confirming.set(action);
  }

  protected send(): void {
    const action = this.confirming();
    if (!action || this.sending()) {
      return;
    }
    const id = this.deviceId();
    this.sending.set(true);
    this.api.sendRelayCommand(id, action).subscribe({
      next: (command) => {
        this.sending.set(false);
        this.confirming.set(null);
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
        this.confirming.set(null);
        this.error.set(messageFor(error));
      },
    });
  }

  private load(id: string): void {
    this.api.deviceCommands(id).subscribe({
      next: (list) => {
        if (id !== this.deviceId()) {
          return;
        }
        this.commands.set(list);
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
