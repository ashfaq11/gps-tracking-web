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
import { FormsModule } from '@angular/forms';

import { ApiFailure } from '../../core/api-error.interceptor';
import { ApiService } from '../../core/api.service';
import { DeviceCommand } from '../../core/models';
import { messageFor } from '../../core/tracking-store';
import { RelativeTimePipe } from '../../shared/pipes/relative-time.pipe';
import { Confirm } from '../../shared/ui/confirm-dialog';
import { PacketLog } from './packet-log';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';

/** While a command is on its way, how often to look for the tracker's answer. */
const POLL_MS = 3_000;
const POLL_FOR_MS = 90_000;

/** The authorised SMS number: digits, an optional leading +. */
export const CENTER_PATTERN = /^\+?\d{5,20}$/;

/** The tracker's authorised number is never shown in full -- only its last four digits. */
export function maskCenter(text: string | null | undefined): string {
  return (text ?? '').replace(
    /(CENTER(?:,A,|:))\+?(\d{5,20})/g,
    (_m, head: string, digits: string) => `${head}\u2022\u2022\u2022\u2022${digits.slice(-4)}`,
  );
}

/** The PT06 manual's limits for TIMER,T1,T2#. */
export const MOVING_MIN_S = 5;
export const PARKED_MIN_S = 300;
export const INTERVAL_MAX_S = 18_000;

/**
 * How often the tracker reports: the PT06 manual's TIMER,T1,T2# (T1 while
 * the ignition is on, T2 while off), and PARAM# to read the tracker's own
 * settings back.
 *
 * The history route draws a straight line between two positions, so a
 * corner with no position in it is cut across. A shorter moving interval
 * puts real positions inside corners -- the route then follows the road
 * from real data, with nothing guessed and nothing sent anywhere else.
 *
 * Admin only, like the Engine panel: the page mounts it only for an admin,
 * and the API refuses anyone else.
 */
@Component({
  selector: 'app-tracker-panel',
  imports: [FormsModule, PacketLog, RelativeTimePipe, TranslatePipe],
  templateUrl: './tracker-panel.html',
  styleUrls: ['./engine-panel.css', './tracker-panel.css'],
})
export class TrackerPanel {
  readonly deviceId = input.required<string>();

  private readonly api = inject(ApiService);

  protected readonly mask = maskCenter;
  protected readonly movingMin = MOVING_MIN_S;
  protected readonly parkedMin = PARKED_MIN_S;
  protected readonly intervalMax = INTERVAL_MAX_S;

  protected readonly commands = signal<DeviceCommand[]>([]);
  protected readonly movingS = signal(10);
  protected readonly parkedS = signal(3600);
  /** The section below the head, and its recent commands: closed until asked for. */
  protected readonly open = signal(false);
  protected readonly historyOpen = signal(false);
  /** Tracker security (the centre number): closed until asked for. */
  protected readonly securityOpen = signal(false);
  protected readonly sending = signal(false);
  protected readonly error = signal<string | null>(null);
  /** An API server from before tracker settings existed. */
  protected readonly unavailable = signal(false);
  /** False on an API server from before the authorised number existed: the block is hidden. */
  protected readonly centerSupported = signal(false);
  protected readonly centerKnown = signal(false);
  /** Masked by the API to its last four digits; null = none set. */
  protected readonly centerNumber = signal<string | null>(null);
  protected readonly centerInput = signal('');
  private readonly confirmBox = inject(Confirm);
  protected readonly centerValid = computed(() => CENTER_PATTERN.test(this.centerInput().trim()));
  private pollTimer: ReturnType<typeof setTimeout> | undefined;
  private pollUntil = 0;

  protected readonly pending = computed(
    () => this.commands().find((c) => c.status === 'queued' || c.status === 'sent') ?? null,
  );

  /** The tracker's newest answer to PARAM# -- its settings in its own words. */
  protected readonly settings = computed(
    () => this.commands().find((c) => c.action === 'param' && c.status === 'confirmed') ?? null,
  );

  protected readonly invalid = computed(() => {
    const moving = this.movingS();
    const parked = this.parkedS();
    return (
      !Number.isInteger(moving) ||
      !Number.isInteger(parked) ||
      moving < MOVING_MIN_S ||
      moving > INTERVAL_MAX_S ||
      parked < PARKED_MIN_S ||
      parked > INTERVAL_MAX_S
    );
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stopPolling());
    effect(() => {
      const id = this.deviceId();
      untracked(() => {
        this.stopPolling();
        this.commands.set([]);
        this.centerKnown.set(false);
        this.centerNumber.set(null);
        this.centerInput.set('');
        this.error.set(null);
        this.load(id);
      });
    });
  }

  protected apply(): void {
    if (this.invalid()) {
      return;
    }
    this.queue((id) => this.api.setTrackerInterval(id, this.movingS(), this.parkedS()));
  }

  protected read(): void {
    this.queue((id) => this.api.readTrackerParams(id));
  }

  protected async askCenter(action: 'set' | 'remove'): Promise<void> {
    if (action === 'set' && !this.centerValid()) {
      return;
    }
    const yes = await this.confirmBox.ask({
      titleKey: 'tracker.security.title',
      messageKey:
        action === 'set' ? 'tracker.security.confirmSet' : 'tracker.security.confirmRemove',
      confirmKey: 'tracker.security.confirm',
      cancelKey: 'engine.cancel',
      testId: 'tracker-center-confirm',
    });
    if (yes) {
      this.sendCenter(action);
    }
  }

  private sendCenter(action: 'set' | 'remove'): void {
    if (this.sending()) {
      return;
    }
    const number = action === 'set' ? this.centerInput().trim() : null;
    this.centerInput.set('');
    this.queue(
      (id) => this.api.setTrackerCenter(id, number),
      () => this.load(this.deviceId()),
    );
  }

  private queue(
    send: (id: string) => ReturnType<ApiService['readTrackerParams']>,
    after?: () => void,
  ): void {
    if (this.sending()) {
      return;
    }
    const id = this.deviceId();
    this.sending.set(true);
    this.error.set(null);
    send(id).subscribe({
      next: (command) => {
        this.sending.set(false);
        this.commands.update((list) => [
          command,
          ...list
            .filter((c) => c.id !== command.id)
            // Mirrors the API: only a queued command of the same action is replaced.
            .map((c) =>
              c.status === 'queued' && c.action === command.action
                ? { ...c, status: 'superseded' as const }
                : c,
            ),
        ]);
        this.pollUntil = Date.now() + POLL_FOR_MS;
        this.schedulePoll(id);
        after?.();
      },
      error: (error: unknown) => {
        this.sending.set(false);
        this.error.set(messageFor(error));
      },
    });
  }

  private load(id: string): void {
    this.api.trackerState(id).subscribe({
      next: (state) => {
        if (id !== this.deviceId()) {
          return;
        }
        this.commands.set(state.commands);
        this.centerSupported.set(state.center_known !== undefined);
        this.centerKnown.set(state.center_known ?? false);
        this.centerNumber.set(state.center_number ?? null);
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
